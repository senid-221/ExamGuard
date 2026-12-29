namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationPlanResult(
    string Status,
    bool ExecutionEnabled,
    IReadOnlyList<string> RequiredStages,
    IReadOnlyList<string> BlockingReasons);

/// <summary>
/// Produces a read-only sequence for a future, separately implemented lockdown
/// activation transaction. It never enables Windows features, applies policy,
/// writes a journal, or reboots a device. ExecutionEnabled is permanently false
/// until a dedicated transaction executor and recovery acceptance tests exist.
/// </summary>
public static class RecoveryLockdownActivationPlan
{
    public static RecoveryLockdownActivationPlanResult Build(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryReadinessFacts facts,
        DateTimeOffset nowUtc)
    {
        var assessment = RecoveryLockdownActivationPreflight.Evaluate(evidence, facts, nowUtc);
        if (!assessment.CanBeginPolicyActivation)
        {
            return new RecoveryLockdownActivationPlanResult(
                "Blocked",
                false,
                Array.Empty<string>(),
                assessment.BlockingReasons);
        }

        var stages = new List<string>
        {
            "PersistAuthorizedActivationIntent",
        };

        if (evidence.Policy.KeyboardFilterEnabled && !facts.KeyboardFilterFeatureEnabled)
        {
            stages.Add("EnableKeyboardFilterOptionalFeature");
            stages.Add("RebootAndReacquireRecoveryService");
            stages.Add("ReprobeKeyboardFilterProviders");
        }

        if (evidence.Policy.AssignedAccessEnabled)
            stages.Add("ApplyPinnedAssignedAccessConfiguration");

        if (evidence.Policy.KeyboardFilterEnabled)
            stages.Add("ApplyPinnedKeyboardFilterRules");

        stages.Add("VerifyExactProviderConfiguration");
        stages.Add("VerifyEffectiveBehaviorAfterRequiredReboot");

        return new RecoveryLockdownActivationPlanResult(
            "PlanOnly",
            false,
            stages.AsReadOnly(),
            Array.Empty<string>());
    }
}
