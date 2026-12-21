using System.Diagnostics;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

public sealed record WindowsBaselineObservation(string Component, string Status, string Detail);
public sealed record WindowsReadOnlyBaselineReport(
    int SchemaVersion, string CapturedAtUtc, string ComputerName,
    string WindowsProductName, string WindowsEditionId, string WindowsVersion, string WindowsBuild,
    IReadOnlyList<WindowsBaselineObservation> Observations,
    bool CompleteForRecovery, IReadOnlyList<string> BlockingGaps);

public interface IReadOnlyCommandRunner
{
    Task<CommandResult> RunAsync(string fileName, string arguments, CancellationToken cancellationToken);
}
public sealed record CommandResult(int ExitCode, string StandardOutput, string StandardError);

public sealed class WindowsPowerShellCommandRunner : IReadOnlyCommandRunner
{
    public async Task<CommandResult> RunAsync(string fileName, string arguments, CancellationToken cancellationToken)
    {
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo
            {
                FileName = fileName, Arguments = arguments, UseShellExecute = false,
                RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true
            }
        };
        if (!process.Start()) throw new InvalidOperationException("Could not start read-only inventory process.");
        var stdout = process.StandardOutput.ReadToEndAsync(cancellationToken);
        var stderr = process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken);
        return new CommandResult(process.ExitCode, await stdout, await stderr);
    }
}

/// <summary>
/// Diagnostic-only Windows inventory. It never creates a recovery manifest because
/// the exact Assigned Access profile and Keyboard Filter original rules are not captured.
/// </summary>
public sealed class WindowsReadOnlyBaselineInventory
{
    private const string InventoryScript = """
        $ErrorActionPreference = 'Stop'
        $assigned = [ordered]@{ queryStatus = 'Unavailable'; detail = 'Get-AssignedAccess is unavailable.' }
        if (Get-Command -Name 'Get-AssignedAccess' -ErrorAction SilentlyContinue) {
          try {
            $value = Get-AssignedAccess -ErrorAction Stop
            if ($null -eq $value) {
              $assigned.queryStatus = 'NoConfigurationReturned'
              $assigned.detail = 'No object returned; this is not proof that Assigned Access is unconfigured.'
            } else {
              $assigned.queryStatus = 'ConfigurationPresent'
              $assigned.detail = 'A configuration object exists; original profile XML is not captured.'
            }
          } catch {
            $assigned.queryStatus = 'QueryFailed'
            $assigned.detail = 'Get-AssignedAccess failed: ' + $_.Exception.GetType().Name
          }
        }
        $keyboard = [ordered]@{ queryStatus = 'Unavailable'; featureState = 'Unknown'; detail = 'Keyboard Filter rules are not captured.' }
        try {
          $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
          $keyboard.featureState = [string]$feature.State
          $keyboard.queryStatus = 'Queried'
          $keyboard.detail = 'Feature state queried; original Keyboard Filter rules are not captured.'
        } catch {
          $keyboard.queryStatus = 'QueryFailed'
          $keyboard.detail = 'Keyboard Filter query failed: ' + $_.Exception.GetType().Name
        }
        [ordered]@{ assignedAccess = $assigned; keyboardFilter = $keyboard } | ConvertTo-Json -Compress -Depth 5
        """;

    private readonly IReadOnlyCommandRunner _runner;
    public WindowsReadOnlyBaselineInventory(IReadOnlyCommandRunner runner) =>
        _runner = runner ?? throw new ArgumentNullException(nameof(runner));

    public async Task<WindowsReadOnlyBaselineReport> CaptureAsync(CancellationToken cancellationToken)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("Windows baseline inventory can only run on Windows.");

        var command = await _runner.RunAsync("powershell.exe",
            "-NoLogo -NoProfile -NonInteractive -Command \"" + InventoryScript + "\"", cancellationToken);
        var observations = new List<WindowsBaselineObservation>();
        var gaps = new List<string>();

        if (command.ExitCode != 0)
        {
            observations.Add(new("WindowsPolicyQueries", "QueryFailed", "PowerShell inventory failed."));
            gaps.Add("Windows policy inventory did not complete successfully.");
        }
        else
        {
            using var document = JsonDocument.Parse(command.StandardOutput);
            var root = document.RootElement;
            var assigned = root.GetProperty("assignedAccess");
            observations.Add(new("AssignedAccess",
                assigned.GetProperty("queryStatus").GetString() ?? "Unknown",
                assigned.GetProperty("detail").GetString() ?? "No detail."));
            gaps.Add("Exact Assigned Access configured state and original profile XML are not captured.");

            var keyboard = root.GetProperty("keyboardFilter");
            var featureState = keyboard.GetProperty("featureState").GetString() ?? "Unknown";
            observations.Add(new("KeyboardFilter",
                keyboard.GetProperty("queryStatus").GetString() ?? "Unknown",
                "Feature state: " + featureState + ". " + (keyboard.GetProperty("detail").GetString() ?? "")));
            gaps.Add("Keyboard Filter rules and their original values are not captured.");
        }

        const string keyPath = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        using var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(keyPath);
        return new WindowsReadOnlyBaselineReport(1, DateTimeOffset.UtcNow.ToString("O"),
            Environment.MachineName, key?.GetValue("ProductName")?.ToString() ?? "Unknown",
            key?.GetValue("EditionID")?.ToString() ?? "Unknown",
            key?.GetValue("DisplayVersion")?.ToString() ?? Environment.OSVersion.Version.ToString(),
            key?.GetValue("CurrentBuildNumber")?.ToString() ?? Environment.OSVersion.Version.Build.ToString(),
            observations, false, gaps);
    }
}
