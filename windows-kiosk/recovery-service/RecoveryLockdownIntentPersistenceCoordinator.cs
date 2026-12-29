namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownIntentPersistenceResult(
    RecoveryLockdownActivationPlanResult Plan,
    bool IntentPersisted);

/// <summary>
/// Persists the immutable authorization intent only after a fresh plan-only
/// assessment passes. This is the final durable preparation step; it does not
/// dispatch policy adapters, enable optional features, advance the recovery
/// journal, or reboot Windows.
/// </summary>
public sealed class RecoveryLockdownIntentPersistenceCoordinator
{
    private readonly IRecoveryLockdownActivationIntentStore _intentStore;

    public RecoveryLockdownIntentPersistenceCoordinator(
        IRecoveryLockdownActivationIntentStore intentStore)
    {
        _intentStore = intentStore ?? throw new ArgumentNullException(nameof(intentStore));
    }

    public async Task<RecoveryLockdownIntentPersistenceResult> PersistAsync(
        RecoveryLockdownActivationAssessment assessment,
        string signedAuthorizationEnvelope,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(assessment);
        cancellationToken.ThrowIfCancellationRequested();

        // Re-evaluate using the supplied fresh capability facts and current time;
        // never trust a previously serialized or stale positive decision.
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
