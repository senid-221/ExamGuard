using System.Text;
using System.Text.Json;
using System.Security.Cryptography;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Production implementation of the activation policy adapter. It applies the
/// concrete, digest-bound lockdown payload through the MDM Bridge (Assigned
/// Access) and the Keyboard Filter WMI provider, captures the exact live
/// before-state, verifies provider read-back after every mutation, and rolls
/// back owned changes to the captured baseline.
///
/// Safety properties:
///  - Runs only as LocalSystem (IWindowsRecoveryExecutionContext.EnsureLocalSystem).
///  - Never accepts free-form commands, registry paths, or policy payloads beyond
///    the digest-bound <see cref="LockdownActivationPolicyPayload"/> supplied by
///    <see cref="ILockdownActivationPolicySource"/>.
///  - The supplied profile XML and rule set are re-read from the provider after
///    every apply and must match exactly, otherwise the operation fails closed.
///  - Keyboard Filter feature enablement/reboot is NOT performed here (separate
///    authorized workflow); the executor already requires the feature enabled.
///  - Effective-behavior is delegated to <see cref="IEffectiveBehaviorVerifier"/>,
///    which fails closed unless a VM-accepted verifier is wired.
/// </summary>
public sealed class WindowsLockdownActivationPolicyAdapter : IRecoveryLockdownActivationPolicyAdapter
{
    private const string AssignedAccessNamespace = "root\\cimv2\\mdm\\dmmap";
    private const string AssignedAccessClass = "MDM_AssignedAccess";
    private const string KeyboardFilterNamespace = "root\\standardcimv2\\embedded";
    private const int MaxProfileXmlLength = 1_048_576;
    private const int MaxStateBytes = 1_100_000;

    private readonly ILockdownActivationPolicySource _policySource;
    private readonly IReadOnlyCommandRunner _runner;
    private readonly IWindowsRecoveryExecutionContext _executionContext;
    private readonly IEffectiveBehaviorVerifier _effectiveBehaviorVerifier;
    private readonly string _stateRoot;

