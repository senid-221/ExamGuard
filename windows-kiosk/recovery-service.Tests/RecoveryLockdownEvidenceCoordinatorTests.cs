using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownEvidenceCoordinatorTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuardEvidenceTests", Guid.NewGuid().ToString("N"));
    private readonly string _deviceId = Guid.NewGuid().ToString();
    private readonly string _sessionId = Guid.NewGuid().ToString();
    private readonly string _attemptId = Guid.NewGuid().ToString();
    private readonly string _policyId = "ExamGuard.KeyboardFilter.v1";

    [Fact]
    public async Task RejectsWhenNoDurableAcceptedLeaseExists()
    {
        var setup = await CreateBaselineAsync();
        var coordinator = NewCoordinator(setup.Store, new FakeLeaseStore(null));

        await Assert.ThrowsAsync<InvalidDataException>(() => coordinator.VerifyAsync(
            setup.PolicyBytes, _policyId, setup.PolicySha, "not-used",
            _deviceId, _sessionId, DateTimeOffset.UtcNow, CancellationToken.None));
    }

    [Theory]
    [InlineData("transaction")]
    [InlineData("device")]
    [InlineData("session")]
    [InlineData("attempt")]
    [InlineData("baseline")]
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
    }
}
