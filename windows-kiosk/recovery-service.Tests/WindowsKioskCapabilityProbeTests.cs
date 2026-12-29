using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class WindowsKioskCapabilityProbeTests
{
    [Fact]
    public void RequiresCommandRunner() =>
        Assert.Throws<ArgumentNullException>(() => new WindowsKioskCapabilityProbe(null!));

    [Fact]
    public async Task RefusesToProbeOutsideWindows()
    {
        if (OperatingSystem.IsWindows()) return;
        var probe = new WindowsKioskCapabilityProbe(new FakeRunner());
        await Assert.ThrowsAsync<PlatformNotSupportedException>(() =>
            probe.ProbeAsync(cancellationToken: CancellationToken.None));
    }

    [Fact]
    public void ParsesEnabledKeyboardFilterWithProviders()
    {
        var result = WindowsKioskCapabilityProbe.ParseProviderReport(
            """{"isWindowsClient":true,"assignedAccessProviderAvailable":true,"keyboardFilterProviderAvailable":true,"keyboardFilterFeatureAvailable":true,"keyboardFilterFeatureEnabled":true}""");

        Assert.True(result.IsWindowsClient);
        Assert.True(result.AssignedAccessProviderAvailable);
        Assert.True(result.KeyboardFilterProviderAvailable);
        Assert.True(result.KeyboardFilterFeatureAvailable);
        Assert.True(result.KeyboardFilterFeatureEnabled);
    }

    [Fact]
    public void ParsesDisabledButAvailableKeyboardFilterWithoutProviders()
    {
        var result = WindowsKioskCapabilityProbe.ParseProviderReport(
            """{"isWindowsClient":true,"assignedAccessProviderAvailable":true,"keyboardFilterProviderAvailable":false,"keyboardFilterFeatureAvailable":true,"keyboardFilterFeatureEnabled":false}""");

        Assert.True(result.KeyboardFilterFeatureAvailable);
        Assert.False(result.KeyboardFilterFeatureEnabled);
        Assert.False(result.KeyboardFilterProviderAvailable);
    }

    [Fact]
    public void ParsesUnavailableKeyboardFilterFeature()
    {
        var result = WindowsKioskCapabilityProbe.ParseProviderReport(
            """{"isWindowsClient":true,"assignedAccessProviderAvailable":true,"keyboardFilterProviderAvailable":false,"keyboardFilterFeatureAvailable":false,"keyboardFilterFeatureEnabled":false}""");

        Assert.False(result.KeyboardFilterFeatureAvailable);
        Assert.False(result.KeyboardFilterFeatureEnabled);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{}")]
    [InlineData("""{"isWindowsClient":"true","assignedAccessProviderAvailable":true,"keyboardFilterProviderAvailable":true}""")]
    [InlineData("""{"isWindowsClient":true,"assignedAccessProviderAvailable":true}""")]
    public void RejectsIncompleteOrMalformedProviderEvidence(string json) =>
        Assert.ThrowsAny<Exception>(() => WindowsKioskCapabilityProbe.ParseProviderReport(json));

    [Fact]
    public void ProbeScriptChecksAssignedAccessRegistrationWithoutRequiringPolicyInstance()
    {
        var script = WindowsKioskCapabilityProbe.BuildProbeScript();

        Assert.Contains("Get-CimClass", script, StringComparison.Ordinal);
        Assert.Contains("MDM_AssignedAccess", script, StringComparison.Ordinal);
        Assert.DoesNotContain("Get-CimInstance -Namespace 'root\\cimv2\\mdm\\dmmap'", script, StringComparison.Ordinal);
        Assert.Contains("WEKF_PredefinedKey", script, StringComparison.Ordinal);
        Assert.Contains("WEKF_CustomKey", script, StringComparison.Ordinal);
        Assert.Contains("WEKF_Scancode", script, StringComparison.Ordinal);
    }

    [Fact]
    public void ProbeScriptTreatsDisabledFeatureAsAvailableWithoutClaimingProviders()
    {
        var script = WindowsKioskCapabilityProbe.BuildProbeScript();

        Assert.Contains("$featureState -in @('Enabled', 'Disabled')", script, StringComparison.Ordinal);
        Assert.Contains("if ($keyboardFilterFeatureEnabled)", script, StringComparison.Ordinal);
        Assert.DoesNotContain("Enable-WindowsOptionalFeature", script, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void ProbeScriptIsReadOnly()
    {
        var script = WindowsKioskCapabilityProbe.BuildProbeScript();

        Assert.DoesNotContain("Set-CimInstance", script, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Enable-WindowsOptionalFeature", script, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Disable-WindowsOptionalFeature", script, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Remove-CimInstance", script, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Set-ItemProperty", script, StringComparison.OrdinalIgnoreCase);
    }

    private sealed class FakeRunner : IReadOnlyCommandRunner
    {
        public Task<CommandResult> RunAsync(string fileName, string arguments, CancellationToken cancellationToken) =>
            Task.FromResult(new CommandResult(0, "{}", string.Empty));
    }
}