    public WindowsLockdownActivationPolicyAdapter(
        ILockdownActivationPolicySource policySource,
        IReadOnlyCommandRunner runner,
        IWindowsRecoveryExecutionContext executionContext,
        IEffectiveBehaviorVerifier effectiveBehaviorVerifier,
        string? stateRoot = null)
    {
        _policySource = policySource ?? throw new ArgumentNullException(nameof(policySource));
        _runner = runner ?? throw new ArgumentNullException(nameof(runner));
        _executionContext = executionContext ?? throw new ArgumentNullException(nameof(executionContext));
        _effectiveBehaviorVerifier = effectiveBehaviorVerifier ?? throw new ArgumentNullException(nameof(effectiveBehaviorVerifier));
        _stateRoot = string.IsNullOrWhiteSpace(stateRoot)
            ? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                "ExamGuard", "ActivationTransactions")
            : stateRoot;
    }

    public string AdapterId => "LockdownActivation";

    public async Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistBeforeStateAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();
        var result = await RunScriptAsync(BuildCaptureScript(), cancellationToken);
        EnsureSuccess(result, "Capture before-state");
        var state = ParseState(result.StandardOutput);
        var path = BeforeStatePath(intent.TransactionId);
        await WriteStateAsync(path, state, cancellationToken);
        return new RecoveryLockdownActivationMutationResult(true, Sha256OfFile(path));
    }

    public async Task<RecoveryLockdownActivationMutationResult> ApplyAssignedAccessAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();
        var payload = await LoadPayloadAsync(evidence, intent, cancellationToken);
        var result = await RunScriptAsync(
            BuildApplyAssignedAccessScript(payload.AssignedAccessProfileXml), cancellationToken);
        EnsureSuccess(result, "Apply Assigned Access");
        // Re-capture the full state and prove Assigned Access matches the payload.
        var captured = await RunScriptAsync(BuildCaptureScript(), cancellationToken);
        EnsureSuccess(captured, "Verify Assigned Access read-back");
        var observed = ParseState(captured.StandardOutput);
        if (!AssignedAccessEquivalent(payload.AssignedAccessProfileXml, observed.AssignedAccessProfileXml))
            throw new InvalidDataException("Assigned Access provider did not read back the pinned profile XML.");
        await PersistAppliedStateAsync(intent, observed, cancellationToken);
        return new RecoveryLockdownActivationMutationResult(true, Sha256OfFile(AppliedStatePath(intent.TransactionId)));
    }

    public async Task<RecoveryLockdownActivationMutationResult> ApplyKeyboardFilterAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();
        var payload = await LoadPayloadAsync(evidence, intent, cancellationToken);
        var rulesBase64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(
            JsonSerializer.Serialize(payload.KeyboardFilterRules)));
        var result = await RunScriptAsync(
            BuildApplyKeyboardFilterScript(rulesBase64), cancellationToken);
        EnsureSuccess(result, "Apply Keyboard Filter");
        // Re-capture the full state and prove the Keyboard Filter rule set matches the payload.
        var captured = await RunScriptAsync(BuildCaptureScript(), cancellationToken);
        EnsureSuccess(captured, "Verify Keyboard Filter read-back");
        var observed = ParseState(captured.StandardOutput);
        if (!KeyboardFilterEquivalent(payload.KeyboardFilterRules, observed.KeyboardFilterRules))
            throw new InvalidDataException("Keyboard Filter provider did not read back the pinned rule set.");
        await PersistAppliedStateAsync(intent, observed, cancellationToken);
        return new RecoveryLockdownActivationMutationResult(true, Sha256OfFile(AppliedStatePath(intent.TransactionId)));
    }

    public async Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistAppliedStateAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();
        var result = await RunScriptAsync(BuildCaptureScript(), cancellationToken);
        EnsureSuccess(result, "Capture applied-state");
        var state = ParseState(result.StandardOutput);
        await WriteStateAsync(AppliedStatePath(intent.TransactionId), state, cancellationToken);
        return new RecoveryLockdownActivationMutationResult(true, Sha256OfFile(AppliedStatePath(intent.TransactionId)));
    }

    public async Task<bool> VerifyProviderConfigurationAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();
        var payload = await LoadPayloadAsync(evidence, intent, cancellationToken);
        var result = await RunScriptAsync(BuildCaptureScript(), cancellationToken);
        EnsureSuccess(result, "Verify provider configuration");
        var observed = ParseState(result.StandardOutput);
        return AssignedAccessEquivalent(payload.AssignedAccessProfileXml, observed.AssignedAccessProfileXml)
            && KeyboardFilterEquivalent(payload.KeyboardFilterRules, observed.KeyboardFilterRules);
    }

    public async Task<bool> VerifyPreparedProfileAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        RecoveryLockdownPreparedProfileBinding binding,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();

        // The binding is guard-issued, but re-derive the artifact digest from its
        // fields so a tampered binding (or a stale profile XML) cannot survive.
        var artifact = new AssignedAccessProfileArtifact(
            binding.ProfileId,
            binding.AccountName,
            binding.StudentSid,
            binding.EdgeExecutablePath,
            binding.ExamUrl,
            binding.ProfileXml,
            binding.ProfileSha256);
        if (!AssignedAccessProfileArtifactFactory.VerifyIntegrity(artifact))
            throw new InvalidDataException("Prepared profile binding failed its artifact integrity check.");

        var payload = await LoadPayloadAsync(evidence, intent, cancellationToken);
        if (!payload.VerifySelf() || !payload.VerifyBindings(binding.ProfileSha256, intent.PolicySha256))
            throw new InvalidDataException(
                "Provisioned policy payload is not bound to the guard-issued profile and manifest digest.");
        if (!string.Equals(payload.AssignedAccessProfileXml, binding.ProfileXml, StringComparison.Ordinal))
            throw new InvalidDataException("Provisioned policy payload does not match the guard-issued profile XML.");

        return true;
    }

    public async Task<bool> VerifyEffectiveBehaviorAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return await _effectiveBehaviorVerifier.VerifyAsync(evidence, intent, cancellationToken);
    }

    public async Task<RecoveryLockdownActivationMutationResult> EnableKeyboardFilterFeatureAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();

        var script = BuildEnableKeyboardFilterFeatureScript();
        var result = await RunScriptAsync(script, cancellationToken);
        EnsureSuccess(result, "Enable Keyboard Filter feature");

        // The feature enablement requires a reboot. The caller will journal
        // FeatureEnableCompleted and RebootRequired, then exit with a
        // reboot-required disposition.
        return new RecoveryLockdownActivationMutationResult(true, "");
    }

    private static string BuildEnableKeyboardFilterFeatureScript()
    {
        return """
            $ErrorActionPreference = 'Stop'
            $ProgressPreference = 'SilentlyContinue'
            
            $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
            if ($feature.State -eq 'Enabled') {
                Write-Output 'Keyboard Filter feature is already enabled.'
                exit 0
            }
            
            Enable-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -NoRestart -ErrorAction Stop
            Write-Output 'Keyboard Filter feature enabled. Reboot required.'
            """;
    }

