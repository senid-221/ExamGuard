using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationJournalStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuardActivationJournalTests", Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task PersistsAndReloadsHashChainedEvents()
    {
        var store = Store();
        var first = await store.AppendAsync(Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.IntentPersisted, Now, CancellationToken.None);
        var second = await store.AppendAsync(Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1), CancellationToken.None);

        var loaded = await Store().ReadAsync(Transaction, CancellationToken.None);
        Assert.Equal(2, loaded.Count);
        Assert.Equal(first.EntrySha256, loaded[0].EntrySha256);
        Assert.Equal(second.EntrySha256, loaded[1].EntrySha256);
        RecoveryLockdownActivationJournal.Validate(loaded);
    }

    [Fact]
    public async Task RejectsIllegalTransitionWithoutChangingDurableJournal()
    {
        var store = Store();
        await store.AppendAsync(Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.IntentPersisted, Now, CancellationToken.None);

        await Assert.ThrowsAsync<InvalidDataException>(() => store.AppendAsync(
            Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.ActivationCompleted, Now.AddSeconds(1), CancellationToken.None));

        var loaded = await store.ReadAsync(Transaction, CancellationToken.None);
        Assert.Single(loaded);
        Assert.Equal(RecoveryLockdownActivationJournal.IntentPersisted, loaded[0].Stage);
    }

    [Fact]
    public async Task RejectsCorruptOrTamperedJournalOnRead()
    {
        var store = Store();
        await store.AppendAsync(Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.IntentPersisted, Now, CancellationToken.None);
        var path = Path.Combine(_root, Transaction + ".activation-journal.json");
        var json = await File.ReadAllTextAsync(path);
        json = json.Replace(RecoveryLockdownActivationJournal.IntentPersisted,
            RecoveryLockdownActivationJournal.RollbackRequired, StringComparison.Ordinal);
        await File.WriteAllTextAsync(path, json);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            store.ReadAsync(Transaction, CancellationToken.None));
    }

    [Theory]
    [InlineData("duplicate-property")]
    [InlineData("unknown-property")]
    public async Task RejectsDuplicateOrUnknownJsonPropertiesOnRead(string mutation)
    {
        var store = Store();
        await store.AppendAsync(Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.IntentPersisted, Now, CancellationToken.None);

        var path = Path.Combine(_root, Transaction + ".activation-journal.json");
        var json = await File.ReadAllTextAsync(path);
        json = mutation switch
        {
            "duplicate-property" => json.Replace(
                "\"stage\":\"IntentPersisted\"",
                "\"stage\":\"IntentPersisted\",\"stage\":\"IntentPersisted\"",
                StringComparison.Ordinal),
                "\"stage\":\"IntentPersisted\"",
                "\"stage\":\"IntentPersisted\",\"unexpected\":true",
                "\\"stage\\":\\"IntentPersisted\\",\\"unexpected\\":true",
                StringComparison.Ordinal),
            _ => throw new ArgumentOutOfRangeException(nameof(mutation))
        };
        await File.WriteAllTextAsync(path, json);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            store.ReadAsync(Transaction, CancellationToken.None));
    }

    [Fact]
    public async Task DifferentTransactionCannotAppendToExistingJournal()
    {
        var store = Store();
        await store.AppendAsync(Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.IntentPersisted, Now, CancellationToken.None);

        await Assert.ThrowsAsync<InvalidDataException>(() => store.AppendAsync(
            Transaction, Guid.NewGuid().ToString(), Session, Attempt,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1), CancellationToken.None));
    }

    private RecoveryLockdownActivationJournalStore Store() =>
        new(_root, @"Global\ExamGuard.Tests.ActivationJournal." + Path.GetFileName(_root));

    private static readonly DateTimeOffset Now = new(2026, 12, 30, 10, 0, 0, TimeSpan.Zero);
    private static readonly string Transaction = Guid.NewGuid().ToString();
    private static readonly string Device = Guid.NewGuid().ToString();
    private static readonly string Session = Guid.NewGuid().ToString();
    private static readonly string Attempt = Guid.NewGuid().ToString();

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}