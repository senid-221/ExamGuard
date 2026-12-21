using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class WindowsKeyboardFilterRestoreAdapterTests
{
    private const string State = """{"featureEnabled":false,"rules":[{"key":"Predefined:Ctrl+Alt+Del","action":"Enabled","originalValue":false}]}""";

    [Fact]
    public void BuildsEncodedPowerShellRestoreAndReadOnlyScripts()
    {
        var payload = Convert.ToBase64String(Encoding.UTF8.GetBytes(State));
        var restore = WindowsKeyboardFilterRestoreAdapter.BuildScript(payload, apply: true);
        var verify = WindowsKeyboardFilterRestoreAdapter.BuildScript(payload, apply: false);

        Assert.Contains("$apply = true", restore, StringComparison.Ordinal);
        Assert.Contains("$apply = false", verify, StringComparison.Ordinal);
        Assert.Contains(payload, restore, StringComparison.Ordinal);
        Assert.Contains("WEKF_CustomKey", restore, StringComparison.Ordinal);
        Assert.Contains("WEKF_Scancode", restore, StringComparison.Ordinal);
        Assert.Contains("feature changes require a separately approved reboot workflow", restore, StringComparison.Ordinal);
    }

    [Fact]
    public void RejectsNonBooleanOrDuplicateRuleValues()
    {
        using var invalid = JsonDocument.Parse("""{"featureEnabled":false,"rules":[{"key":"Custom:X","action":"Enabled","originalValue":"false"}]}""");
        Assert.Throws<InvalidDataException>(() => RecoveryBaselineStateValidator.Validate("KeyboardFilter", invalid.RootElement));

        using var duplicate = JsonDocument.Parse("""{"featureEnabled":false,"rules":[{"key":"Custom:X","action":"Enabled","originalValue":true},{"key":"Custom:X","action":"Enabled","originalValue":false}]}""");
        Assert.Throws<InvalidDataException>(() => RecoveryBaselineStateValidator.Validate("KeyboardFilter", duplicate.RootElement));
    }

    [Fact]
    public void RejectsNonBase64Payload()
    {
        Assert.Throws<ArgumentException>(() => WindowsKeyboardFilterRestoreAdapter.BuildScript("not safe'; exit", apply: true));
    }
}
