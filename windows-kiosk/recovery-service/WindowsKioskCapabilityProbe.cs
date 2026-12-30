using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;

namespace ExamGuard.RecoveryService;

public sealed record WindowsKioskCapabilityReport(
    RecoveryReadinessFacts Facts,
    string ProductName,
    string DisplayVersion,
    string BuildNumberText,
    string EdgeExecutablePath,
    IReadOnlyList<string> Observations);

/// <summary>
/// Read-only runtime capability probe. It queries OS identity, policy provider
/// availability, and Edge installation. It never enables features, changes
/// policy, creates a baseline, or asserts that process recovery is verified.
/// Baseline and managed-process recovery evidence must be supplied by their
/// independent verifiers.
/// </summary>
public sealed class WindowsKioskCapabilityProbe
{
    private const string ProviderProbeScript = """
        $ErrorActionPreference = 'Stop'
        $os = Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop
        $isWindowsClient = ([uint32]$os.ProductType -eq 1)
        $assignedAccessAvailable = $false
        try {
          # Provider registration is the capability signal. Do not require an
          # MDM_AssignedAccess instance: it may not exist before policy setup.
          $assignedClass = Get-CimClass -Namespace 'root\cimv2\mdm\dmmap' -ClassName 'MDM_AssignedAccess' -ErrorAction Stop
          $assignedAccessAvailable = ($null -ne $assignedClass -and $assignedClass.CimClassName -eq 'MDM_AssignedAccess')
        } catch { $assignedAccessAvailable = $false }

        $keyboardFilterFeatureAvailable = $false
        $keyboardFilterFeatureEnabled = $false
        $keyboardFilterProviderAvailable = $false
        try {
          # Disabled is still an available capability for a separately staged activation.
          $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
          $featureState = [string]$feature.State
          $keyboardFilterFeatureAvailable = ($featureState -in @('Enabled', 'Disabled'))
          $keyboardFilterFeatureEnabled = ($featureState -eq 'Enabled')
          if ($keyboardFilterFeatureEnabled) {
            $classes = @(
              Get-CimClass -Namespace 'root\standardcimv2\embedded' -ClassName 'WEKF_PredefinedKey' -ErrorAction Stop
              Get-CimClass -Namespace 'root\standardcimv2\embedded' -ClassName 'WEKF_CustomKey' -ErrorAction Stop
              Get-CimClass -Namespace 'root\standardcimv2\embedded' -ClassName 'WEKF_Scancode' -ErrorAction Stop
            )
            $keyboardFilterProviderAvailable = ($classes.Count -eq 3)
          }
        } catch {
          $keyboardFilterFeatureAvailable = $false
          $keyboardFilterFeatureEnabled = $false
          $keyboardFilterProviderAvailable = $false
        }

        [ordered]@{
          isWindowsClient = $isWindowsClient
          assignedAccessProviderAvailable = $assignedAccessAvailable
          keyboardFilterProviderAvailable = $keyboardFilterProviderAvailable
          keyboardFilterFeatureAvailable = $keyboardFilterFeatureAvailable
          keyboardFilterFeatureEnabled = $keyboardFilterFeatureEnabled
        } | ConvertTo-Json -Compress -Depth 3
        """;

    private readonly IReadOnlyCommandRunner _runner;

    public WindowsKioskCapabilityProbe(IReadOnlyCommandRunner runner) =>
        _runner = runner ?? throw new ArgumentNullException(nameof(runner));

    public async Task<WindowsKioskCapabilityReport> ProbeAsync(
        bool baselineVerified = false,
        bool edgeProcessRecoveryVerified = false,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("Windows kiosk capability detection is Windows-only.");

        cancellationToken.ThrowIfCancellationRequested();

        using var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
        if (key is null)
            throw new InvalidDataException("Windows edition metadata could not be read.");

        var editionId = key.GetValue("EditionID")?.ToString();
        var productName = key.GetValue("ProductName")?.ToString() ?? "Unknown";
        var displayVersion = key.GetValue("DisplayVersion")?.ToString() ?? "Unknown";
        var buildText = key.GetValue("CurrentBuildNumber")?.ToString();
        if (string.IsNullOrWhiteSpace(editionId) || !int.TryParse(buildText, out var buildNumber))
            throw new InvalidDataException("Windows edition or build metadata is incomplete.");

        var encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(ProviderProbeScript));
        var command = await _runner.RunAsync("powershell.exe",
            "-NoLogo -NoProfile -NonInteractive -EncodedCommand " + encoded,
            cancellationToken);
        if (command.ExitCode != 0)
            throw new InvalidDataException("Windows capability provider query failed; capability remains unverified.");

