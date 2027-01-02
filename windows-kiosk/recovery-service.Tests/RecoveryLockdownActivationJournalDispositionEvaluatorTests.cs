using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationJournalDispositionEvaluatorTests
{
    [Theory]
    [InlineData(RecoveryLockdownActivationJournal.ActivationCompleted, RecoveryLockdownActivationJournalDisposition.ActivationVerified)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackCompleted, RecoveryLockdownActivationJournalDisposition.RollbackVerified)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackRequired, RecoveryLockdownActivationJournalDisposition.RollbackRequired)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackStarted, RecoveryLockdownActivationJournalDisposition.RollbackInProgress)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackFailed, RecoveryLockdownActivationJournalDisposition.RollbackFailed)]
    [InlineData(RecoveryLockdownActivationJournal.ActivationFailed, RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview)]
    [InlineData(RecoveryLockdownActivationJournal.IntentPersisted, RecoveryLockdownActivationJournalDisposition.ActivationInProgress)]
    [InlineData(RecoveryLockdownActivationJournal.AppliedStateDigestBound, RecoveryLockdownActivationJournalDisposition.ActivationInProgress)]
    [InlineData(RecoveryLockdownActivationJournal.EffectiveBehaviorVerified, RecoveryLockdownActivationJournalDisposition.ActivationInProgress)]
    public void Evaluate_ClassifiesLastStageWithoutTreatingFailureAsSafe(string stage, RecoveryLockdownActivationJournalDisposition expected)
    {
        Assert.Equal(expected, RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate(stage));
    }

    [Fact]
    public void Evaluate_RejectsUnknownStage() =>
        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate("UnknownStage"));

    [Fact]
    public async Task InspectionService_AcceptsJournalOnlyWhenEveryIdentityFieldMatches()
    {
        var entries = CreateEntries();
        var store = new FakeStore(entries);
        var service = new RecoveryLockdownActivationJournalInspectionService(store);

        var result = await service.InspectAsync(Transaction, Device, Session, Attempt);

        Assert.Equal(entries, result);
        Assert.Equal(Transaction, store.LastReadTransactionId);
    }

    [Theory]
    [InlineData("device")]
    [InlineData("session")]
    [InlineData("attempt")]
    [InlineData("transaction")]
    public async Task InspectionService_RejectsMismatchedTransactionIdentity(string mismatch)
    {
        var store = new FakeStore(CreateEntries());
        var service = new RecoveryLockdownActivationJournalInspectionService(store);
        var transaction = mismatch == "transaction" ? Guid.NewGuid().ToString() : Transaction;
        var device = mismatch == "device" ? Guid.NewGuid().ToString() : Device;
        var session = mismatch == "session" ? Guid.NewGuid().ToString() : Session;
        var attempt = mismatch == "attempt" ? Guid.NewGuid().ToString() : Attempt;

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            service.InspectAsync(transaction, device, session, attempt));
    }

    [Fact]
    public async Task InspectionService_PropagatesCorruptStoreFailure()
    {
        var store = new FakeStore(Array.Empty<RecoveryLockdownActivationJournalEntry>())
        {
            ReadException = new InvalidDataException("corrupt journal")
        };
        var service = new RecoveryLockdownActivationJournalInspectionService(store);

        var error = await Assert.ThrowsAsync<InvalidDataException>(() =>
            service.InspectAsync(Transaction, Device, Session, Attempt));

        Assert.Equal("corrupt journal", error.Message);
    }

    private static IReadOnlyList<RecoveryLockdownActivationJournalEntry> CreateEntries()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.IntentPersisted, Now));
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1)));
        return entries;
    }

    private static readonly DateTimeOffset Now = new(2026, 12, 30, 10, 0, 0, TimeSpan.Zero);
    private static readonly string Transaction = Guid.NewGuid().ToString();
    private static readonly string Device = Guid.NewGuid().ToString();
    private static readonly string Session = Guid.NewGuid().ToString();
    private static readonly string Attempt = Guid.NewGuid().ToString();

    private sealed class FakeStore(IReadOnlyList<RecoveryLockdownActivationJournalEntry> entries)
        : IRecoveryLockdownActivationJournalStore
    {
        public string? LastReadTransactionId { get; private set; }
        public Exception? ReadException { get; init; }

        public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
            string transactionId, CancellationToken cancellationToken)
        {
            LastReadTransactionId = transactionId;
            if (ReadException is not null) throw ReadException;
            return Task.FromResult(entries);
        }

        public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
            string transactionId, string deviceId, string sessionId, string attemptId,
            string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
            string? evidenceSha256 = null) =>
            throw new NotSupportedException("Inspection tests must never append or mutate the journal.");
    }
}
