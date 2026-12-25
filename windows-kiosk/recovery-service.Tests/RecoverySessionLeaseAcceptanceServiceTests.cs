using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoverySessionLeaseAcceptanceServiceTests : IDisposable
{
    private const string DeviceId = "11111111-1111-4111-8111-111111111111";
    private const string SessionId = "22222222-2222-4222-8222-222222222222";
    private const string AttemptId = "33333333-3333-4333-8333-333333333333";
    private const string InstitutionId = "44444444-4444-4444-8444-444444444444";
    private const string ExamId = "55555555-5555-4555-8555-555555555555";
    private const string KeyId = "examguard-recovery-2026";
    private static readonly DateTimeOffset Now = new(2026, 12, 25, 20, 30, 0, TimeSpan.Zero);
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuard-Lease-Acceptance-" + Guid.NewGuid().ToString("N"));
    private readonly string _keys = Path.Combine(Path.GetTempPath(), "ExamGuard-Lease-Keys-" + Guid.NewGuid().ToString("N"));
    private readonly string _leaseRoot = Path.Combine(Path.GetTempPath(), "ExamGuard-Lease-Store-" + Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task AcceptsOnlyServerSignedLeaseBoundToActiveV2Manifest()
    {
        var fixture = ReadFixture();
        var store = NewStore();
        var manifest = CreateManifest(AttemptId);
        await store.CreateAsync(manifest, CancellationToken.None);
        var keyStore = NewKeyStore(fixture.PublicKeyPem);
        var verifier = new RecoveryBaselinePreLockdownVerifier(store);
        var service = new RecoverySessionLeaseAcceptanceService(
            store, verifier, keyStore, NewAcceptanceStore(), DeviceId);

        var accepted = await service.AcceptActiveLeaseAsync(fixture.Lease, Now, CancellationToken.None);

        Assert.Equal(DeviceId, accepted.Lease.DeviceId);
        Assert.Equal(SessionId, accepted.Lease.SessionId);
        Assert.Equal(AttemptId, accepted.Lease.AttemptId);
        Assert.Equal(InstitutionId, accepted.Lease.InstitutionId);
        Assert.Equal(ExamId, accepted.Lease.ExamId);
        Assert.False(accepted.AlreadyAccepted);
        Assert.Equal(manifest.TransactionId, accepted.Acceptance.TransactionId);
        Assert.Equal(64, accepted.Acceptance.LeaseSha256.Length);
        Assert.Null(await NewAcceptanceStore().ReadAsync(CancellationToken.None));
    }

    [Fact]
    public async Task RejectsLegacyV1ManifestWithoutAttemptBinding()
    {
        var store = NewStore();
        await store.CreateAsync(CreateManifest(null), CancellationToken.None);
        var service = new RecoverySessionLeaseAcceptanceService(
            store, new RecoveryBaselinePreLockdownVerifier(store), NewKeyStore(ReadFixture().PublicKeyPem), NewAcceptanceStore(), DeviceId);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            service.AcceptActiveLeaseAsync(ReadFixture().Lease, Now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsLeaseForAnotherAttemptEvenWhenItsSignatureIsValid()
    {
        var otherAttempt = Guid.NewGuid().ToString();
        var store = NewStore();
        await store.CreateAsync(CreateManifest(otherAttempt), CancellationToken.None);
        var service = new RecoverySessionLeaseAcceptanceService(
            store, new RecoveryBaselinePreLockdownVerifier(store), NewKeyStore(ReadFixture().PublicKeyPem), DeviceId);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            service.VerifyActiveLeaseAsync(ReadFixture().Lease, Now, CancellationToken.None));
    }

    [Fact]
    public async Task RejectsMissingTrustedPublicKey()
    {
        var store = NewStore();
        await store.CreateAsync(CreateManifest(AttemptId), CancellationToken.None);
        var emptyKeyStore = new TrustedLeasePublicKeyStore(_keys);
        var service = new RecoverySessionLeaseAcceptanceService(
            store, new RecoveryBaselinePreLockdownVerifier(store), emptyKeyStore, NewAcceptanceStore(), DeviceId);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            service.VerifyActiveLeaseAsync(ReadFixture().Lease, Now, CancellationToken.None));
    }

    [Fact]
    public void RejectsKeyIdPathTraversal()
    {
        Directory.CreateDirectory(_keys);
        var keyStore = new TrustedLeasePublicKeyStore(_keys);
        Assert.Throws<InvalidDataException>(() => keyStore.ReadPublicKeyPem("../outside"));
    }

    private RecoverySessionLeaseAcceptanceStore NewAcceptanceStore() =>
        new(_leaseRoot, "ExamGuardLeaseAcceptanceTest-" + Path.GetRandomFileName());

    private ProtectedRecoveryTransactionStore NewStore() =>
        new(_root, "Local\\ExamGuardLeaseAcceptance-" + Guid.NewGuid().ToString("N"));

    private TrustedLeasePublicKeyStore NewKeyStore(string pem)
    {
        Directory.CreateDirectory(_keys);
        File.WriteAllText(Path.Combine(_keys, KeyId + ".pem"), pem, new UTF8Encoding(false));
        return new TrustedLeasePublicKeyStore(_keys);
    }

    private static RecoveryTransactionManifest CreateManifest(string? attemptId)
    {
        var transactionId = Guid.NewGuid().ToString();
        var adapters = new object[]
        {
            new { adapter = "AssignedAccess", originalState = new { wasConfigured = false, profileXml = (string?)null } },
            new { adapter = "KeyboardFilter", originalState = new { featureEnabled = false, rules = Array.Empty<object>() } }
        };
        object snapshotModel = attemptId is null
            ? new
            {
                schemaVersion = 1,
                transactionId,
                deviceId = DeviceId,
                sessionId = SessionId,
                capturedAtUtc = "2026-12-25T20:00:00+00:00",
                adapters
            }
            : new
            {
                schemaVersion = 2,
                transactionId,
                deviceId = DeviceId,
                sessionId = SessionId,
                attemptId,
                capturedAtUtc = "2026-12-25T20:00:00+00:00",
                adapters
            };
        var snapshot = JsonSerializer.Serialize(snapshotModel, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        return new RecoveryTransactionManifest(
            attemptId is null ? 1 : 2, transactionId, DeviceId, SessionId,
            DateTimeOffset.UtcNow.ToString("O"), snapshot,
            Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))).ToLowerInvariant(),
            attemptId);
    }

    private static (string PublicKeyPem, string Lease) ReadFixture()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "typescript-session-lease.json");
        using var fixture = JsonDocument.Parse(File.ReadAllText(path));
        return (
            fixture.RootElement.GetProperty("publicKeyPem").GetString()!,
            fixture.RootElement.GetProperty("lease").GetString()!);
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
        if (Directory.Exists(_keys)) Directory.Delete(_keys, recursive: true);
        if (Directory.Exists(_leaseRoot)) Directory.Delete(_leaseRoot, recursive: true);
    }
}