        var provider = ParseProviderReport(command.StandardOutput);
        var isAdministrator = new WindowsPrincipal(WindowsIdentity.GetCurrent())
            .IsInRole(WindowsBuiltInRole.Administrator);
        var edgePath = FindEdgeExecutable();
        var edgeAvailable = edgePath.Length > 0;

        var facts = new RecoveryReadinessFacts(
            IsWindowsClient: provider.IsWindowsClient,
            BuildNumber: buildNumber,
            EditionId: editionId,
            IsAdministrator: isAdministrator,
            AssignedAccessProviderAvailable: provider.AssignedAccessProviderAvailable,
            KeyboardFilterProviderAvailable: provider.KeyboardFilterProviderAvailable,
            BaselineVerified: baselineVerified,
            Windows10SecurityUpdatesConfirmed: windows10SecurityUpdatesConfirmed,
            EdgeAvailable: edgeAvailable,
            EdgeProcessRecoveryVerified: edgeProcessRecoveryVerified,
            KeyboardFilterFeatureAvailable: provider.KeyboardFilterFeatureAvailable,
            KeyboardFilterFeatureEnabled: provider.KeyboardFilterFeatureEnabled);

        var observations = new List<string>
        {
            "Windows identity and provider availability were queried read-only.",
            baselineVerified
                ? "A separate caller supplied verified baseline evidence."
                : "Recovery baseline is not verified by this capability probe.",
            edgeProcessRecoveryVerified
                ? "A separate caller supplied exact managed Edge recovery evidence."
                : "Exact managed Edge process recovery remains unverified.",
            windows10SecurityUpdatesConfirmed == true
                ? "Windows 10 servicing coverage was explicitly confirmed by the caller."
                : "Windows 10 servicing coverage was not inferred by this probe."
        };

        return new WindowsKioskCapabilityReport(
            facts, productName, displayVersion, buildText!, edgePath, observations.AsReadOnly());
    }

    internal static (bool IsWindowsClient, bool AssignedAccessProviderAvailable, bool KeyboardFilterProviderAvailable,
        bool KeyboardFilterFeatureAvailable, bool KeyboardFilterFeatureEnabled) ParseProviderReport(string json)
    {
        if (string.IsNullOrWhiteSpace(json) || json.Length > 16_384)
            throw new InvalidDataException("Windows capability report is empty or oversized.");

        using var document = JsonDocument.Parse(json, new JsonDocumentOptions
        {
            AllowTrailingCommas = false,
            CommentHandling = JsonCommentHandling.Disallow,
            MaxDepth = 4
        });
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object ||
            !TryReadBoolean(root, "isWindowsClient", out var isClient) ||
            !TryReadBoolean(root, "assignedAccessProviderAvailable", out var assigned) ||
            !TryReadBoolean(root, "keyboardFilterProviderAvailable", out var keyboard) ||
            !TryReadBoolean(root, "keyboardFilterFeatureAvailable", out var featureAvailable) ||
            !TryReadBoolean(root, "keyboardFilterFeatureEnabled", out var featureEnabled) ||
            (featureEnabled && (!featureAvailable || !keyboard)))
            throw new InvalidDataException("Windows capability report is incomplete or invalid.");

        return (isClient, assigned, keyboard, featureAvailable, featureEnabled);
    }

    internal static string BuildProbeScript() => ProviderProbeScript;

    private static bool TryReadBoolean(JsonElement root, string property, out bool value)
    {
        value = false;
        if (!root.TryGetProperty(property, out var element) ||
            element.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            return false;

        value = element.GetBoolean();
        return true;
    }

    private static string FindEdgeExecutable()
    {
        var candidates = new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "Microsoft", "Edge", "Application", "msedge.exe")
        };

        return candidates.FirstOrDefault(path => !string.IsNullOrWhiteSpace(path) && File.Exists(path)) ?? "";
    }
}
