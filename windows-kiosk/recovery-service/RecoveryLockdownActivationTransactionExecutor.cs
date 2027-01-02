namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationExecutionRequest(
    ReadOnlyMemory<byte> ManifestBytes, string LocallyPinnedPolicyId,
    string LocallyPinnedPolicySha256, string SignedAuthorizationEnvelope,
    string ExpectedDeviceId, string ExpectedSessionId, string TransactionId,
    bool? Windows10SecurityUpdatesConfirmed = null,
    RecoveryLockdownPreparedProfileBinding? PreparedProfileBinding = null);

public sealed record RecoveryLockdownActivationMutationResult(bool Applied, string EvidenceSha256);

/// <summary>
/// Fixed-operation provider contract. Implementations must never accept arbitrary
/// commands, registry paths, or policy payloads. No production implementation is registered yet.
/// </summary>
public interface IRecoveryLockdownActivationPolicyAdapter
{
    Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistBeforeStateAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<RecoveryLockdownActivationMutationResult> ApplyAssignedAccessAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<RecoveryLockdownActivationMutationResult> ApplyKeyboardFilterAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistAppliedStateAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<bool> VerifyProviderConfigurationAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<bool> VerifyPreparedProfileAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        RecoveryLockdownPreparedProfileBinding binding,
        CancellationToken cancellationToken);
    Task<bool> VerifyEffectiveBehaviorAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<bool> VerifyRollbackPreconditionAsync(
        RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<RecoveryLockdownActivationMutationResult> EnableKeyboardFilterFeatureAsync(
        VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<bool> RollbackOwnedChangesAsync(
        RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
}

/// <summary>
/// Journal-first transaction orchestration. Fails closed unless both enforcement
/// providers are already enabled. Feature installation/reboot is a separate workflow.
/// This executor is intentionally not registered in Program.cs pending concrete
/// adapters and disposable-VM acceptance.
/// </summary>
public sealed class RecoveryLockdownActivationTransactionExecutor
{
    private readonly IRecoveryLockdownActivationAssessor _assessor;
    private readonly IRecoveryLockdownActivationIntentStore _intentStore;
    private readonly IRecoveryLockdownActivationJournalStore _journalStore;
    private readonly IRecoveryLockdownActivationPolicyAdapter _adapter;
    private readonly IRecoveryLockdownAppliedStateSnapshotStore? _appliedStateSnapshotStore;
    private readonly TimeProvider _clock;

    public RecoveryLockdownActivationTransactionExecutor(
        IRecoveryLockdownActivationAssessor assessor,
        IRecoveryLockdownActivationIntentStore intentStore,
        IRecoveryLockdownActivationJournalStore journalStore,
        IRecoveryLockdownActivationPolicyAdapter adapter,
        TimeProvider? timeProvider = null,
        IRecoveryLockdownAppliedStateSnapshotStore? appliedStateSnapshotStore = null)
    {
        _assessor = assessor ?? throw new ArgumentNullException(nameof(assessor));
        _intentStore = intentStore ?? throw new ArgumentNullException(nameof(intentStore));
        _journalStore = journalStore ?? throw new ArgumentNullException(nameof(journalStore));
        _adapter = adapter ?? throw new ArgumentNullException(nameof(adapter));
        _appliedStateSnapshotStore = appliedStateSnapshotStore;
        _clock = timeProvider ?? TimeProvider.System;
    }

    public async Task<RecoveryLockdownActivationJournalDisposition> ExecuteAsync(
        RecoveryLockdownActivationExecutionRequest request, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (!Guid.TryParse(request.TransactionId, out _))
            throw new InvalidDataException("Activation transaction ID is invalid.");

        var intent = await _intentStore.ReadAsync(request.TransactionId, cancellationToken)
            ?? throw new InvalidDataException("Persisted activation intent is required.");
        if (intent.DeviceId != request.ExpectedDeviceId || intent.SessionId != request.ExpectedSessionId)
            throw new InvalidDataException("Request identity differs from the immutable activation intent.");

        var entries = await _journalStore.ReadAsync(intent.TransactionId, cancellationToken);
        // Validate the full hash chain and legal stage sequence at the executor
        // boundary as well as in the durable store. This protects alternate/test
        // store implementations and prevents a forged first event from authorizing work.
        RecoveryLockdownActivationJournal.Validate(entries);

        // Resume from the last completed stage, or start fresh if only IntentPersisted.
        var lastStage = entries.Count > 0 ? entries[^1].Stage : null;
        var isFresh = lastStage == RecoveryLockdownActivationJournal.IntentPersisted;

        // Identity must match for both fresh and resumed journals.
        if (entries[0].Stage != RecoveryLockdownActivationJournal.IntentPersisted ||
            entries[0].TransactionId != intent.TransactionId ||
            entries[0].DeviceId != intent.DeviceId ||
            entries[0].SessionId != intent.SessionId ||
            entries[0].AttemptId != intent.AttemptId)
            throw new InvalidOperationException(
                "Journal does not match the immutable transaction identity (first entry must be IntentPersisted bound to this transaction).");

        if (isFresh && entries.Count != 1)
            throw new InvalidOperationException("Fresh activation must have exactly one IntentPersisted entry.");

        var mutationStarted = !isFresh && IsMutationStage(lastStage);

        try
        {
            // Reassess and verify binding before any new mutation.
            var assessment = await ReassessAsync(request, intent, cancellationToken);
            await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
            EnsureReady(assessment);

            // If fresh, capture before-state and journal BaselineRevalidated.
            if (isFresh)
            {
                var beforeState = await _adapter.CaptureAndPersistBeforeStateAsync(assessment.Evidence, intent, cancellationToken);
                EnsureMutationEvidence(beforeState, "Pre-activation baseline capture");
                await AppendAsync(intent, RecoveryLockdownActivationJournal.BaselineRevalidated, cancellationToken);
            }

            // Feature enablement: if policy requires Keyboard Filter but feature is not enabled,
            // enable it and request reboot.
            if (assessment.Evidence.Policy.KeyboardFilterEnabled &&
                !assessment.Capabilities.Facts.KeyboardFilterFeatureEnabled)
            {
                // If we haven't started feature enablement yet, do it now.
                if (lastStage is null or RecoveryLockdownActivationJournal.BaselineRevalidated)
                {
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.FeatureEnableStarted, cancellationToken);
                    var featureResult = await _adapter.EnableKeyboardFilterFeatureAsync(assessment.Evidence, intent, cancellationToken);
                    EnsureMutationEvidence(featureResult, "Keyboard Filter feature enablement");
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.FeatureEnableCompleted, cancellationToken);
                }
                // After feature enablement, reboot is required.
                if (lastStage is RecoveryLockdownActivationJournal.FeatureEnableCompleted or RecoveryLockdownActivationJournal.RebootRequired)
                {
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.RebootRequired, cancellationToken);
                    return RecoveryLockdownActivationJournalDisposition.RebootRequired;
                }
            }

            // Resume point: after reboot, continue with ProvidersRevalidated.
            // If last stage was RebootObserved, we need to revalidate providers.
            if (lastStage == RecoveryLockdownActivationJournal.RebootObserved ||
                lastStage == RecoveryLockdownActivationJournal.ProvidersRevalidated)
            {
                assessment = await ReassessAsync(request, intent, cancellationToken);
                EnsureReady(assessment);
                await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
                if (lastStage == RecoveryLockdownActivationJournal.RebootObserved)
                {
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.ProvidersRevalidated, cancellationToken);
                }
            }

            // Assigned Access mutation
            if (lastStage is null or RecoveryLockdownActivationJournal.BaselineRevalidated or RecoveryLockdownActivationJournal.ProvidersRevalidated)
            {
                assessment = await ReassessAsync(request, intent, cancellationToken);
                EnsureReady(assessment);
                await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
                await AppendAsync(intent, RecoveryLockdownActivationJournal.AssignedAccessApplyStarted, cancellationToken);
                mutationStarted = true;
                var assigned = await _adapter.ApplyAssignedAccessAsync(assessment.Evidence, intent, cancellationToken);
                EnsureMutationEvidence(assigned, "Assigned Access");
                await AppendAsync(intent, RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted, cancellationToken);
            }

            // Keyboard Filter mutation
            if (lastStage == RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted)
            {
                assessment = await ReassessAsync(request, intent, cancellationToken);
                EnsureReady(assessment);
                await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
                await AppendAsync(intent, RecoveryLockdownActivationJournal.KeyboardFilterApplyStarted, cancellationToken);
                mutationStarted = true;
                var keyboard = await _adapter.ApplyKeyboardFilterAsync(assessment.Evidence, intent, cancellationToken);
                EnsureMutationEvidence(keyboard, "Keyboard Filter");
                await AppendAsync(intent, RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted, cancellationToken);
            }

            // Applied state capture and verification
            if (lastStage == RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted)
            {
                assessment = await ReassessAsync(request, intent, cancellationToken);
                EnsureReady(assessment);
                await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
                var appliedState = await _adapter.CaptureAndPersistAppliedStateAsync(assessment.Evidence, intent, cancellationToken);
                EnsureMutationEvidence(appliedState, "Applied-state capture");
                await AppendAsync(intent, RecoveryLockdownActivationJournal.AppliedStateCaptured, cancellationToken);
                var snapshotStore = _appliedStateSnapshotStore
                    ?? throw new InvalidOperationException("A durable applied-state snapshot store is required before journal digest binding.");
                var persistedSnapshot = await snapshotStore.ReadAsync(intent.TransactionId, cancellationToken)
                    ?? throw new InvalidDataException("Persisted applied-state snapshot is missing after capture.");
                RecoveryLockdownAppliedStateSnapshotBinding.Validate(
                    persistedSnapshot, intent, appliedState.EvidenceSha256);
                await AppendAsync(intent, RecoveryLockdownActivationJournal.AppliedStateDigestBound,
                    cancellationToken, persistedSnapshot.AppliedStateSha256);
                EnsureReady(assessment);
                await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
                if (!await _adapter.VerifyProviderConfigurationAsync(assessment.Evidence, intent, cancellationToken))
                    throw new InvalidDataException("Provider configuration read-back verification failed.");
                await AppendAsync(intent, RecoveryLockdownActivationJournal.ProviderConfigurationVerified, cancellationToken);
            }

            // Effective behavior verification
            if (lastStage == RecoveryLockdownActivationJournal.ProviderConfigurationVerified)
            {
                assessment = await ReassessAsync(request, intent, cancellationToken);
                EnsureReady(assessment);
                await EnsurePreparedProfileBindingAsync(request, assessment, intent, _adapter, cancellationToken);
                if (!await _adapter.VerifyEffectiveBehaviorAsync(assessment.Evidence, intent, cancellationToken))
                    throw new InvalidDataException("Effective Windows behavior verification failed.");
                await AppendAsync(intent, RecoveryLockdownActivationJournal.EffectiveBehaviorVerified, cancellationToken);
            }

            // Final completion
            if (lastStage == RecoveryLockdownActivationJournal.EffectiveBehaviorVerified)
            {
                await AppendAsync(intent, RecoveryLockdownActivationJournal.ActivationCompleted, cancellationToken);
                return RecoveryLockdownActivationJournalDisposition.ActivationVerified;
            }

            throw new InvalidOperationException($"Unexpected journal state for resume: {lastStage}");
        }
        catch
        {
            try
            {
                var current = await _journalStore.ReadAsync(intent.TransactionId, CancellationToken.None);
                if (current.Count > 0 && current[^1].Stage is not (
                    RecoveryLockdownActivationJournal.ActivationFailed or
                    RecoveryLockdownActivationJournal.RollbackRequired or
                    RecoveryLockdownActivationJournal.RollbackStarted or
                    RecoveryLockdownActivationJournal.RollbackCompleted or
                    RecoveryLockdownActivationJournal.RollbackFailed))
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.ActivationFailed, CancellationToken.None);

                if (mutationStarted)
                {
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.RollbackRequired, CancellationToken.None);
                    await AppendAsync(intent, RecoveryLockdownActivationJournal.RollbackStarted, CancellationToken.None);
                    var restored = await _adapter.RollbackOwnedChangesAsync(intent, CancellationToken.None);
                    await AppendAsync(intent, restored
                        ? RecoveryLockdownActivationJournal.RollbackCompleted
                        : RecoveryLockdownActivationJournal.RollbackFailed, CancellationToken.None);
                }
            }
            catch
            {
                // Journal/rollback uncertainty remains fail-closed for protected recovery review.
            }
            throw;
        }
    }

    private static bool IsMutationStage(string? stage) => stage switch
    {
        RecoveryLockdownActivationJournal.AssignedAccessApplyStarted or
        RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted or
        RecoveryLockdownActivationJournal.KeyboardFilterApplyStarted or
        RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted or
        RecoveryLockdownActivationJournal.AppliedStateCaptured or
        RecoveryLockdownActivationJournal.AppliedStateDigestBound or
        RecoveryLockdownActivationJournal.ProviderConfigurationVerified or
        RecoveryLockdownActivationJournal.EffectiveBehaviorVerified =>
            true,
        _ => false
    };

    private async Task<RecoveryLockdownActivationAssessment> ReassessAsync(
        RecoveryLockdownActivationExecutionRequest request, RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        var assessment = await _assessor.AssessAsync(
            request.ManifestBytes, request.LocallyPinnedPolicyId, request.LocallyPinnedPolicySha256,
            request.SignedAuthorizationEnvelope, request.ExpectedDeviceId, request.ExpectedSessionId,
            _clock.GetUtcNow(), request.Windows10SecurityUpdatesConfirmed, cancellationToken);
        var fresh = RecoveryLockdownActivationIntentStore.FromVerifiedEvidence(
            assessment.Evidence, request.SignedAuthorizationEnvelope, intent.RecordedAtUtc);
        if (!SameIntent(intent, fresh))
            throw new InvalidDataException("Fresh evidence no longer matches the immutable activation intent.");
        return assessment;
    }

    private void EnsureReady(RecoveryLockdownActivationAssessment assessment)
    {
        var plan = RecoveryLockdownActivationPlan.Build(
            assessment.Evidence, assessment.Capabilities.Facts, _clock.GetUtcNow());
        if (plan.Status != "PlanOnly" || !plan.ExecutionEnabled || plan.BlockingReasons.Count != 0)
            throw new InvalidOperationException("Fresh activation preflight is blocked or execution is not explicitly enabled: " +
                string.Join(" ", plan.BlockingReasons));
        if (!assessment.Evidence.Policy.AssignedAccessEnabled ||
            !assessment.Evidence.Policy.KeyboardFilterEnabled)
            throw new NotSupportedException(
                "Activation requires both policy layers to be enabled.");
    }

    private Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
        RecoveryLockdownActivationIntent intent, string stage, CancellationToken cancellationToken,
        string? evidenceSha256 = null) =>
        _journalStore.AppendAsync(intent.TransactionId, intent.DeviceId, intent.SessionId,
            intent.AttemptId, stage, _clock.GetUtcNow().ToUniversalTime(), cancellationToken, evidenceSha256);

    private async Task EnsurePreparedProfileBindingAsync(
        RecoveryLockdownActivationExecutionRequest request,
        RecoveryLockdownActivationAssessment assessment,
        RecoveryLockdownActivationIntent intent,
        IRecoveryLockdownActivationPolicyAdapter adapter,
        CancellationToken cancellationToken)
    {
        var binding = request.PreparedProfileBinding
            ?? throw new InvalidDataException("A guard-issued, SID-bound prepared profile is required before activation.");

        var authorization = assessment.Evidence.Authorization;
        if (authorization.StudentSid is null || authorization.ExamUrl is null || authorization.ProfileSha256 is null)
            throw new InvalidDataException(
                "Signed authorization does not bind the student SID, exam URL, and profile digest; activation refused.");
        if (!string.Equals(authorization.StudentSid, binding.StudentSid, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(authorization.ExamUrl, binding.ExamUrl, StringComparison.Ordinal) ||
            !string.Equals(authorization.ProfileSha256, binding.ProfileSha256, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException(
                "Prepared profile binding does not match the signed authorization.");

        if (binding.TransactionId != intent.TransactionId ||
            binding.DeviceId != intent.DeviceId ||
            binding.SessionId != intent.SessionId ||
            binding.AttemptId != intent.AttemptId ||
            binding.BaselineSha256 != intent.BaselineSha256 ||
            binding.ProfileId == Guid.Empty ||
            !IsSha256(binding.ProfileSha256) ||
            !IsSha256(binding.BaselineSha256) ||
            !System.Text.RegularExpressions.Regex.IsMatch(
                binding.StudentSid ?? string.Empty,
                @"^S-1-5-21-(?:[0-9]{1,10}-){2}[0-9]{1,10}-[0-9]{1,10}$",
                System.Text.RegularExpressions.RegexOptions.CultureInvariant) ||
            !Uri.TryCreate(binding.ExamUrl, UriKind.Absolute, out var examUrl) ||
            examUrl.Scheme != Uri.UriSchemeHttps ||
            !string.IsNullOrEmpty(examUrl.UserInfo) ||
            string.IsNullOrWhiteSpace(binding.AccountName) ||
            string.IsNullOrWhiteSpace(binding.EdgeExecutablePath) ||
            string.IsNullOrWhiteSpace(binding.ProfileXml))
        {
            throw new InvalidDataException(
                "Prepared Assigned Access profile binding does not match the immutable transaction, student SID, baseline, or HTTPS exam URL.");
        }

        if (!await adapter.VerifyPreparedProfileAsync(
                assessment.Evidence, intent, binding, cancellationToken))
        {
            throw new InvalidDataException(
                "Provisioned policy payload does not match the guard-issued, integrity-bound profile.");
        }
    }

    private static void EnsureMutationEvidence(RecoveryLockdownActivationMutationResult result, string provider)
    {
        if (!result.Applied || !IsSha256(result.EvidenceSha256))
            throw new InvalidDataException(provider + " adapter did not return a verified evidence digest.");
    }

    private static bool SameIntent(RecoveryLockdownActivationIntent a, RecoveryLockdownActivationIntent b) =>
        a.SchemaVersion == b.SchemaVersion && a.TransactionId == b.TransactionId &&
        a.DeviceId == b.DeviceId && a.SessionId == b.SessionId && a.AttemptId == b.AttemptId &&
        a.PolicyId == b.PolicyId && a.PolicySha256 == b.PolicySha256 &&
        a.BaselineSha256 == b.BaselineSha256 && a.AuthorizationKeyId == b.AuthorizationKeyId &&
        a.AuthorizationSha256 == b.AuthorizationSha256 &&
        a.AuthorizationIssuedAtUtc == b.AuthorizationIssuedAtUtc &&
        a.AuthorizationDeadlineUtc == b.AuthorizationDeadlineUtc &&
        a.AcceptedLeaseDeadlineUtc == b.AcceptedLeaseDeadlineUtc;

    private static bool IsSha256(string? value)
    {
        if (value is null || value.Length != 64) return false;
        try { return Convert.FromHexString(value).Length == 32; }
        catch (FormatException) { return false; }
    }
}