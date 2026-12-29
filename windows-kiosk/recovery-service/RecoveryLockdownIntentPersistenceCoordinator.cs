namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownIntentPersistenceResult(
    RecoveryLockdownActivationPlanResult Plan,
    bool IntentPersisted);

/// <summary>
/// Re-verifies authorization, baseline, accepted lease and live capabilities,
/// then checks the real current time again before persisting immutable intent.
/// It never applies Windows policy, enables features, advances the journal, or reboots.
/// </summary>
public sealed class RecoveryLockdownIntentPersistenceCoordinator
{
    private readonly IRecoveryLockdownActivationAssessor _assessor;
    private readonly IRecoveryLockdownActivationIntentStore _intentStore;
    private readonly TimeProvider _timeProvider;

    public RecoveryLockdownIntentPersistenceCoordinator(
        IRecoveryLockdownActivationAssessor assessor,
        IRecoveryLockdownActivationIntentStore intentStore,
        TimeProvider? timeProvider = null)
    {
        _assessor = assessor ?? throw new ArgumentNullException(nameof(assessor));
        _intentStore = intentStore ?? throw new ArgumentNullException(nameof(intentStore));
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

        // The caller cannot backdate this check to keep an expired lease alive.
        var assessment = await _assessor.AssessAsync(
            manifestBytes, locallyPinnedPolicyId, locallyPinnedPolicySha256,
            signedAuthorizationEnvelope, expectedDeviceId, expectedSessionId,
            assessmentTimeUtc, windows10SecurityUpdatesConfirmed, cancellationToken);

        // Capability probing can take time. Re-evaluate all deadlines against the
        // clock after the probe, immediately before constructing/persisting intent.
        var persistenceTimeUtc = _timeProvider.GetUtcNow();
        var plan = RecoveryLockdownActivationPlan.Build(
            assessment.Evidence, assessment.Capabilities.Facts, persistenceTimeUtc);

        if (plan.Status != "PlanOnly" || plan.ExecutionEnabled ||
            plan.BlockingReasons.Count != 0)
            return new RecoveryLockdownIntentPersistenceResult(plan, false);

        var intent = RecoveryLockdownActivationIntentStore.FromVerifiedEvidence(
            assessment.Evidence, signedAuthorizationEnvelope, persistenceTimeUtc.ToUniversalTime());

        await _intentStore.CreateAsync(intent, cancellationToken);
        return new RecoveryLockdownIntentPersistenceResult(plan, true);
    }
}