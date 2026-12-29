using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryReadinessPreflightTests
{
    [Fact]
    public void AllowsOnlyFullyVerifiedWindows11EnterpriseReadinessFacts()
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts());

        Assert.True(result.CanBeginLockdown);
        Assert.True(result.CanBeginEdgeProcessKiosk);
        Assert.Equal("WindowsSystemLockdown", result.DeploymentProfile);
        Assert.Empty(result.BlockingReasons);
        Assert.Empty(result.EdgeProcessBlockingReasons);
    }

    [Theory]
    [InlineData("Professional")]
    [InlineData("Core")]
    [InlineData("EnterpriseS")]
    public void RecognizedEditionsOutsideKeyboardFilterAllowlistRemainEdgeProcessOnly(string edition)
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with { EditionId = edition });

        Assert.False(result.CanBeginLockdown);
        Assert.True(result.CanBeginEdgeProcessKiosk);
        Assert.Equal("EdgeProcessKioskOnly", result.DeploymentProfile);
        Assert.Contains(result.BlockingReasons, reason => reason.Contains("Keyboard Filter support allowlist", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("Core")]
    [InlineData("CoreN")]
    [InlineData("CoreSingleLanguage")]
    [InlineData("Professional")]
    [InlineData("ProfessionalN")]
    public void HomeAndProEditionsCanUseOnlyVerifiedEdgeProcessKiosk(string edition)
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with { EditionId = edition });

        Assert.False(result.CanBeginLockdown);
        Assert.True(result.CanBeginEdgeProcessKiosk);
        Assert.Equal("EdgeProcessKioskOnly", result.DeploymentProfile);
    }

    [Fact]
    public void AllowsEducationAndIoTEnterpriseSystemLockdownEditions()
    {
        foreach (var edition in new[] { "Education", "IoTEnterprise" })
        {
            var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with { EditionId = edition });
            Assert.True(result.CanBeginLockdown);
            Assert.Equal("WindowsSystemLockdown", result.DeploymentProfile);
        }
    }

    [Fact]
    public void BlocksSystemLockdownWhenAnyRequiredRecoveryEvidenceIsMissing()
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with
        {
            IsAdministrator = false,
            AssignedAccessProviderAvailable = false,
            KeyboardFilterProviderAvailable = false,
            BaselineVerified = false
        });

        Assert.False(result.CanBeginLockdown);
        Assert.False(result.CanBeginEdgeProcessKiosk);
        Assert.Equal(4, result.BlockingReasons.Count);
        Assert.Contains(result.EdgeProcessBlockingReasons, reason => reason.Contains("administrator", StringComparison.Ordinal));
    }

    [Fact]
    public void BlocksEdgeProcessKioskWhenEdgeOrExactProcessRecoveryIsNotVerified()
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with
        {
            EdgeAvailable = false,
            EdgeProcessRecoveryVerified = false
        });

        Assert.False(result.CanBeginEdgeProcessKiosk);
        Assert.Contains(result.EdgeProcessBlockingReasons, reason => reason.Contains("Microsoft Edge", StringComparison.Ordinal));
        Assert.Contains(result.EdgeProcessBlockingReasons, reason => reason.Contains("process binding", StringComparison.Ordinal));
    }

    [Fact]
    public void BlocksUnsupportedWindowsBuildsAndNonClientOperatingSystems()
    {
        var oldBuild = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with { BuildNumber = 19044 });
        var server = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with { IsWindowsClient = false });

        Assert.False(oldBuild.CanBeginLockdown);
        Assert.False(oldBuild.CanBeginEdgeProcessKiosk);
        Assert.False(server.CanBeginLockdown);
        Assert.False(server.CanBeginEdgeProcessKiosk);
    }

    [Theory]
    [InlineData(19044, null)]
    [InlineData(19044, false)]
    [InlineData(19045, null)]
    [InlineData(19045, false)]
    public void BlocksWindows10BuildsWhenServicingCoverageIsNotConfirmed(int build, bool? confirmed)
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with
        {
            BuildNumber = build,
            Windows10SecurityUpdatesConfirmed = confirmed
        });

        Assert.False(result.CanBeginLockdown);
        Assert.False(result.CanBeginEdgeProcessKiosk);
        Assert.Contains(result.BlockingReasons, reason => reason.Contains("security-update coverage", StringComparison.Ordinal));
        Assert.Contains(result.EdgeProcessBlockingReasons, reason => reason.Contains("security-update coverage", StringComparison.Ordinal));
    }

    [Fact]
    [Theory]
    [InlineData(19044)]
    [InlineData(19045)]
    public void AllowsWindows10BuildsOnlyWhenServicingCoverageIsConfirmed(int build)
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with
        {
            BuildNumber = build,
            Windows10SecurityUpdatesConfirmed = true
        });

        Assert.True(result.CanBeginLockdown);
        Assert.True(result.CanBeginEdgeProcessKiosk);
    }

    [Fact]
    public void UnknownEditionFailsClosedForBothDeploymentProfiles()
    {
        var result = RecoveryReadinessPreflight.Evaluate(ReadyFacts() with { EditionId = "UnknownEdition" });

        Assert.False(result.CanBeginLockdown);
        Assert.False(result.CanBeginEdgeProcessKiosk);
        Assert.Equal("Unavailable", result.DeploymentProfile);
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
        EdgeProcessRecoveryVerified: true);
}
