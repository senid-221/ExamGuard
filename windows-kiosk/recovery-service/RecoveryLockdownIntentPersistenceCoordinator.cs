namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownIntentPersistenceResult(
    RecoveryLockdownActivationPlanResult Plan,
    bool IntentPersisted,
    RecoveryLockdownActivationIntent? Intent = null);

/// <summary>
/// Re-verifies authorization, baseline, accepted lease and live capabilities,
/// then durably records the immutable intent and its first hash-chained journal
/// event. It never applies Windows policy, enables features, or reboots.
/// </summary>
public sealed class RecoveryLockdownIntentPersistenceCoordinator
{
    private readonly IRecoveryLockdownActivationAssessor _assessor;
    private readonly IRecoveryLockdownActivationIntentStore _intentStore;
    private readonly IRecoveryLockdownActivationJournalStore? _journalStore;
    private readonly TimeProvider _timeProvider;

    public RecoveryLockdownIntentPersistenceCoordinator(
        IRecoveryLockdownActivationAssessor assessor,
        IRecoveryLockdownActivationIntentStore intentStore,
        TimeProvider? timeProvider = null)
        : this(assessor, intentStore, null, timeProvider)
    {
    }

    public RecoveryLockdownIntentPersistenceCoordinator(
        IRecoveryLockdownActivationAssessor assessor,
        IRecoveryLockdownActivationIntentStore intentStore,
        IRecoveryLockdownActivationJournalStore? journalStore,
        TimeProvider? timeProvider = null)
    {
        _assessor = assessor ?? throw new ArgumentNullException(nameof(assessor));
        _intentStore = intentStore ?? throw new ArgumentNullException(nameof(intentStore));
        _journalStore = journalStore;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public async Task<RecoveryLockdownIntentPersistenceResult> PersistAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var assessmentTimeUtc = _timeProvider.GetUtcNow();
        var assessment = await _assessor.AssessAsync(
            manifestBytes, locallyPinnedPolicyId, locallyPinnedPolicySha256,
            signedAuthorizationEnvelope, expectedDeviceId, expectedSessionId,
            assessmentTimeUtc, windows10SecurityUpdatesConfirmed, cancellationToken);

        // Capability probing can take time; check lease and authorization deadlines again.
        var persistenceTimeUtc = _timeProvider.GetUtcNow();
        var plan = RecoveryLockdownActivationPlan.Build(
            assessment.Evidence, assessment.Capabilities.Facts, persistenceTimeUtc);

        if (plan.Status != "PlanOnly" || plan.ExecutionEnabled ||
            plan.BlockingReasons.Count != 0)
            return new RecoveryLockdownIntentPersistenceResult(plan, false, null);

        var proposed = RecoveryLockdownActivationIntentStore.FromVerifiedEvidence(
            assessment.Evidence, signedAuthorizationEnvelope, persistenceTimeUtc.ToUniversalTime());

        // Reconcile a crash between the immutable intent write and first journal append.
        // An existing intent is reusable only when every authorization binding matches.
        var persisted = await _intentStore.ReadAsync(proposed.TransactionId, cancellationToken);
        if (persisted is null)
        {
            await _intentStore.CreateAsync(proposed, cancellationToken);
            persisted = proposed;
        }
        else if (!SameAuthorization(persisted, proposed))
        {
            throw new InvalidDataException(
                "A different immutable activation intent already exists for this transaction.");
        }

        if (_journalStore is not null)
        {
            var entries = await _journalStore.ReadAsync(persisted.TransactionId, cancellationToken);
            if (entries.Count == 0)
            {
                await _journalStore.AppendAsync(
                    persisted.TransactionId, persisted.DeviceId, persisted.SessionId,
                    persisted.AttemptId, RecoveryLockdownActivationJournal.IntentPersisted,
                    persisted.RecordedAtUtc, cancellationToken);
            }
            else
            {
                var first = entries[0];
                if (first.Stage != RecoveryLockdownActivationJournal.IntentPersisted ||
                    first.TransactionId != persisted.TransactionId ||
                    first.DeviceId != persisted.DeviceId ||
                    first.SessionId != persisted.SessionId ||
                    first.AttemptId != persisted.AttemptId)
                    throw new InvalidDataException(
                        "Activation journal does not begin with the persisted intent identity.");
            }
        }

        return new RecoveryLockdownIntentPersistenceResult(plan, true, persisted);
    }

    private static bool SameAuthorization(
        RecoveryLockdownActivationIntent existing,
        RecoveryLockdownActivationIntent proposed) =>
        existing.SchemaVersion == proposed.SchemaVersion &&
        existing.TransactionId == proposed.TransactionId &&
        existing.DeviceId == proposed.DeviceId &&
        existing.SessionId == proposed.SessionId &&
        existing.AttemptId == proposed.AttemptId &&
        existing.PolicyId == proposed.PolicyId &&
        existing.PolicySha256 == proposed.PolicySha256 &&
        existing.BaselineSha256 == proposed.BaselineSha256 &&
        existing.AuthorizationKeyId == proposed.AuthorizationKeyId &&
        existing.AuthorizationSha256 == proposed.AuthorizationSha256 &&
        existing.AuthorizationIssuedAtUtc == proposed.AuthorizationIssuedAtUtc &&
        existing.AuthorizationDeadlineUtc == proposed.AuthorizationDeadlineUtc &&
        existing.AcceptedLeaseDeadlineUtc == proposed.AcceptedLeaseDeadlineUtc;
}
