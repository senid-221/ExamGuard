using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class WindowsAssignedAccessRestoreAdapterTests
{
    private const string Config = """<?xml version="1.0" encoding="utf-8"?><AssignedAccessConfiguration xmlns="http://schemas.microsoft.com/AssignedAccess/2017/config"><Profiles /></AssignedAccessConfiguration>""";

    [Fact]
    public async Task FreshRestoreIsBlockedUntilExactLockdownStateIsAvailable()
    {
        using var state = JsonDocument.Parse("""{"wasConfigured":false,"profileXml":null}""");
        var runner = new RecordingRunner("""{"wasConfigured":false,"profileXml":null}""");
        var adapter = new WindowsAssignedAccessRestoreAdapter(runner, new TestExecutionContext());

        Assert.False(await adapter.IsSafeToContinueRestoreAsync(state.RootElement, false, CancellationToken.None));
        Assert.Null(runner.FileName);
    }

    [Fact]
    public async Task InterruptedRestoreResumesOnlyWhenProviderAlreadyMatchesBaseline()
    {
        using var state = JsonDocument.Parse("""{"wasConfigured":false,"profileXml":null}""");
        var runner = new RecordingRunner("""{"wasConfigured":false,"profileXml":null}""");
        var adapter = new WindowsAssignedAccessRestoreAdapter(runner, new TestExecutionContext());

        Assert.True(await adapter.IsSafeToContinueRestoreAsync(state.RootElement, true, CancellationToken.None));
        Assert.Equal("powershell.exe", runner.FileName);
    }

    [Fact]
    public async Task InterruptedRestoreBlocksWhenProviderIsNotAtCapturedBaseline()
    {
        using var state = JsonDocument.Parse("""{"wasConfigured":false,"profileXml":null}""");
        var runner = new RecordingRunner("""{"wasConfigured":true,"profileXml":"<AssignedAccessConfiguration xmlns='http://schemas.microsoft.com/AssignedAccess/2017/config'><Profiles /></AssignedAccessConfiguration>"}""");
        var adapter = new WindowsAssignedAccessRestoreAdapter(runner, new TestExecutionContext());

        Assert.False(await adapter.IsSafeToContinueRestoreAsync(state.RootElement, true, CancellationToken.None));
    }

    [Fact]
    public void BuildsEncodedRestoreAndReadOnlyScriptsForConfiguredAndUnconfiguredBaselines()
    {
        var configured = Convert.ToBase64String(Encoding.UTF8.GetBytes(
            JsonSerializer.Serialize(new { wasConfigured = true, profileXml = Config })));
        var unconfigured = Convert.ToBase64String(Encoding.UTF8.GetBytes(
            """{"wasConfigured":false,"profileXml":null}"""));

        var restoreConfigured = WindowsAssignedAccessRestoreAdapter.BuildScript(configured, apply: true);
        var restoreUnconfigured = WindowsAssignedAccessRestoreAdapter.BuildScript(unconfigured, apply: true);
        var verify = WindowsAssignedAccessRestoreAdapter.BuildScript(configured, apply: false);

        Assert.Contains("$apply = true", restoreConfigured, StringComparison.Ordinal);
        Assert.Contains("$apply = false", verify, StringComparison.Ordinal);
        Assert.Contains("$instance.Configuration = $null", restoreUnconfigured, StringComparison.Ordinal);
        Assert.Contains("HtmlEncode", restoreConfigured, StringComparison.Ordinal);
        Assert.Contains(configured, restoreConfigured, StringComparison.Ordinal);
        Assert.Contains("root\\cimv2\\mdm\\dmmap", restoreConfigured, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsUnsafeOrMalformedAssignedAccessXml()
    {
        using var malformed = JsonDocument.Parse("""{"wasConfigured":true,"profileXml":"<AssignedAccessConfiguration>"}""");
        using var doctype = JsonDocument.Parse("""{"wasConfigured":true,"profileXml":"<!DOCTYPE x [<!ENTITY e SYSTEM 'file:///c:/secret'>]><AssignedAccessConfiguration xmlns='http://schemas.microsoft.com/AssignedAccess/2017/config'>&e;</AssignedAccessConfiguration>"}""");
        using var wrongRoot = JsonDocument.Parse("""{"wasConfigured":true,"profileXml":"<Other xmlns='http://schemas.microsoft.com/AssignedAccess/2017/config'/>"}""");

        Assert.Throws<InvalidDataException>(() => RecoveryBaselineStateValidator.Validate("AssignedAccess", malformed.RootElement));
        Assert.Throws<InvalidDataException>(() => RecoveryBaselineStateValidator.Validate("AssignedAccess", doctype.RootElement));
        Assert.Throws<InvalidDataException>(() => RecoveryBaselineStateValidator.Validate("AssignedAccess", wrongRoot.RootElement));
    }

    [Fact]
    public void AcceptsOnlyExplicitUnconfiguredNullBaseline()
    {
        using var valid = JsonDocument.Parse("""{"wasConfigured":false,"profileXml":null}""");
        using var invalid = JsonDocument.Parse("""{"wasConfigured":false,"profileXml":""}""");

        RecoveryBaselineStateValidator.Validate("AssignedAccess", valid.RootElement);
        Assert.Throws<InvalidDataException>(() => RecoveryBaselineStateValidator.Validate("AssignedAccess", invalid.RootElement));
    }

    [Fact]
    public void ComparesXmlIgnoringFormattingButNotConfigurationContent()
    {
        var compact = Config;
        var formatted = """
            <?xml version="1.0" encoding="utf-8"?>
            <AssignedAccessConfiguration xmlns="http://schemas.microsoft.com/AssignedAccess/2017/config">
              <Profiles />
            </AssignedAccessConfiguration>
            """;
        var different = """<AssignedAccessConfiguration xmlns="http://schemas.microsoft.com/AssignedAccess/2017/config"><Configs /></AssignedAccessConfiguration>""";

        Assert.True(WindowsAssignedAccessRestoreAdapter.EquivalentXml(compact, formatted));
        Assert.False(WindowsAssignedAccessRestoreAdapter.EquivalentXml(compact, different));
    }

    [Fact]
    public async Task RefusesToRunOutsideLocalSystemBeforeStartingPowerShell()
    {
        using var state = JsonDocument.Parse("""{"wasConfigured":false,"profileXml":null}""");
        var runner = new DeniedRunner();
        var adapter = new WindowsAssignedAccessRestoreAdapter(runner, new NonSystemExecutionContext());

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            adapter.VerifyBaselineAsync(state.RootElement, CancellationToken.None));
        Assert.False(runner.WasCalled);
    }

    private sealed class TestExecutionContext : IWindowsRecoveryExecutionContext
    {
        public void EnsureLocalSystem() { }
    }

    private sealed class RecordingRunner(string output) : IReadOnlyCommandRunner
    {
        public string? FileName { get; private set; }
        public Task<CommandResult> RunAsync(string fileName, string arguments, CancellationToken cancellationToken)
        {
            FileName = fileName;
            return Task.FromResult(new CommandResult(0, output, string.Empty));
        }
    }

    private sealed class NonSystemExecutionContext : IWindowsRecoveryExecutionContext
    {
        public void EnsureLocalSystem() =>
            throw new UnauthorizedAccessException("LocalSystem is required.");
    }

    private sealed class DeniedRunner : IReadOnlyCommandRunner
    {
        public bool WasCalled { get; private set; }
        public Task<CommandResult> RunAsync(string fileName, string arguments, CancellationToken cancellationToken)
        {
            WasCalled = true;
            throw new InvalidOperationException("PowerShell must not start.");
        }
    }

    [Fact]
    public void RejectsUnsafeBase64Payload()
    {
        Assert.Throws<ArgumentException>(() => WindowsAssignedAccessRestoreAdapter.BuildScript("bad'; exit", apply: true));
    }
}
