namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownIntentPersistenceResult(
    RecoveryLockdownActivationPlanResult Plan,
    bool IntentPersisted);

/// <summary>
/// Re-verifies the signed manifest, authorization, protected baseline, accepted
/// lease and live Windows capabilities immediately before persisting immutable
/// intent. It does not dispatch policy adapters, enable optional features,
/// advance the recovery journal, or reboot Windows.
/// </summary>
public sealed class RecoveryLockdownIntentPersistenceCoordinator
{
    private readonly IRecoveryLockdownActivationAssessor _assessor;
    private readonly IRecoveryLockdownActivationIntentStore _intentStore;

    public RecoveryLockdownIntentPersistenceCoordinator(
        IRecoveryLockdownActivationAssessor assessor,
        IRecoveryLockdownActivationIntentStore intentStore)
    {
        _assessor = assessor ?? throw new ArgumentNullException(nameof(assessor));
        _intentStore = intentStore ?? throw new ArgumentNullException(nameof(intentStore));
    }

    public async Task<RecoveryLockdownIntentPersistenceResult> PersistAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        DateTimeOffset nowUtc,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        // Do not accept caller-constructed evidence. Re-run cryptographic,
        // durable-lease, baseline and live capability checks at persistence time.
        var assessment = await _assessor.AssessAsync(
            manifestBytes, locallyPinnedPolicyId, locallyPinnedPolicySha256,
            signedAuthorizationEnvelope, expectedDeviceId, expectedSessionId,
            nowUtc, windows10SecurityUpdatesConfirmed, cancellationToken);

        var plan = RecoveryLockdownActivationPlan.Build(
            assessment.Evidence, assessment.Capabilities.Facts, nowUtc);

        if (plan.Status != "PlanOnly" || plan.ExecutionEnabled ||
            plan.BlockingReasons.Count != 0)
            return new RecoveryLockdownIntentPersistenceResult(plan, false);

        var intent = RecoveryLockdownActivationIntentStore.FromVerifiedEvidence(
            assessment.Evidence, signedAuthorizationEnvelope, nowUtc.ToUniversalTime());

        await _intentStore.CreateAsync(intent, cancellationToken);
        return new RecoveryLockdownIntentPersistenceResult(plan, true);
    }
}
