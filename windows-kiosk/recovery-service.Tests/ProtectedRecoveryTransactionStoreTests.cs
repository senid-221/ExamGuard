using System.Security.Cryptography;
using System.Text;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class ProtectedRecoveryTransactionStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuardStoreTests", Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task CreatesImmutableManifestAndReadsActiveTransaction()
    {
        var store = new ProtectedRecoveryTransactionStore(_root, "Local\\ExamGuardTest-" + Guid.NewGuid().ToString("N"));
        var manifest = CreateManifest();
        await store.CreateAsync(manifest, CancellationToken.None);
        var read = await store.ReadActiveAsync(CancellationToken.None);
        Assert.NotNull(read);
        Assert.Equal(manifest.TransactionId, read!.TransactionId);
        Assert.Equal(manifest.BaselineSha256, read.BaselineSha256);
        await Assert.ThrowsAsync<InvalidOperationException>(() => store.CreateAsync(manifest, CancellationToken.None));
    }

    [Fact]
    public async Task JournalsTransitionsAndClearsActivePointerOnlyOnVerifiedTerminalState()
    {
        var store = new ProtectedRecoveryTransactionStore(_root, "Local\\ExamGuardTest-" + Guid.NewGuid().ToString("N"));
        var manifest = CreateManifest();
        await store.CreateAsync(manifest, CancellationToken.None);
        var locked = await store.TransitionAsync(manifest.TransactionId, "Locked", CancellationToken.None);
        Assert.Equal(2, locked.Sequence);
        Assert.NotNull(await store.ReadActiveAsync(CancellationToken.None));
        var restored = await store.TransitionAsync(manifest.TransactionId, "Restored", CancellationToken.None);
        Assert.Equal(3, restored.Sequence);
        Assert.Null(await store.ReadActiveAsync(CancellationToken.None));
    }

    [Fact]
    public async Task RejectsBaselineHashMismatch()
    {
        var store = new ProtectedRecoveryTransactionStore(_root, "Local\\ExamGuardTest-" + Guid.NewGuid().ToString("N"));
        var manifest = CreateManifest() with { BaselineSha256 = new string('a', 64) };
        await Assert.ThrowsAsync<InvalidDataException>(() => store.CreateAsync(manifest, CancellationToken.None));
        Assert.Null(await store.ReadActiveAsync(CancellationToken.None));
    }

    [Fact]
    public async Task RejectsInvalidStateAndNonActiveTransaction()
    {
        var store = new ProtectedRecoveryTransactionStore(_root, "Local\\ExamGuardTest-" + Guid.NewGuid().ToString("N"));
        var manifest = CreateManifest();
        await store.CreateAsync(manifest, CancellationToken.None);
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            store.TransitionAsync(manifest.TransactionId, "RunPowerShell", CancellationToken.None));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.TransitionAsync(Guid.NewGuid().ToString(), "Restoring", CancellationToken.None));
    }

    private static RecoveryTransactionManifest CreateManifest()
    {
        const string snapshot = "{\"schemaVersion\":1,\"adapters\":[]}";
        return new RecoveryTransactionManifest(1, Guid.NewGuid().ToString(), "device-123",
            Guid.NewGuid().ToString(), DateTimeOffset.UtcNow.ToString("O"),
            snapshot, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))).ToLowerInvariant());
    }

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
