using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationPlanTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 29, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void DisabledAvailableKeyboardFilterPlansEnablementAndRebootButNeverExecution()
    {
        var evidence = Evidence(assignedEnabled: true, keyboardEnabled: true);
        var facts = ReadyFacts() with
        {
            KeyboardFilterFeatureEnabled = false,
            KeyboardFilterProviderAvailable = false
        };

        var result = RecoveryLockdownActivationPlan.Build(evidence, facts, Now);

        Assert.Equal("PlanOnly", result.Status);
        Assert.False(result.ExecutionEnabled);
        Assert.Equal(new[]
        {
            "PersistAuthorizedActivationIntent",
            "EnableKeyboardFilterOptionalFeature",
            "RebootAndReacquireRecoveryService",
            "ReprobeKeyboardFilterProviders",
            "ApplyPinnedAssignedAccessConfiguration",
            "ApplyPinnedKeyboardFilterRules",
            "VerifyExactProviderConfiguration",
            "VerifyEffectiveBehaviorAfterRequiredReboot"
        }, result.RequiredStages);
        Assert.Empty(result.BlockingReasons);
    }

    [Fact]
    public void AlreadyEnabledKeyboardFilterDoesNotPlanFeatureReboot()
    {
        var result = RecoveryLockdownActivationPlan.Build(
            Evidence(assignedEnabled: true, keyboardEnabled: true),
            ReadyFacts(),
            Now);

        Assert.Equal("PlanOnly", result.Status);
        Assert.False(result.ExecutionEnabled);
        Assert.DoesNotContain("EnableKeyboardFilterOptionalFeature", result.RequiredStages);
        Assert.DoesNotContain("RebootAndReacquireRecoveryService", result.RequiredStages);
        Assert.Contains("ApplyPinnedAssignedAccessConfiguration", result.RequiredStages);
        Assert.Contains("ApplyPinnedKeyboardFilterRules", result.RequiredStages);
    }

    [Fact]
    public void AssignedAccessOnlyPolicyDoesNotPlanKeyboardFilterOperations()
    {
        var result = RecoveryLockdownActivationPlan.Build(
            Evidence(assignedEnabled: true, keyboardEnabled: false),
            ReadyFacts(),
            Now);

        Assert.Equal("Blocked", result.Status);
        Assert.False(result.ExecutionEnabled);
        Assert.Empty(result.RequiredStages);
        Assert.Contains(result.BlockingReasons, reason => reason.Contains("Keyboard Filter", StringComparison.Ordinal));
    }

    [Fact]
    public void MissingEvidenceBlocksPlanAndReturnsNoStages()
    {
        var facts = ReadyFacts() with { BaselineVerified = false };

        var result = RecoveryLockdownActivationPlan.Build(
            Evidence(assignedEnabled: true, keyboardEnabled: true), facts, Now);

        Assert.Equal("Blocked", result.Status);
        Assert.False(result.ExecutionEnabled);
        Assert.Empty(result.RequiredStages);
        Assert.NotEmpty(result.BlockingReasons);
    }

    [Fact]
    public void WindowsProRemainsBlockedEvenWhenSignedPolicyListsProfessional()
    {
        var result = RecoveryLockdownActivationPlan.Build(
            Evidence(assignedEnabled: true, keyboardEnabled: true, supportedEdition: "Professional"),
            ReadyFacts() with { EditionId = "Professional" },
            Now);

        Assert.Equal("Blocked", result.Status);
        Assert.False(result.ExecutionEnabled);
        Assert.Empty(result.RequiredStages);
        Assert.Contains(result.BlockingReasons,
            reason => reason.Contains("not supported on this Windows edition", StringComparison.Ordinal));
    }

    [Fact]
    public void Windows10BuildRequiresExplicitServicingConfirmation()
    {
        var result = RecoveryLockdownActivationPlan.Build(
            Evidence(assignedEnabled: true, keyboardEnabled: true),
            ReadyFacts() with { BuildNumber = 19045, Windows10SecurityUpdatesConfirmed = false },
            Now);

        Assert.Equal("Blocked", result.Status);
        Assert.False(result.ExecutionEnabled);
        Assert.Empty(result.RequiredStages);
        Assert.Contains(result.BlockingReasons,
            reason => reason.Contains("servicing coverage", StringComparison.Ordinal));
    }

    private static RecoveryReadinessFacts ReadyFacts() => new(
        IsWindowsClient: true,
        BuildNumber: 26100,
        EditionId: "Enterprise",
        IsAdministrator: true,
        AssignedAccessProviderAvailable: true,
        KeyboardFilterProviderAvailable: true,
        BaselineVerified: true,
        Windows10SecurityUpdatesConfirmed: null,
        EdgeAvailable: true,
        EdgeProcessRecoveryVerified: true,
        KeyboardFilterFeatureAvailable: true,
        KeyboardFilterFeatureEnabled: true);

    private static VerifiedLockdownActivationEvidence Evidence(
        bool assignedEnabled, bool keyboardEnabled, string supportedEdition = "Enterprise")
    {
        using var document = JsonDocument.Parse("{}");
        var baseline = new VerifiedRecoveryBaseline(
            "transaction", "device", "session", Now.AddMinutes(-1),
            document.RootElement.Clone(), document.RootElement.Clone(),
            new string('a', 64), "attempt");
        var lease = new RecoverySessionLeaseAcceptanceRecord(
            1, "transaction", "device", "session", "attempt",
            "lease-key", "lease-id", new string('a', 64), new string('b', 64),
            Now.AddMinutes(-2), Now.AddMinutes(10), Now);
        var authorization = new VerifiedRecoveryLockdownAuthorization(
            "auth-key", "transaction", "device", "session", "attempt",
            new string('a', 64), "policy", new string('c', 64),
            Now.AddMinutes(-1), Now.AddMinutes(5));
        var policy = new VerifiedLockdownPolicyManifest(
            "policy", "Reviewed policy", 19045, 26100,
            assignedEnabled, assignedEnabled ? "SingleApp" : "None",
            keyboardEnabled, keyboardEnabled ? new[] { supportedEdition } : Array.Empty<string>(),
            Array.Empty<string>(), new string('c', 64));

        return new VerifiedLockdownActivationEvidence(policy, authorization, lease, baseline);
    }
}
