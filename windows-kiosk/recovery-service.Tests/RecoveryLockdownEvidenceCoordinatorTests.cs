using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownEvidenceCoordinatorTests : IDisposable
{
 test/lockdown-evidence-coordinator
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuardEvidenceTests", Guid.NewGuid().ToString("N"));
    private readonly string _deviceId = Guid.NewGuid().ToString();
    private readonly string _sessionId = Guid.NewGuid().ToString();
    private readonly string _attemptId = Guid.NewGuid().ToString();
    private readonly string _policyId = "ExamGuard.KeyboardFilter.v1";
=======
    private readonly RSA _rsa = RSA.Create(2048);
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuardEvidence-" + Guid.NewGuid().ToString("N"));
    private readonly string _transactionId = Guid.NewGuid().ToString();
    private readonly string _deviceId = Guid.NewGuid().ToString();
    private readonly string _sessionId = Guid.NewGuid().ToString();
    private readonly string _attemptId = Guid.NewGuid().ToString();
    private readonly string _baselineSha;
    private readonly DateTimeOffset _now = new(2026, 12, 29, 10, 0, 0, TimeSpan.Zero);
    private const string PolicyId = "ExamGuard.KeyboardFilter.v1";
    private string PolicySha => Convert.ToHexString(SHA256.HashData(PolicyBytes().Span)).ToLowerInvariant();

    public RecoveryLockdownEvidenceCoordinatorTests()
    {
        var manifest = CreateTransactionManifest();
        _baselineSha = manifest.BaselineSha256;
        _transactionManifest = manifest;
    }

    private readonly RecoveryTransactionManifest _transactionManifest;

    [Fact]
    public async Task AcceptsEvidenceOnlyWhenPinnedPolicyBaselineLeaseAndAuthorizationMatch()
    {
        var store = await CreateBaselineStore();
        var lease = CreateLease();
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(lease));

        var result = await coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None);

        Assert.Equal(_transactionId, result.Baseline.TransactionId);
        Assert.Equal(_attemptId, result.AcceptedLease.AttemptId);
        Assert.Equal(PolicyId, result.Policy.PolicyId);
        Assert.Equal(_sessionId, result.Authorization.SessionId);
    }
 main

    [Fact]
    public async Task RejectsWhenNoDurableAcceptedLeaseExists()
    {
 test/lockdown-evidence-coordinator
        var setup = await CreateBaselineAsync();
        var coordinator = NewCoordinator(setup.Store, new FakeLeaseStore(null));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            setup.PolicyBytes, _policyId, setup.PolicySha, "not-used",
            _deviceId, _sessionId, DateTimeOffset.UtcNow, CancellationToken.None));
