namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationPreflightResult(
    bool CanBeginPolicyActivation,
    IReadOnlyList<string> BlockingReasons);

/// <summary>
/// Pure, fail-closed join of already-verified signed activation evidence and
/// read-only Windows capability facts. A positive result is only permission for
/// a future transaction coordinator to begin; this class never writes the journal,
/// enables optional features, changes policy, or reboots the device.
/// </summary>
public static class RecoveryLockdownActivationPreflight
{
    // These are the only editions admitted to the Full Lockdown candidate tier.
    // Windows Pro remains on the managed Edge-process profile even if a signed
    // policy manifest accidentally lists Professional as supported.
    private static readonly HashSet<string> FullLockdownEligibleEditions = new(StringComparer.Ordinal)
    {
        "Education",
        "Enterprise",
        "IoTEnterprise"
    };

    public static RecoveryLockdownActivationPreflightResult Evaluate(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryReadinessFacts facts,
        DateTimeOffset nowUtc)
    {
        ArgumentNullException.ThrowIfNull(evidence);
        ArgumentNullException.ThrowIfNull(facts);

        var blockers = new List<string>();
        var policy = evidence.Policy;
        var now = nowUtc.ToUniversalTime();

        if (evidence.AcceptedLease.DeadlineUtc <= now ||
            evidence.Authorization.DeadlineUtc <= now)
            blockers.Add("The accepted exam lease or signed lockdown authorization has expired.");

        if (!facts.IsWindowsClient)
            blockers.Add("The device is not positively identified as a Windows client.");

        if (facts.BuildNumber < policy.MinimumBuild || facts.BuildNumber > policy.MaximumBuild)
            blockers.Add("The Windows build is outside the locally pinned policy manifest range.");

        if (!facts.IsAdministrator)
            blockers.Add("The recovery service does not have the required local administrator context.");

        if (!facts.BaselineVerified)
            blockers.Add("A fresh identity-bound, hash-verified recovery baseline is not available.");

        // Full lockdown is a two-layer policy: Assigned Access constrains the
        // student shell to the exam app, while Keyboard Filter blocks supported
        // system shortcuts. Either layer alone is limited kiosk, not Full Lockdown.
        if (!policy.AssignedAccessEnabled)
            blockers.Add("Full Lockdown requires an explicitly pinned Assigned Access profile; Keyboard Filter alone is not sufficient.");

        if (!policy.KeyboardFilterEnabled)
            blockers.Add("Full Lockdown requires an explicitly pinned Keyboard Filter policy; Assigned Access alone is limited kiosk mode.");

        if (!facts.EdgeAvailable)
            blockers.Add("A trusted Microsoft Edge executable is not available.");

        if (!facts.EdgeProcessRecoveryVerified)
            blockers.Add("Exact managed Edge process recovery has not been independently verified.");

        if (policy.AssignedAccessEnabled && !facts.AssignedAccessProviderAvailable)
            blockers.Add("The Assigned Access provider is unavailable or unverified.");

        if (policy.KeyboardFilterEnabled)
        {
            // A Disabled optional feature is still an available capability for a
            // future staged activation. Providers are required immediately only
            // when Windows reports the feature as already Enabled.
            if (!facts.KeyboardFilterFeatureAvailable)
                blockers.Add("The Keyboard Filter optional feature is unavailable or its state could not be verified.");

            if (facts.KeyboardFilterFeatureEnabled && !facts.KeyboardFilterProviderAvailable)
                blockers.Add("Keyboard Filter is enabled but its required WMI providers are unavailable or unverified.");

            if (!FullLockdownEligibleEditions.Contains(facts.EditionId))
                blockers.Add("Full Lockdown is not supported on this Windows edition; use the managed Edge-process kiosk profile.");

            if (!policy.SupportedEditions.Contains(facts.EditionId, StringComparer.Ordinal))
                blockers.Add("The current Windows edition is not explicitly supported by the pinned Keyboard Filter policy.");
        }

        if (facts.BuildNumber is 19044 or 19045 && facts.Windows10SecurityUpdatesConfirmed != true)
            blockers.Add("Windows 10 servicing coverage (ESU or applicable LTSC channel) has not been confirmed.");

        return new RecoveryLockdownActivationPreflightResult(
            blockers.Count == 0,
            blockers.AsReadOnly());
    }
}
