using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class WindowsLockdownActivationPolicyAdapterTests
{
    private static readonly string TransactionId = Guid.NewGuid().ToString();
    private static readonly string PolicySha256 = new string('a', 64);
    private static readonly string PayloadProfileSha256 = new string('d', 64);

    private static VerifiedLockdownActivationEvidence ReadyEvidence(DateTimeOffset now)
    {
        using var document = JsonDocument.Parse("{}");
        var baseline = new VerifiedRecoveryBaseline(
            TransactionId, Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), now.AddMinutes(-1),
            document.RootElement.Clone(), document.RootElement.Clone(), new string('a', 64), TransactionId);
        var lease = new RecoverySessionLeaseAcceptanceRecord(
            1, TransactionId, baseline.DeviceId, baseline.SessionId, TransactionId,
            "lease-key", "lease-id", new string('a', 64), new string('b', 64),
            now.AddMinutes(-2), now.AddMinutes(10), now);
        var authorization = new VerifiedRecoveryLockdownAuthorization(
            "auth-key", TransactionId, baseline.DeviceId, baseline.SessionId, TransactionId,
            new string('a', 64), "policy", new string('c', 64),
            now.AddMinutes(-1), now.AddMinutes(5));
        var policy = new VerifiedLockdownPolicyManifest(
            "policy", "Reviewed policy", 19045, 26100,
            true, "SingleApp", true, new[] { "Enterprise" }, Array.Empty<string>(), new string('c', 64));
        return new VerifiedLockdownActivationEvidence(policy, authorization, lease, baseline);
    }

    private static RecoveryLockdownActivationIntent Intent(DateTimeOffset now) => new(
        1, TransactionId, Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), Guid.NewGuid().ToString(),
        "policy", PolicySha256, new string('a', 64), "auth-key", new string('c', 64),
        now.AddMinutes(-1), now.AddMinutes(5), now.AddMinutes(10), now);

    private static LockdownActivationPolicyPayload Payload() => LockdownActivationPolicyPayload.CreateBound(
        "<AssignedAccessConfiguration><Profiles><Profile Id=\"{11111111-1111-1111-1111-111111111111}\"/></Profiles></AssignedAccessConfiguration>",
        new[]
        {
            new KeyboardFilterRule("Predefined:14", false), // Alt+F4 blocked
            new KeyboardFilterRule("Predefined:15", true),  // Tab allowed
        },
        PayloadProfileSha256,
        PolicySha256);

    [Fact]
    public async Task CapturePersistsBeforeStateAndAppliesAssignedAccessWithReadBack()
    {
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var runner = new FakeCommandRunner();
        var adapter = CreateAdapter(runner, Payload(), root: root);
        var evidence = ReadyEvidence(DateTimeOffset.UtcNow);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            var before = await adapter.CaptureAndPersistBeforeStateAsync(evidence, intent, default);
            Assert.True(before.Applied);
            Assert.True(File.Exists(Path.Combine(root, "before", TransactionId + ".json")));

            var applied = await adapter.ApplyAssignedAccessAsync(evidence, intent, default);
            Assert.True(applied.Applied);
            Assert.False(string.IsNullOrEmpty(applied.EvidenceSha256));

            // The full provider pair matches the pinned payload once both layers apply.
            await adapter.ApplyKeyboardFilterAsync(evidence, intent, default);
            Assert.True(await adapter.VerifyProviderConfigurationAsync(evidence, intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task ApplyKeyboardFilterAppliesPinnedRuleSetAndVerifies()
    {
        var runner = new FakeCommandRunner();
        var payload = Payload();
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var adapter = CreateAdapter(runner, payload, root: root);
        var evidence = ReadyEvidence(DateTimeOffset.UtcNow);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            await adapter.CaptureAndPersistBeforeStateAsync(evidence, intent, default);
            await adapter.ApplyAssignedAccessAsync(evidence, intent, default);
            var result = await adapter.ApplyKeyboardFilterAsync(evidence, intent, default);
            Assert.True(result.Applied);

            // The simulated provider now holds the pinned layers.
            Assert.True(await adapter.VerifyProviderConfigurationAsync(evidence, intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task FailsClosedWhenProviderReadBackDoesNotMatchPayload()
    {
        var runner = new FakeCommandRunner { CorruptAssignedReadBack = true };
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var adapter = CreateAdapter(runner, Payload(), root: root);
        var evidence = ReadyEvidence(DateTimeOffset.UtcNow);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            await adapter.CaptureAndPersistBeforeStateAsync(evidence, intent, default);
            await Assert.ThrowsAsync<InvalidDataException>(
                () => adapter.ApplyAssignedAccessAsync(evidence, intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task RollbackRestoresCapturedBeforeState()
    {
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var runner = new FakeCommandRunner();
        var adapter = CreateAdapter(runner, Payload(), root: root);
        var evidence = ReadyEvidence(DateTimeOffset.UtcNow);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            await adapter.CaptureAndPersistBeforeStateAsync(evidence, intent, default);
            await adapter.ApplyAssignedAccessAsync(evidence, intent, default);
            await adapter.ApplyKeyboardFilterAsync(evidence, intent, default);

            Assert.True(await adapter.VerifyProviderConfigurationAsync(evidence, intent, default));

            var rolledBack = await adapter.RollbackOwnedChangesAsync(intent, default);
            Assert.True(rolledBack);
            // After rollback the provider returns to the captured baseline, so a
            // payload verification should now fail (payload != baseline) but the
            // rollback itself must have restored the before-state successfully.
            Assert.False(await adapter.VerifyProviderConfigurationAsync(evidence, intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task RollbackReturnsFalseWhenNoBeforeStateExists()
    {
        var runner = new FakeCommandRunner();
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var adapter = CreateAdapter(runner, Payload(), root: root);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            Assert.False(await adapter.RollbackOwnedChangesAsync(intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task EffectiveBehaviorFailsClosedWithoutVerifier()
    {
        var runner = new FakeCommandRunner();
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var adapter = CreateAdapter(runner, Payload(), new UnverifiedEffectiveBehaviorVerifier(), root: root);
        var evidence = ReadyEvidence(DateTimeOffset.UtcNow);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            await adapter.CaptureAndPersistBeforeStateAsync(evidence, intent, default);
            await adapter.ApplyAssignedAccessAsync(evidence, intent, default);
            await adapter.ApplyKeyboardFilterAsync(evidence, intent, default);
            Assert.False(await adapter.VerifyEffectiveBehaviorAsync(evidence, intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    private static WindowsLockdownActivationPolicyAdapter CreateAdapter(
        FakeCommandRunner runner,
        LockdownActivationPolicyPayload payload,
        IEffectiveBehaviorVerifier? verifier = null,
        string? root = null)
    {
        var source = new StaticPolicySource(payload);
        root ??= Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        return new WindowsLockdownActivationPolicyAdapter(
            source, runner, new LocalSystemExecutionContext(), verifier ?? new UnverifiedEffectiveBehaviorVerifier(), root);
    }

    private static void TryDelete(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, recursive: true); } catch { }
    }

    [Fact]
    public async Task PreparedProfileBindingMustMatchArtifactAndProvisionedPayload()
    {
        var runner = new FakeCommandRunner();
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var now = DateTimeOffset.UtcNow;
        var intent = Intent(now);
        var artifact = CreateArtifact();
        var binding = RecoveryLockdownActivationPreparationGuard.Validate(
            artifact, StudentSid, ExamUrl, intent, now);
        var rules = new[]
        {
            new KeyboardFilterRule("Predefined:14", false),
            new KeyboardFilterRule("Predefined:15", true),
        };
        var matching = LockdownActivationPolicyPayload.CreateBound(
            artifact.ProfileXml, rules, artifact.ProfileSha256, PolicySha256);

        try
        {
            var adapter = CreateAdapter(runner, matching, root: root);
            Assert.True(await adapter.VerifyPreparedProfileAsync(
                ReadyEvidence(now), intent, binding, default));

            var tamperedPayload = LockdownActivationPolicyPayload.CreateBound(
                artifact.ProfileXml + " ", rules, artifact.ProfileSha256, PolicySha256);
            var tamperedAdapter = CreateAdapter(runner, tamperedPayload, root: root);
            await Assert.ThrowsAsync<InvalidDataException>(() =>
                tamperedAdapter.VerifyPreparedProfileAsync(
                    ReadyEvidence(now), intent, binding, default));

            var tamperedXml = artifact.ProfileXml + " ";
            var tamperedArtifact = artifact with
            {
                ProfileXml = tamperedXml,
                ProfileSha256 = AssignedAccessProfileArtifactFactory.ComputeDigest(
                    artifact with { ProfileXml = tamperedXml })
            };
            var tamperedBinding = RecoveryLockdownActivationPreparationGuard.Validate(
                tamperedArtifact, StudentSid, ExamUrl, intent, now);
            await Assert.ThrowsAsync<InvalidDataException>(() =>
                adapter.VerifyPreparedProfileAsync(
                    ReadyEvidence(now), intent, tamperedBinding, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task RollbackRefusesWhenLiveStateIsNotTransactionOwned()
    {
        var runner = new FakeCommandRunner();
        var root = Path.Combine(Path.GetTempPath(), "eg-adapter-test-" + Guid.NewGuid().ToString("N"));
        var adapter = CreateAdapter(runner, Payload(), root: root);
        var evidence = ReadyEvidence(DateTimeOffset.UtcNow);
        var intent = Intent(DateTimeOffset.UtcNow);

        try
        {
            await adapter.CaptureAndPersistBeforeStateAsync(evidence, intent, default);
            runner.TamperLiveState();

            Assert.False(await adapter.RollbackOwnedChangesAsync(intent, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    private static readonly Uri ExamUrl = new("https://examguard.citymarketbusiness.online/student/exam/123");
    private const string StudentSid = "S-1-5-21-100-200-300-1001";

    private static AssignedAccessProfileArtifact CreateArtifact()
    {
        var request = new AssignedAccessProfileRequest(
            Guid.Parse("EDB3036B-780D-487D-A375-69369D8A8F78"),
            @".\ExamGuardStudent",
            StudentSid,
            @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            ExamUrl,
            22631,
            0,
            "Education",
            159);
        return new AssignedAccessProfileArtifactFactory(new FakeIdentityResolver()).Create(request);
    }

    private sealed class FakeIdentityResolver : ILocalWindowsAccountIdentityResolver
    {
        public string ResolveLocalAccountSid(string accountName) => StudentSid;
    }

    private sealed class StaticPolicySource : ILockdownActivationPolicySource
    {
        private readonly LockdownActivationPolicyPayload _payload;
        public StaticPolicySource(LockdownActivationPolicyPayload payload) => _payload = payload;
        public Task<LockdownActivationPolicyPayload> LoadAsync(string expectedPolicySha256, CancellationToken cancellationToken) =>
            Task.FromResult(_payload);
    }

    private sealed class LocalSystemExecutionContext : IWindowsRecoveryExecutionContext
    {
        public void EnsureLocalSystem() { }
    }

    /// <summary>
    /// Simulates the provider scripts well enough for the adapter: decodes the
    /// encoded command, applies the operation to an in-memory simulated state,
    /// and returns the full capture JSON. Records the baseline on the first
    /// capture and restores it on a restore script. Supports a corruption switch
    /// to prove fail-closed read-back after the first capture.
    /// </summary>
    private sealed class FakeCommandRunner : IReadOnlyCommandRunner
    {
        public bool CorruptAssignedReadBack { get; set; }
        private string? _assignedXml;
        private readonly Dictionary<string, bool> _rules = new(StringComparer.Ordinal)
        {
            ["Predefined:14"] = true,
            ["Predefined:15"] = true,
        };
        private string? _baselineAssigned;
        private readonly Dictionary<string, bool> _baselineRules = new(StringComparer.Ordinal);
        private int _captures;

        public Task<CommandResult> RunAsync(string fileName, string arguments, CancellationToken cancellationToken)
        {
            var script = DecodeEncodedCommand(arguments);

            if (script.Contains("$before.assignedAccess.wasConfigured"))
            {
                // Restore: reset to the recorded baseline.
                _assignedXml = _baselineAssigned;
                _rules.Clear();
                foreach (var kv in _baselineRules) _rules[kv.Key] = kv.Value;
            }
            else if (script.Contains("HtmlEncode($profileXml)"))
            {
                // Apply Assigned Access: set to the pinned profile XML.
                var profileB64 = ExtractBase64Containing(script, "AssignedAccessConfiguration");
                _assignedXml = Encoding.UTF8.GetString(Convert.FromBase64String(profileB64!));
            }
            else if (script.Contains("Unknown Keyboard Filter rule key"))
            {
                // Apply Keyboard Filter: apply the pinned rule set.
                var rulesB64 = ExtractBase64Containing(script, "Predefined:");
                var rules = JsonSerializer.Deserialize<List<RuleDto>>(Encoding.UTF8.GetString(Convert.FromBase64String(rulesB64!)));
                if (rules is not null)
                    foreach (var rule in rules)
                        if (rule.Key is not null && rule.Enabled is not null)
                            _rules[rule.Key] = rule.Enabled.Value;
            }

            return Task.FromResult(new CommandResult(0, FullState(), ""));
        }

        public void TamperLiveState()
        {
            _assignedXml = "<AssignedAccessConfiguration><Profiles><Profile Id=\"33333333-3333-4333-8333-333333333333\"/></Profiles></AssignedAccessConfiguration>";
            _rules["Predefined:14"] = false;
        }

        private string FullState()
        {
            if (_captures == 0)
            {
                _baselineAssigned = _assignedXml;
                foreach (var kv in _rules) _baselineRules[kv.Key] = kv.Value;
            }
            _captures++;

            var assignedXml = _assignedXml;
            if (CorruptAssignedReadBack && _captures >= 2 && assignedXml is not null)
                assignedXml = "<AssignedAccessConfiguration><Profiles><Profile Id=\"{22222222-2222-2222-2222-222222222222}\"/></Profiles></AssignedAccessConfiguration>";

            var rules = _rules.Select(kv => new { key = kv.Key, action = "Enabled", originalValue = kv.Value })
                .OrderBy(r => r.key).ToArray();
            return JsonSerializer.Serialize(new
            {
                assignedAccess = assignedXml is null
                    ? new { wasConfigured = false, profileXml = (string?)null }
                    : new { wasConfigured = true, profileXml = (string?)assignedXml },
                keyboardFilter = new { featureEnabled = true, rules }
            });
        }

        private static string DecodeEncodedCommand(string arguments)
        {
            var marker = "-EncodedCommand ";
            var index = arguments.IndexOf(marker, StringComparison.Ordinal);
            if (index < 0) return string.Empty;
            var encoded = arguments[(index + marker.Length)..].Trim();
            return Encoding.Unicode.GetString(Convert.FromBase64String(encoded));
        }

        private static string ExtractBase64Containing(string script, string needle)
        {
            foreach (Match match in Regex.Matches(script, @"'([A-Za-z0-9+/=]{16,})'"))
            {
                try
                {
                    var decoded = Encoding.UTF8.GetString(Convert.FromBase64String(match.Groups[1].Value));
                    if (decoded.Contains(needle, StringComparison.Ordinal)) return match.Groups[1].Value;
                }
                catch (FormatException) { }
            }
            throw new InvalidOperationException("Could not locate injected payload base64 in script.");
        }

        private sealed record RuleDto(string? Key, bool? Enabled);
    }
}