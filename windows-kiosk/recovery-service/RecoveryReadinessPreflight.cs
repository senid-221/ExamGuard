namespace ExamGuard.RecoveryService;

public sealed record RecoveryReadinessFacts(
    bool IsWindowsClient,
    int BuildNumber,
    string EditionId,
    bool IsAdministrator,
    bool AssignedAccessProviderAvailable,
    bool KeyboardFilterProviderAvailable,
    bool BaselineVerified,
    bool? Windows10SecurityUpdatesConfirmed,
    bool EdgeAvailable = false,
    bool EdgeProcessRecoveryVerified = false,
    bool KeyboardFilterFeatureAvailable = false,
    bool KeyboardFilterFeatureEnabled = false);

public sealed record RecoveryReadinessAssessment(
    bool CanBeginLockdown,
    IReadOnlyList<string> BlockingReasons,
    IReadOnlyList<string> Warnings,
    bool CanBeginEdgeProcessKiosk,
    IReadOnlyList<string> EdgeProcessBlockingReasons,
    string DeploymentProfile);

/// <summary>
/// Pure, fail-closed readiness decision. It evaluates supplied evidence only:
/// it does not query Windows, capture a baseline, persist a transaction, or
/// change any device policy. Neither positive result authorizes an exam or
/// applies kiosk policy; a separately approved exam session is still required.
/// </summary>
public static class RecoveryReadinessPreflight
{
    private static readonly HashSet<string> KeyboardFilterEditions =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "Enterprise",
            "Education",
            "IoTEnterprise",
            "EnterpriseS", "IoTEnterpriseS"
        };

    private static readonly HashSet<string> KnownClientEditions =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "Core", "CoreN", "CoreSingleLanguage",
            "Professional", "ProfessionalN",
            "ProfessionalEducation", "ProfessionalEducationN",
            "Education", "EducationN",
            "Enterprise", "EnterpriseN", "EnterpriseS",
            "IoTEnterprise", "IoTEnterpriseS"
        };

    public static RecoveryReadinessAssessment Evaluate(RecoveryReadinessFacts facts)
    {
        ArgumentNullException.ThrowIfNull(facts);

        var blockers = new List<string>();
        var edgeBlockers = new List<string>();
        var warnings = new List<string>();

        if (!facts.IsWindowsClient)
        {
            blockers.Add("The device is not positively identified as a supported Windows client.");
            edgeBlockers.Add("The device is not positively identified as a supported Windows client.");
        }
        if (facts.BuildNumber < 19044)
        {
            blockers.Add("Windows build is older than the minimum supported Windows 10 client baseline (19044).");
            edgeBlockers.Add("Windows build is older than the minimum supported Windows 10 client baseline (19044).");
        }
        if (string.IsNullOrWhiteSpace(facts.EditionId))
        {
            blockers.Add("Windows edition could not be identified.");
            edgeBlockers.Add("Windows edition could not be identified.");
        }
        else if (!KnownClientEditions.Contains(facts.EditionId))
        {
            blockers.Add("Windows edition is not in the recognized client-edition allowlist; manual compatibility review is required.");
            edgeBlockers.Add("Windows edition is not in the recognized client-edition allowlist; manual compatibility review is required.");
        }
        else if (!KeyboardFilterEditions.Contains(facts.EditionId))
        {
            blockers.Add("This Windows edition is not in the verified Keyboard Filter support allowlist (Enterprise, Education, Enterprise LTSC, IoT Enterprise, IoT Enterprise LTSC).");
        }

        if (!facts.IsAdministrator)
        {
            blockers.Add("The current installer/operator context does not have local administrator rights.");
            edgeBlockers.Add("The current installer/operator context does not have local administrator rights.");
        }

        if (!facts.AssignedAccessProviderAvailable)
            blockers.Add("Assigned Access configuration provider is unavailable or was not verified.");
        if (!facts.KeyboardFilterProviderAvailable)
            blockers.Add("Keyboard Filter provider is unavailable or was not verified.");
        if (!facts.BaselineVerified)
            blockers.Add("A complete, identity-bound, hash-verified Captured recovery baseline is not available.");

        if (!facts.EdgeAvailable)
            edgeBlockers.Add("Microsoft Edge is unavailable or its executable path was not verified.");
        if (!facts.EdgeProcessRecoveryVerified)
            edgeBlockers.Add("Exact ExamGuard-managed Edge process binding and release recovery have not been verified.");

        // Windows 10 22H2 is build 19045. Do not infer ESU or LTSC entitlement.
        if ((facts.BuildNumber is 19044 or 19045) && facts.Windows10SecurityUpdatesConfirmed != true)
        {
            const string reason = "Windows 10 servicing coverage (ESU or applicable LTSC channel) has not been confirmed.";
            blockers.Add(reason);
            edgeBlockers.Add(reason);
        }
        else if (facts.BuildNumber > 19045 && facts.BuildNumber < 22000)
        {
            warnings.Add("Confirm this Windows 10 installation remains within its applicable servicing lifecycle before deployment.");
        }

        var canBeginLockdown = blockers.Count == 0;
        var canBeginEdgeProcessKiosk = edgeBlockers.Count == 0;
        var profile = canBeginLockdown
            ? "WindowsSystemLockdown"
            : canBeginEdgeProcessKiosk
                ? "EdgeProcessKioskOnly"
                : "Unavailable";

        return new RecoveryReadinessAssessment(
            canBeginLockdown,
            blockers.AsReadOnly(),
            warnings.AsReadOnly(),
            canBeginEdgeProcessKiosk,
            edgeBlockers.AsReadOnly(),
            profile);
    }
}