=======
        var store = await CreateBaselineStore();
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(null));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None));
 main
    }

    [Theory]
    [InlineData("transaction")]
    [InlineData("device")]
    [InlineData("session")]
    [InlineData("attempt")]
    [InlineData("baseline")]
 test/lockdown-evidence-coordinator
    public async Task RejectsLeaseWithMismatchedBaselineBinding(string mismatch)
    {
        var setup = await CreateBaselineAsync();
        var lease = ValidLease(setup.BaselineSha, setup.TransactionId) with
        {
            TransactionId = mismatch == "transaction" ? Guid.NewGuid().ToString() : setup.TransactionId,
            DeviceId = mismatch == "device" ? Guid.NewGuid().ToString() : _deviceId,
            SessionId = mismatch == "session" ? Guid.NewGuid().ToString() : _sessionId,
            AttemptId = mismatch == "attempt" ? Guid.NewGuid().ToString() : _attemptId,
            BaselineSha256 = mismatch == "baseline" ? new string('c', 64) : setup.BaselineSha
        };
        var coordinator = NewCoordinator(setup.Store, new FakeLeaseStore(lease));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            setup.PolicyBytes, _policyId, setup.PolicySha, "not-used",
            _deviceId, _sessionId, DateTimeOffset.UtcNow, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsExpiredDurableLeaseBeforeAuthorizationVerification()
    {
        var setup = await CreateBaselineAsync();
        var now = DateTimeOffset.UtcNow;
        var lease = ValidLease(setup.BaselineSha, setup.TransactionId) with
        {
            IssuedAtUtc = now.AddMinutes(-20),
            DeadlineUtc = now.AddSeconds(-1)
        };
        var coordinator = NewCoordinator(setup.Store, new FakeLeaseStore(lease));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            setup.PolicyBytes, _policyId, setup.PolicySha, "not-used",
            _deviceId, _sessionId, now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsLeaseIssuedTooFarInFuture()
    {
        var setup = await CreateBaselineAsync();
        var now = DateTimeOffset.UtcNow;
        var lease = ValidLease(setup.BaselineSha, setup.TransactionId) with
        {
            IssuedAtUtc = now.AddMinutes(1),
            DeadlineUtc = now.AddMinutes(5)
        };
        var coordinator = NewCoordinator(setup.Store, new FakeLeaseStore(lease));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            setup.PolicyBytes, _policyId, setup.PolicySha, "not-used",
            _deviceId, _sessionId, now, CancellationToken.None));
    }

    private RecoveryLockdownEvidenceCoordinator NewCoordinator(
        IProtectedRecoveryTransactionStore store, IRecoverySessionLeaseAcceptanceStore leases)
    {
        var keys = new FakeKeys();
        return new RecoveryLockdownEvidenceCoordinator(
            new RecoveryBaselinePreLockdownVerifier(store),
            new RecoveryLockdownAuthorizationVerifier(keys), leases);
    }

    private async Task<BaselineSetup> CreateBaselineAsync()
    {
        var transactionId = Guid.NewGuid().ToString();
        var snapshot = JsonSerializer.Serialize(new
        {
            schemaVersion = 2,
            transactionId,
            deviceId = _deviceId,
            sessionId = _sessionId,
            attemptId = _attemptId,
            capturedAtUtc = DateTimeOffset.UtcNow.ToString("O"),
            adapters = new object[]
            {
                new { adapter = "AssignedAccess", originalState = new { wasConfigured = false, profileXml = (string?)null } },
                new { adapter = "KeyboardFilter", originalState = new { featureEnabled = false, rules = Array.Empty<object>() } }
            }
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var baselineSha = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))).ToLowerInvariant();
        var store = new ProtectedRecoveryTransactionStore(
            Path.Combine(_root, Guid.NewGuid().ToString("N")),
            "Local\\ExamGuardEvidence-" + Guid.NewGuid().ToString("N"));
        await store.CreateAsync(new RecoveryTransactionManifest(
            2, transactionId, _deviceId, _sessionId, DateTimeOffset.UtcNow.ToString("O"),
            snapshot, baselineSha, _attemptId), CancellationToken.None);

        var policy = JsonSerializer.Serialize(new
        {
            schemaVersion = 1,
            policyId = _policyId,
            displayName = "ExamGuard reviewed policy",
            platform = new { family = "WindowsClient", minimumBuild = 19045, maximumBuild = 26100 },
            components = new
            {
                assignedAccess = new { enabled = false, mode = "None" },
                keyboardFilter = new { enabled = false, supportedEditions = Array.Empty<string>(), blockedKeys = Array.Empty<string>() }
            },
            recovery = new
            {
                administratorExemptionRequired = true,
                preserveBreakoutKeyFromBaseline = true,
                blockCtrlAltDelete = false,
                rollbackRequired = true,
                postRebootReadbackRequired = true
            }
        });
        var policyBytes = Encoding.UTF8.GetBytes(policy);
        var policySha = Convert.ToHexString(SHA256.HashData(policyBytes)).ToLowerInvariant();
        return new BaselineSetup(store, transactionId, baselineSha, policyBytes, policySha);
    }

    private RecoverySessionLeaseAcceptanceRecord ValidLease(string baselineSha, string transactionId)
    {
        var now = DateTimeOffset.UtcNow;
        return new RecoverySessionLeaseAcceptanceRecord(
            1, transactionId, _deviceId, _sessionId, _attemptId,
            Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), baselineSha, new string('d', 64),
            now.AddMinutes(-1), now.AddMinutes(10), now);
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }

    private sealed record BaselineSetup(
        IProtectedRecoveryTransactionStore Store,
        string TransactionId,
        string BaselineSha,
        byte[] PolicyBytes,
        string PolicySha);

    private sealed class FakeLeaseStore(RecoverySessionLeaseAcceptanceRecord? record)
        : IRecoverySessionLeaseAcceptanceStore
    {
        public Task<RecoverySessionLeaseAcceptanceResult> AcceptAsync(
            RecoverySessionLeaseAcceptanceRecord value, CancellationToken cancellationToken) =>
            throw new NotSupportedException();

        public Task<RecoverySessionLeaseAcceptanceRecord?> ReadAsync(CancellationToken cancellationToken) =>
            Task.FromResult(record);
    }

    private sealed class FakeKeys : ITrustedLeasePublicKeyStore
    {
        public string ReadPublicKeyPem(string keyId) => throw new InvalidOperationException(
            "Authorization must not be read after a rejected durable lease.");
=======
    public async Task RejectsLeaseThatDoesNotMatchFreshBaseline(string field)
    {
        var store = await CreateBaselineStore();
        var lease = CreateLease() with
        {
            TransactionId = field == "transaction" ? Guid.NewGuid().ToString() : _transactionId,
            DeviceId = field == "device" ? Guid.NewGuid().ToString() : _deviceId,
            SessionId = field == "session" ? Guid.NewGuid().ToString() : _sessionId,
            AttemptId = field == "attempt" ? Guid.NewGuid().ToString() : _attemptId,
            BaselineSha256 = field == "baseline" ? new string('b', 64) : _baselineSha
        };
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(lease));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsExpiredDurableLease()
    {
        var store = await CreateBaselineStore();
        var lease = CreateLease() with { DeadlineUtc = _now };
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(lease));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsAuthorizationWhoseDeadlineExceedsAcceptedLease()
    {
        var store = await CreateBaselineStore();
        var lease = CreateLease() with { DeadlineUtc = _now.AddMinutes(3) };
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(lease));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None));
    }


    [Fact]
    public async Task RejectsLeaseIssuedTooFarInTheFuture()
    {
        var store = await CreateBaselineStore();
        var lease = CreateLease() with { IssuedAtUtc = _now.AddSeconds(31), DeadlineUtc = _now.AddMinutes(10) };
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(lease));
        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsLeaseWhoseDeadlineIsNotAfterItsIssueTime()
    {
        var store = await CreateBaselineStore();
        var lease = CreateLease() with { IssuedAtUtc = _now.AddMinutes(2), DeadlineUtc = _now.AddMinutes(2) };
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(lease));
        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha, CreateAuthorization(_now, _now.AddMinutes(5)),
            _deviceId, _sessionId, _now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsSignedAuthorizationBoundToAnotherSession()
    {
        var store = await CreateBaselineStore();
        var coordinator = CreateCoordinator(store, new FakeLeaseStore(CreateLease()));
        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            PolicyBytes(), PolicyId, PolicySha,
            CreateAuthorization(_now, _now.AddMinutes(5), sessionId: Guid.NewGuid().ToString()),
            _deviceId, _sessionId, _now, CancellationToken.None));
    }

    private RecoveryLockdownEvidenceCoordinator CreateCoordinator(
        IProtectedRecoveryTransactionStore store, IRecoverySessionLeaseAcceptanceStore leases) =>
        new(new RecoveryBaselinePreLockdownVerifier(store),
            new RecoveryLockdownAuthorizationVerifier(new FakeKeys(_rsa.ExportSubjectPublicKeyInfoPem())),
            leases);

    private async Task<IProtectedRecoveryTransactionStore> CreateBaselineStore()
    {
        var store = new ProtectedRecoveryTransactionStore(
            _root, "ExamGuardEvidence-" + Guid.NewGuid().ToString("N"));
        await store.CreateAsync(_transactionManifest, CancellationToken.None);
        return store;
    }

    private RecoverySessionLeaseAcceptanceRecord CreateLease() =>
        new(1, _transactionId, _deviceId, _sessionId, _attemptId,
            Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), _baselineSha,
            new string('c', 64), _now.AddMinutes(-1), _now.AddMinutes(10), _now);

    private RecoveryTransactionManifest CreateTransactionManifest()
    {
        var adapters = new object[]
        {
            new { adapter = "AssignedAccess", originalState = new { wasConfigured = false, profileXml = (string?)null } },
            new { adapter = "KeyboardFilter", originalState = new { featureEnabled = false, rules = Array.Empty<object>() } }
        };
        var snapshot = JsonSerializer.Serialize(new
        {
            schemaVersion = 2, transactionId = _transactionId, deviceId = _deviceId,
            sessionId = _sessionId, attemptId = _attemptId,
            capturedAtUtc = "2026-12-29T09:00:00+00:00", adapters
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))).ToLowerInvariant();
        return new RecoveryTransactionManifest(2, _transactionId, _deviceId, _sessionId,
            _now.ToString("O"), snapshot, hash, _attemptId);
    }

    private static ReadOnlyMemory<byte> PolicyBytes() => Encoding.UTF8.GetBytes("""
    {"schemaVersion":1,"policyId":"ExamGuard.KeyboardFilter.v1","displayName":"ExamGuard reviewed baseline","platform":{"family":"WindowsClient","minimumBuild":19045,"maximumBuild":26100},"components":{"assignedAccess":{"enabled":false,"mode":"None"},"keyboardFilter":{"enabled":false,"supportedEditions":[],"blockedKeys":[]}},"recovery":{"administratorExemptionRequired":true,"preserveBreakoutKeyFromBaseline":true,"blockCtrlAltDelete":false,"rollbackRequired":true,"postRebootReadbackRequired":true}}
    """);

    private string CreateAuthorization(DateTimeOffset issued, DateTimeOffset deadline, string? sessionId = null)
    {
        var payload = JsonSerializer.Serialize(new
        {
            v = 1, transactionId = _transactionId, deviceId = _deviceId,
            sessionId = sessionId ?? _sessionId, attemptId = _attemptId, baselineSha256 = _baselineSha,
            policyId = PolicyId, policySha256 = PolicySha,
            issuedAt = issued.ToUnixTimeMilliseconds(), deadline = deadline.ToUnixTimeMilliseconds()
        });
        var encoded = Base64Url(Encoding.UTF8.GetBytes(payload));
        var signature = _rsa.SignData(Encoding.ASCII.GetBytes(encoded), HashAlgorithmName.SHA256, RSASignaturePadding.Pss);
        return "test-key." + encoded + "." + Base64Url(signature);
    }

    private static string Base64Url(byte[] value) =>
        Convert.ToBase64String(value).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void Dispose()
    {
        _rsa.Dispose();
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }

    private sealed class FakeKeys(string pem) : ITrustedLeasePublicKeyStore
    {
        public string ReadPublicKeyPem(string keyId) =>
            keyId == "test-key" ? pem : throw new InvalidDataException("Untrusted key.");
    }

    private sealed class FakeLeaseStore(RecoverySessionLeaseAcceptanceRecord? record) : IRecoverySessionLeaseAcceptanceStore
    {
        public Task<RecoverySessionLeaseAcceptanceRecord?> ReadAsync(CancellationToken cancellationToken) =>
            Task.FromResult(record);

        public Task<RecoverySessionLeaseAcceptanceResult> AcceptAsync(
            RecoverySessionLeaseAcceptanceRecord value, CancellationToken cancellationToken) =>
            throw new NotSupportedException("Coordinator tests must remain read-only.");
 main
    }
}