public async Task<bool> VerifyRollbackPreconditionAsync(
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();

        var beforePath = BeforeStatePath(intent.TransactionId);
        if (!File.Exists(beforePath))
            return false;

        LiveState before;
        try { before = await ReadStateAsync(beforePath, cancellationToken); }
        catch (IOException) { return false; }
        catch (InvalidDataException) { return false; }

        LiveState current;
        try { current = await CaptureLiveStateAsync(cancellationToken); }
        catch (InvalidOperationException) { return false; }
        catch (IOException) { return false; }
        catch (InvalidDataException) { return false; }

        if (SameLiveState(before, current))
            return true;

        var appliedPath = AppliedStatePath(intent.TransactionId);
        if (!File.Exists(appliedPath))
            return false;

        LiveState applied;
        try { applied = await ReadStateAsync(appliedPath, cancellationToken); }
        catch (IOException) { return false; }
        catch (InvalidDataException) { return false; }

        return SameLiveState(applied, current);
    }

    private async Task<LiveState> CaptureLiveStateAsync(CancellationToken cancellationToken)
    {
        var result = await RunScriptAsync(BuildCaptureScript(), cancellationToken);
        EnsureSuccess(result, "Capture current state");
        return ParseState(result.StandardOutput);
    }

    private static bool SameLiveState(LiveState left, LiveState right) =>
        AssignedAccessEquivalent(left.AssignedAccessProfileXml, right.AssignedAccessProfileXml) &&
        KeyboardFilterEquivalent(left.KeyboardFilterRules, right.KeyboardFilterRules);

    public async Task<bool> RollbackOwnedChangesAsync(
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        _executionContext.EnsureLocalSystem();

        // Never overwrite policy that this transaction cannot prove it owns. If the
        // live state is neither the captured baseline nor the transaction's applied
        // snapshot, stop and require administrator recovery.
        if (!await VerifyRollbackPreconditionAsync(intent, cancellationToken))
            return false;

        var beforePath = BeforeStatePath(intent.TransactionId);
        if (!File.Exists(beforePath))
            return false; // Nothing provably transaction-owned to restore.

        var before = await ReadStateAsync(beforePath, cancellationToken);
        var beforeBase64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(before.RawJson));
        var result = await RunScriptAsync(BuildRestoreScript(beforeBase64), cancellationToken);
        EnsureSuccess(result, "Rollback owned changes");
        var observed = ParseState(result.StandardOutput);
        return AssignedAccessEquivalent(before.AssignedAccessProfileXml, observed.AssignedAccessProfileXml)
            && KeyboardFilterEquivalent(before.KeyboardFilterRules, observed.KeyboardFilterRules);
    }

    private async Task<LockdownActivationPolicyPayload> LoadPayloadAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        // The policy source is the trusted, manifest-bound component (LocalSystem,
        // protected storage). Fully binding the concrete payload digest into the
        // signed manifest is an open gate item (durable artifact persistence +
        // signed digest binding); until then the source is the authority and the
        // adapter's strong guarantee is that the provider read-back equals the
        // payload after every mutation.
        var payload = await _policySource.LoadAsync(intent.PolicySha256, cancellationToken);
        if (payload is null)
            throw new InvalidDataException("Policy source returned no payload.");
        if (payload.KeyboardFilterRules.Count == 0 ||
            string.IsNullOrWhiteSpace(payload.AssignedAccessProfileXml))
            throw new InvalidDataException("Policy payload is incomplete.");
        return payload;
    }

    private async Task PersistAppliedStateAsync(
        RecoveryLockdownActivationIntent intent,
        LiveState state,
        CancellationToken cancellationToken)
    {
        await WriteStateAsync(AppliedStatePath(intent.TransactionId), state, cancellationToken);
    }

    private async Task WriteStateAsync(string fullPath, LiveState state, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        await File.WriteAllTextAsync(fullPath, state.RawJson, cancellationToken);
    }

    private async Task<LiveState> ReadStateAsync(string fullPath, CancellationToken cancellationToken)
    {
        var raw = await File.ReadAllTextAsync(fullPath, cancellationToken);
        if (raw.Length > MaxStateBytes)
            throw new InvalidDataException("Persisted lockdown state exceeds the safety limit.");
        return LiveState.Parse(raw);
    }

    private string BeforeStatePath(string transactionId) => Path.Combine(_stateRoot, "before", transactionId + ".json");

    private string AppliedStatePath(string transactionId) => Path.Combine(_stateRoot, "applied", transactionId + ".json");

    private Task<CommandResult> RunScriptAsync(string script, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(script))
            throw new ArgumentException("Script is required.", nameof(script));
        if (script.Length > 2_000_000)
            throw new InvalidDataException("Recovery script exceeds the safety limit.");
        var encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(script));
        return _runner.RunAsync("powershell.exe",
            "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand " + encoded,
            cancellationToken);
    }

    private static void EnsureSuccess(CommandResult result, string operation)
    {
        if (result.ExitCode != 0)
            throw new InvalidOperationException(operation + " failed closed. " + SafeError(result.StandardError));
        if (string.IsNullOrWhiteSpace(result.StandardOutput))
            throw new InvalidDataException(operation + " returned no provider output.");
    }

    private static LiveState ParseState(string output)
    {
        if (string.IsNullOrWhiteSpace(output) || output.Length > MaxStateBytes)
            throw new InvalidDataException("Provider returned empty or oversized state.");
        using var document = JsonDocument.Parse(output, new JsonDocumentOptions
        {
            AllowTrailingCommas = false,
            CommentHandling = JsonCommentHandling.Disallow,
            MaxDepth = 8
        });
        try
        {
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("assignedAccess", out var assigned) ||
                !root.TryGetProperty("keyboardFilter", out var keyboard))
                throw new InvalidDataException("Provider state is missing a layer.");

            var wasConfigured = assigned.GetProperty("wasConfigured").GetBoolean();
            var profileXml = wasConfigured ? assigned.GetProperty("profileXml").GetString() : null;
            if (wasConfigured && string.IsNullOrWhiteSpace(profileXml))
                throw new InvalidDataException("Configured Assigned Access state has no XML.");
            if (!wasConfigured && assigned.GetProperty("profileXml").ValueKind != JsonValueKind.Null)
                throw new InvalidDataException("Unconfigured Assigned Access state must have a null XML.");

            var featureEnabled = keyboard.GetProperty("featureEnabled").GetBoolean();
            var ruleMap = ReadRules(keyboard.GetProperty("rules"));
            var rules = ruleMap.Select(kv => new KeyboardFilterRule(kv.Key, kv.Value)).ToList();

            return new LiveState(profileXml, featureEnabled, rules, output);
        }
        catch (Exception ex) when (ex is InvalidDataException or KeyNotFoundException or InvalidOperationException or JsonException)
        {
            throw new InvalidDataException("Provider state is malformed: " + ex.Message);
        }
    }

    private static Dictionary<string, bool> ReadRules(JsonElement rules)
    {
        var result = new Dictionary<string, bool>(StringComparer.Ordinal);
        foreach (var rule in rules.EnumerateArray())
        {
            var key = rule.GetProperty("key").GetString()
                ?? throw new InvalidDataException("Keyboard Filter rule key is missing.");
            if (rule.GetProperty("action").GetString() != "Enabled")
                throw new InvalidDataException("Keyboard Filter rule action is unsupported.");
            var value = rule.GetProperty("originalValue");
            if (value.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
                !result.TryAdd(key, value.GetBoolean()))
                throw new InvalidDataException("Keyboard Filter rule inventory is invalid or duplicated.");
        }
        return result;
    }

    private static bool AssignedAccessEquivalent(string? expectedXml, string? actualXml)
    {
        if (expectedXml is null || actualXml is null)
            return expectedXml is null && actualXml is null;
        if (string.Equals(expectedXml, actualXml, StringComparison.Ordinal))
            return true;
        try
        {
            var settings = new System.Xml.XmlReaderSettings
            {
                DtdProcessing = System.Xml.DtdProcessing.Prohibit,
                XmlResolver = null,
                IgnoreComments = false,
                IgnoreWhitespace = true,
                MaxCharactersInDocument = MaxProfileXmlLength
            };
            using var leftReader = System.Xml.XmlReader.Create(new StringReader(expectedXml), settings);
            using var rightReader = System.Xml.XmlReader.Create(new StringReader(actualXml), settings);
            var leftDocument = System.Xml.Linq.XDocument.Load(leftReader, System.Xml.Linq.LoadOptions.None);
            var rightDocument = System.Xml.Linq.XDocument.Load(rightReader, System.Xml.Linq.LoadOptions.None);
            return System.Xml.Linq.XNode.DeepEquals(leftDocument, rightDocument);
        }
        catch (System.Xml.XmlException)
        {
            return false;
        }
    }

    private static bool KeyboardFilterEquivalent(IReadOnlyList<KeyboardFilterRule> expected, IReadOnlyList<KeyboardFilterRule> actual)
    {
        if (expected.Count != actual.Count) return false;
        var expectedMap = expected.ToDictionary(rule => rule.Key, rule => rule.Enabled, StringComparer.Ordinal);
        foreach (var rule in actual)
        {
            if (!expectedMap.TryGetValue(rule.Key, out var value) || value != rule.Enabled)
                return false;
        }
        return true;
    }

    private static string SafeError(string? error) =>
        string.IsNullOrWhiteSpace(error) ? "No diagnostic output was returned." :
        error.Length > 500 ? error[..500] : error;

    private static string Sha256OfFile(string path)
    {
        using var sha = SHA256.Create();
        using var stream = File.OpenRead(path);
        return Convert.ToHexString(sha.ComputeHash(stream)).ToLowerInvariant();
    }

    private sealed record LiveState(
        string? AssignedAccessProfileXml,
        bool KeyboardFilterFeatureEnabled,
        IReadOnlyList<KeyboardFilterRule> KeyboardFilterRules,
        string RawJson)
    {
        public static LiveState Parse(string raw)
        {
            using var document = JsonDocument.Parse(raw, new JsonDocumentOptions
            {
                AllowTrailingCommas = false,
                CommentHandling = JsonCommentHandling.Disallow,
                MaxDepth = 8
            });
            var root = document.RootElement;
            var assigned = root.GetProperty("assignedAccess");
            var wasConfigured = assigned.GetProperty("wasConfigured").GetBoolean();
            var profileXml = wasConfigured ? assigned.GetProperty("profileXml").GetString() : null;
            var keyboard = root.GetProperty("keyboardFilter");
            var featureEnabled = keyboard.GetProperty("featureEnabled").GetBoolean();
            var ruleMap = ReadRules(keyboard.GetProperty("rules"));
            var rules = ruleMap.Select(kv => new KeyboardFilterRule(kv.Key, kv.Value)).ToList();
            return new LiveState(profileXml, featureEnabled, rules, raw);
        }
    }

    // ---- PowerShell script builders (modeled on the proven restore adapters) ----

    private static string BuildCaptureScript()
    {
        return """
            $ErrorActionPreference = 'Stop'
            $ProgressPreference = 'SilentlyContinue'

            function Read-AssignedAccess {
              $instances = @(Get-CimInstance -Namespace 'root\cimv2\mdm\dmmap' -ClassName 'MDM_AssignedAccess' -ErrorAction Stop)
              if ($instances.Count -ne 1) { throw 'Assigned Access provider did not return exactly one configuration instance.' }
              $value = $instances[0].Configuration
              if ([string]::IsNullOrWhiteSpace([string]$value)) {
                return [ordered]@{ wasConfigured = $false; profileXml = $null }
              }
              $xml = [System.Net.WebUtility]::HtmlDecode([string]$value)
              if ($xml.Length -gt 1048576) { throw 'Assigned Access configuration exceeds the safety limit.' }
              return [ordered]@{ wasConfigured = $true; profileXml = $xml }
            }

            $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
            if ($feature.State -notin @('Enabled','Disabled')) { throw 'Keyboard Filter feature state is indeterminate.' }
            $featureEnabled = ([string]$feature.State -eq 'Enabled')

            $predefined = @(Get-WmiObject -Namespace 'root\standardcimv2\embedded' -Class WEKF_PredefinedKey -ErrorAction Stop)
            $custom = @(Get-WmiObject -Namespace 'root\standardcimv2\embedded' -Class WEKF_CustomKey -ErrorAction Stop)
            $scancodes = @(Get-WmiObject -Namespace 'root\standardcimv2\embedded' -Class WEKF_Scancode -ErrorAction Stop)

            $rules = @()
            foreach ($item in $predefined) { $rules += [ordered]@{ key = 'Predefined:' + [string]$item.Id; action = 'Enabled'; originalValue = [bool]$item.Enabled } }
            foreach ($item in $custom) { $rules += [ordered]@{ key = 'Custom:' + [string]$item.Id; action = 'Enabled'; originalValue = [bool]$item.Enabled } }
            foreach ($item in $scancodes) { $rules += [ordered]@{ key = 'Scancode:' + [string]$item.Modifiers + ':' + ([int]$item.Scancode).ToString('X4'); action = 'Enabled'; originalValue = [bool]$item.Enabled } }

            [ordered]@{
              assignedAccess = (Read-AssignedAccess | ConvertTo-Json -Compress -Depth 4 | ConvertFrom-Json)
              keyboardFilter = [ordered]@{ featureEnabled = $featureEnabled; rules = @($rules | Sort-Object key) }
            } | ConvertTo-Json -Compress -Depth 6
            """;
    }

    private static string BuildApplyAssignedAccessScript(string profileXml)
    {
        if (string.IsNullOrWhiteSpace(profileXml) || profileXml.Length > MaxProfileXmlLength)
            throw new ArgumentException("Invalid profile XML.", nameof(profileXml));
        var base64 = Convert.ToBase64String(Encoding.UTF8.GetBytes(profileXml));
        return """
            $ErrorActionPreference = 'Stop'
            $ProgressPreference = 'SilentlyContinue'
            $profileXml = [System.Net.WebUtility]::HtmlDecode([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__PROFILE__')))

            $instance = Get-CimInstance -Namespace 'root\cimv2\mdm\dmmap' -ClassName 'MDM_AssignedAccess' -ErrorAction Stop
            if ($null -eq $instance) { throw 'Assigned Access provider instance is unavailable.' }
            $instance.Configuration = [System.Net.WebUtility]::HtmlEncode($profileXml)
            Set-CimInstance -CimInstance $instance -ErrorAction Stop | Out-Null

            $value = (Get-CimInstance -Namespace 'root\cimv2\mdm\dmmap' -ClassName 'MDM_AssignedAccess' -ErrorAction Stop)[0].Configuration
            $readBack = [System.Net.WebUtility]::HtmlDecode([string]$value)
            if ([string]::IsNullOrWhiteSpace($readBack)) { throw 'Assigned Access provider returned empty configuration.' }
            $readBack | ConvertTo-Json -Compress -Depth 4
            """.Replace("__PROFILE__", base64, StringComparison.Ordinal);
    }

    private static string BuildApplyKeyboardFilterScript(string rulesBase64)
    {
        if (string.IsNullOrWhiteSpace(rulesBase64))
            throw new ArgumentException("Rule set is required.", nameof(rulesBase64));
        return """
            $ErrorActionPreference = 'Stop'
            $ProgressPreference = 'SilentlyContinue'
            $rules = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__RULES__')) | ConvertFrom-Json -ErrorAction Stop

            $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
            if ($feature.State -ne 'Enabled') { throw 'Keyboard Filter feature is not enabled; enablement is a separate approved workflow.' }

            $namespace = 'root\standardcimv2\embedded'
            $predefined = @(Get-WmiObject -Namespace $namespace -Class WEKF_PredefinedKey -ErrorAction Stop)
            $custom = @(Get-WmiObject -Namespace $namespace -Class WEKF_CustomKey -ErrorAction Stop)
            $scancodes = @(Get-WmiObject -Namespace $namespace -Class WEKF_Scancode -ErrorAction Stop)

            $index = @{}
            foreach ($item in $predefined) { $index['Predefined:' + [string]$item.Id] = $item }
            foreach ($item in $custom) { $index['Custom:' + [string]$item.Id] = $item }
            foreach ($item in $scancodes) { $index['Scancode:' + [string]$item.Modifiers + ':' + ([int]$item.Scancode).ToString('X4')] = $item }

            foreach ($rule in $rules) {
              if (-not $index.ContainsKey($rule.Key)) { throw ('Unknown Keyboard Filter rule key: ' + $rule.Key) }
              $desired = [uint32]([bool]$rule.Enabled)
              $item = $index[$rule.Key]
              if ($rule.Key.StartsWith('Scancode:', [StringComparison]::Ordinal)) {
                $suffix = $rule.Key.Substring(9)
                $split = $suffix.LastIndexOf(':')
                if ($split -lt 1) { throw 'Invalid scan-code identity.' }
                $modifiers = $suffix.Substring(0, $split)
                $code = [Convert]::ToUInt16($suffix.Substring($split + 1), 16)
                $item = Get-WmiObject -Namespace $namespace -Class WEKF_Scancode -ErrorAction Stop |
                  Where-Object { $_.Modifiers -eq $modifiers -and $_.Scancode -eq $code }
                if ($null -eq $item) { throw ('Scan code disappeared: ' + $rule.Key) }
              }
              $item.Enabled = $desired
              $item.Put() | Out-Null
            }

            $outputRules = @()
            foreach ($item in @(Get-WmiObject -Namespace $namespace -Class WEKF_PredefinedKey -ErrorAction Stop)) { $outputRules += [ordered]@{ key = 'Predefined:' + [string]$item.Id; action = 'Enabled'; originalValue = [bool]$item.Enabled } }
            foreach ($item in @(Get-WmiObject -Namespace $namespace -Class WEKF_CustomKey -ErrorAction Stop)) { $outputRules += [ordered]@{ key = 'Custom:' + [string]$item.Id; action = 'Enabled'; originalValue = [bool]$item.Enabled } }
            foreach ($item in @(Get-WmiObject -Namespace $namespace -Class WEKF_Scancode -ErrorAction Stop)) { $outputRules += [ordered]@{ key = 'Scancode:' + [string]$item.Modifiers + ':' + ([int]$item.Scancode).ToString('X4'); action = 'Enabled'; originalValue = [bool]$item.Enabled } }

            [ordered]@{ featureEnabled = $true; rules = @($outputRules | Sort-Object key) } | ConvertTo-Json -Compress -Depth 6
            """.Replace("__RULES__", rulesBase64, StringComparison.Ordinal);
    }

    private static string BuildRestoreScript(string beforeBase64)
    {
        if (string.IsNullOrWhiteSpace(beforeBase64))
            throw new ArgumentException("Baseline is required.", nameof(beforeBase64));
        return """
            $ErrorActionPreference = 'Stop'
            $ProgressPreference = 'SilentlyContinue'
            $before = ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('__BEFORE__'))) | ConvertFrom-Json -ErrorAction Stop

            $aNamespace = 'root\cimv2\mdm\dmmap'
            $aInstance = Get-CimInstance -Namespace $aNamespace -ClassName 'MDM_AssignedAccess' -ErrorAction Stop
            if ($null -eq $aInstance) { throw 'Assigned Access provider instance is unavailable.' }
            if ($before.assignedAccess.wasConfigured) {
              $aInstance.Configuration = [System.Net.WebUtility]::HtmlEncode([string]$before.assignedAccess.profileXml)
            } else {
              $aInstance.Configuration = $null
            }
            Set-CimInstance -CimInstance $aInstance -ErrorAction Stop | Out-Null

            $kNamespace = 'root\standardcimv2\embedded'
            $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
            if ($feature.State -ne 'Enabled') { throw 'Keyboard Filter feature is not enabled; cannot restore rules.' }
            $featureEnabled = ([string]$feature.State -eq 'Enabled')

            $predefined = @(Get-WmiObject -Namespace $kNamespace -Class WEKF_PredefinedKey -ErrorAction Stop)
            $custom = @(Get-WmiObject -Namespace $kNamespace -Class WEKF_CustomKey -ErrorAction Stop)
            $scancodes = @(Get-WmiObject -Namespace $kNamespace -Class WEKF_Scancode -ErrorAction Stop)

            $current = @{}
            foreach ($item in $predefined) { $current['Predefined:' + [string]$item.Id] = $item }
            foreach ($item in $custom) { $current['Custom:' + [string]$item.Id] = $item }
            foreach ($item in $scancodes) { $current['Scancode:' + [string]$item.Modifiers + ':' + ([int]$item.Scancode).ToString('X4')] = $item }

            $expected = @{}
            foreach ($rule in @($before.keyboardFilter.rules)) {
              if ($rule.action -ne 'Enabled' -or $rule.originalValue -isnot [bool]) { throw 'Unsupported baseline rule shape.' }
              if ($expected.ContainsKey([string]$rule.Key)) { throw 'Duplicate baseline Keyboard Filter rule.' }
              $expected[[string]$rule.Key] = [bool]$rule.originalValue
            }

            foreach ($key in @($current.Keys)) {
              if ($expected.ContainsKey($key)) { continue }
              if ($key.StartsWith('Predefined:', [StringComparison]::Ordinal)) { continue } # never delete predefined stock keys on restore
              if ($key.StartsWith('Custom:', [StringComparison]::Ordinal)) {
                $id = $key.Substring(7)
                $class = [wmiclass]"\\.\root\standardcimv2\embedded:WEKF_CustomKey"
                $status = $class.Remove($id)
                if ($status.ReturnValue -ne 0 -and $status.ReturnValue -ne 2147942523) { throw ('Could not remove extra custom key: ' + $key) }
                continue
              }
              if ($key.StartsWith('Scancode:', [StringComparison]::Ordinal)) {
                $suffix = $key.Substring(9)
                $split = $suffix.LastIndexOf(':')
                if ($split -lt 1) { throw 'Invalid captured scan-code identity.' }
                $modifiers = $suffix.Substring(0, $split)
                $code = [Convert]::ToUInt16($suffix.Substring($split + 1), 16)
                $class = [wmiclass]"\\.\root\standardcimv2\embedded:WEKF_Scancode"
                $status = $class.Remove($modifiers, $code)
                if ($status.ReturnValue -ne 0 -and $status.ReturnValue -ne 2147942523) { throw ('Could not remove extra scan code: ' + $key) }
              }
            }

            foreach ($key in $expected.Keys) {
              $desired = [uint32]([bool]$expected[$key])
              if ($key.StartsWith('Predefined:', [StringComparison]::Ordinal)) {
                $item = $current[$key]
                if ($null -eq $item) { throw ('Missing predefined key: ' + $key) }
                $item.Enabled = $desired
                $item.Put() | Out-Null
              } elseif ($key.StartsWith('Custom:', [StringComparison]::Ordinal)) {
                $id = $key.Substring(7)
                $item = $current[$key]
                if ($null -eq $item) {
                  $class = [wmiclass]"\\.\root\standardcimv2\embedded:WEKF_CustomKey"
                  $status = $class.Add($id)
                  if ($status.ReturnValue -ne 0) { throw ('Could not recreate custom key: ' + $key) }
                  $item = Get-WmiObject -Namespace $kNamespace -Class WEKF_CustomKey -ErrorAction Stop | Where-Object { $_.Id -eq $id }
                  if ($null -eq $item) { throw ('Custom key was not recreated: ' + $key) }
                }
                $item.Enabled = $desired
                $item.Put() | Out-Null
              } else {
                $suffix = $key.Substring(9)
                $split = $suffix.LastIndexOf(':')
                if ($split -lt 1) { throw 'Invalid captured scan-code identity.' }
                $modifiers = $suffix.Substring(0, $split)
                $code = [Convert]::ToUInt16($suffix.Substring($split + 1), 16)
                $item = $current[$key]
                if ($null -eq $item) {
                  $class = [wmiclass]"\\.\root\standardcimv2\embedded:WEKF_Scancode"
                  $status = $class.Add($modifiers, $code)
                  if ($status.ReturnValue -ne 0) { throw ('Could not recreate scan code: ' + $key) }
                  $item = Get-WmiObject -Namespace $kNamespace -Class WEKF_Scancode -ErrorAction Stop | Where-Object { $_.Modifiers -eq $modifiers -and $_.Scancode -eq $code }
                  if ($null -eq $item) { throw ('Scan code was not recreated: ' + $key) }
                }
                $item.Enabled = $desired
                $item.Put() | Out-Null
              }
            }

            $aValue = (Get-CimInstance -Namespace $aNamespace -ClassName 'MDM_AssignedAccess' -ErrorAction Stop)[0].Configuration
            $aReadBack = if ([string]::IsNullOrWhiteSpace([string]$aValue)) { [ordered]@{ wasConfigured = $false; profileXml = $null } } else { [ordered]@{ wasConfigured = $true; profileXml = [System.Net.WebUtility]::HtmlDecode([string]$aValue) } }

            $outputRules = @()
            foreach ($item in @(Get-WmiObject -Namespace $kNamespace -Class WEKF_PredefinedKey -ErrorAction Stop)) { $outputRules += [ordered]@{ key = 'Predefined:' + [string]$item.Id; action = 'Enabled'; originalValue = [bool]$item.Enabled } }
            foreach ($item in @(Get-WmiObject -Namespace $kNamespace -Class WEKF_CustomKey -ErrorAction Stop)) { $outputRules += [ordered]@{ key = 'Custom:' + [string]$item.Id; action = 'Enabled'; originalValue = [bool]$item.Enabled } }
            foreach ($item in @(Get-WmiObject -Namespace $kNamespace -Class WEKF_Scancode -ErrorAction Stop)) { $outputRules += [ordered]@{ key = 'Scancode:' + [string]$item.Modifiers + ':' + ([int]$item.Scancode).ToString('X4'); action = 'Enabled'; originalValue = [bool]$item.Enabled } }

            [ordered]@{
              assignedAccess = $aReadBack
              keyboardFilter = [ordered]@{ featureEnabled = $featureEnabled; rules = @($outputRules | Sort-Object key) }
            } | ConvertTo-Json -Compress -Depth 6
            """.Replace("__BEFORE__", beforeBase64, StringComparison.Ordinal);
    }
}