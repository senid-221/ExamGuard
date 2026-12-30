using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationPreflightTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 29, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void BlocksPolicyWithNoEnforcementComponentEnabled()
    {
        var result = RecoveryLockdownActivationPreflight.Evaluate(
            Evidence(assignedEnabled: false, keyboardEnabled: false),
            ReadyFacts(), Now);

        Assert.False(result.CanBeginPolicyActivation);
        Assert.Contains(result.BlockingReasons, reason => reason.Contains("requires an explicitly pinned", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void AllowsOnlyEnabledAndSupportedPolicyWithFreshEvidence()
    {
        var result = RecoveryLockdownActivationPreflight.Evaluate(
            Evidence(assignedEnabled: true, keyboardEnabled: true),
            ReadyFacts(), Now);

        Assert.True(result.CanBeginPolicyActivation);
        Assert.Empty(result.BlockingReasons);
    }

    [Fact]
    public void AllowsDisabledButAvailableKeyboardFilterForFutureStagedActivation()
    {
        var facts = ReadyFacts() with
        {
            KeyboardFilterFeatureAvailable = true,
            KeyboardFilterFeatureEnabled = false,
            KeyboardFilterProviderAvailable = false
        };

        var result = RecoveryLockdownActivationPreflight.Evaluate(
            Evidence(assignedEnabled: true, keyboardEnabled: true), facts, Now);

        Assert.True(result.CanBeginPolicyActivation);
        Assert.Empty(result.BlockingReasons);
    }


    [Fact]
    public void BlocksAssignedAccessOnlyBecauseItIsLimitedKiosk()
    {
        var result = RecoveryLockdownActivationPreflight.Evaluate(
            Evidence(assignedEnabled: true, keyboardEnabled: false),
            ReadyFacts(), Now);

        Assert.False(result.CanBeginPolicyActivation);
        Assert.Contains(result.BlockingReasons, reason => reason.Contains("Keyboard Filter", StringComparison.Ordinal));
    }

    [Fact]
    public void BlocksKeyboardFilterOnlyBecauseItIsNotACompleteShellLockdown()
    {
        var result = RecoveryLockdownActivationPreflight.Evaluate(
            Evidence(assignedEnabled: false, keyboardEnabled: true),
            ReadyFacts(), Now);

        Assert.False(result.CanBeginPolicyActivation);
        Assert.Contains(result.BlockingReasons, reason => reason.Contains("Assigned Access", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("edge")]
    [InlineData("edge-recovery")]
    public void BlocksWhenTrustedEdgeOrExactProcessRecoveryIsMissing(string missing)
    {
        var facts = ReadyFacts() with
        {
            EdgeAvailable = missing != "edge",
            EdgeProcessRecoveryVerified = missing != "edge-recovery"
        };

        var result = RecoveryLockdownActivationPreflight.Evaluate(
            Evidence(assignedEnabled: true, keyboardEnabled: true), facts, Now);

        Assert.False(result.CanBeginPolicyActivation);
        Assert.NotEmpty(result.BlockingReasons);
    }

    [Theory]
    [InlineData("Professional")]
    [InlineData("Core")]
    public void BlocksFullLockdownOnProOrHomeEvenIfSignedPolicyListsTheEdition(string edition)
    {
        var evidence = Evidence(assignedEnabled: true, keyboardEnabled: true) with
        {
            Policy = Evidence(assignedEnabled: true, keyboardEnabled: true).Policy with
            {
                SupportedEditions = new[] { edition }
            }
        };
        var facts = ReadyFacts() with { EditionId = edition };

        var result = RecoveryLockdownActivationPreflight.Evaluate(evidence, facts, Now);

        Assert.False(result.CanBeginPolicyActivation);
        Assert.Contains(result.BlockingReasons, reason =>
            reason.Contains("not supported on this Windows edition", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("not-windows")]
    [InlineData("build")]
    [InlineData("not-admin")]
    [InlineData("baseline")]
    [InlineData("assigned-provider")]
    [InlineData("keyboard-feature")]
    [InlineData("keyboard-provider")]
    [InlineData("edition")]
    [InlineData("expired")]
    public void BlocksWhenAnyRequiredCapabilityOrEvidenceIsMissing(string missing)
    {
        var facts = ReadyFacts() with
        {
            IsWindowsClient = missing != "not-windows",
            BuildNumber = missing == "build" ? 19044 : 26100,
            IsAdministrator = missing != "not-admin",
            BaselineVerified = missing != "baseline",
            AssignedAccessProviderAvailable = missing != "assigned-provider",
            KeyboardFilterFeatureAvailable = missing != "keyboard-feature",
            KeyboardFilterFeatureEnabled = missing == "keyboard-provider",
            KeyboardFilterProviderAvailable = missing != "keyboard-provider",
            EditionId = missing == "edition" ? "Professional" : "Enterprise"
        };
        var evidence = Evidence(assignedEnabled: true, keyboardEnabled: true);
        if (missing == "expired")
            evidence = evidence with
            {
                AcceptedLease = evidence.AcceptedLease with { DeadlineUtc = Now },
                Authorization = evidence.Authorization with { DeadlineUtc = Now }
            };

        var result = RecoveryLockdownActivationPreflight.Evaluate(evidence, facts, Now);

        Assert.False(result.CanBeginPolicyActivation);
        Assert.NotEmpty(result.BlockingReasons);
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

    private static VerifiedLockdownActivationEvidence Evidence(bool assignedEnabled, bool keyboardEnabled)
    {
        using var document = JsonDocument.Parse("{}");
        var now = Now;
        var baseline = new VerifiedRecoveryBaseline(
            "transaction", "device", "session", now.AddMinutes(-1),
            document.RootElement.Clone(), document.RootElement.Clone(),
            new string('a', 64), "attempt");
        var lease = new RecoverySessionLeaseAcceptanceRecord(
            1, "transaction", "device", "session", "attempt",
            "lease-key", "lease-id", new string('a', 64), new string('b', 64),
            now.AddMinutes(-2), now.AddMinutes(10), now);
        var authorization = new VerifiedRecoveryLockdownAuthorization(
            "auth-key", "transaction", "device", "session", "attempt",
            new string('a', 64), "policy", new string('c', 64),
            now.AddMinutes(-1), now.AddMinutes(5));
        var policy = new VerifiedLockdownPolicyManifest(
            "policy", "Reviewed policy", 19045, 26100,
            assignedEnabled, assignedEnabled ? "SingleApp" : "None",
            keyboardEnabled, keyboardEnabled ? new[] { "Enterprise" } : Array.Empty<string>(),
            Array.Empty<string>(), new string('c', 64));

        return new VerifiedLockdownActivationEvidence(policy, authorization, lease, baseline);
    }
}
