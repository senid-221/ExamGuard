using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationResumeCoordinatorTests
{
    private static readonly string TransactionId = Guid.NewGuid().ToString();
    private static readonly string DeviceId = Guid.NewGuid().ToString();
    private static readonly string SessionId = Guid.NewGuid().ToString();
    private static readonly string AttemptId = Guid.NewGuid().ToString();
    private static readonly DateTimeOffset Now = new(2026, 12, 31, 10, 0, 0, TimeSpan.Zero);

    private static RecoveryLockdownActivationIntent Intent() => new(
        1, TransactionId, DeviceId, SessionId, AttemptId,
        "ExamGuard.KeyboardFilter.v1", new string('b', 64), new string('a', 64),
        "test-key", new string('c', 64), Now.AddMinutes(-1), Now.AddMinutes(5),
        Now.AddMinutes(10), Now);

    private static List<RecoveryLockdownActivationJournalEntry> Journal(params string[] stages)
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        foreach (var stage in stages)
        {
            var evidence = stage == RecoveryLockdownActivationJournal.AppliedStateDigestBound
                ? new string('d', 64)
                : null;
            entries.Add(RecoveryLockdownActivationJournal.Append(
                entries, TransactionId, DeviceId, SessionId, AttemptId, stage, Now.AddMinutes(entries.Count), evidence));
        }
        return entries;
    }

    [Fact]
    public async Task ReportsTerminalActivationWithoutAction()
    {
        var coordinator = new RecoveryLockdownActivationResumeCoordinator(
            new FakeIntentStore(Intent()), new FakeJournalStore(Journal(
                RecoveryLockdownActivationJournal.IntentPersisted,
                RecoveryLockdownActivationJournal.BaselineRevalidated,
                RecoveryLockdownActivationJournal.AssignedAccessApplyStarted,
                RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted,
                RecoveryLockdownActivationJournal.KeyboardFilterApplyStarted,
                RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted,
                RecoveryLockdownActivationJournal.AppliedStateCaptured,
                RecoveryLockdownActivationJournal.AppliedStateDigestBound,
                RecoveryLockdownActivationJournal.ProviderConfigurationVerified,
                RecoveryLockdownActivationJournal.EffectiveBehaviorVerified,
                RecoveryLockdownActivationJournal.ActivationCompleted)));

        var result = await coordinator.ReconcileAsync(TransactionId);

        Assert.Equal("None", result.Action);
        Assert.Equal(RecoveryLockdownActivationJournalDisposition.ActivationVerified, result.Disposition);
    }

    [Fact]
    public async Task RequiresReviewAfterProviderMutation()
    {
        var coordinator = new RecoveryLockdownActivationResumeCoordinator(
            new FakeIntentStore(Intent()), new FakeJournalStore(Journal(
                RecoveryLockdownActivationJournal.IntentPersisted,
                RecoveryLockdownActivationJournal.BaselineRevalidated,
                RecoveryLockdownActivationJournal.AssignedAccessApplyStarted)));

        var result = await coordinator.ReconcileAsync(TransactionId);

        Assert.Equal("ReviewRequired", result.Action);
        Assert.Equal(RecoveryLockdownActivationJournalDisposition.RollbackRequired, result.Disposition);
        Assert.Contains("provider mutation", result.Detail, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ReportsPreMutationInterruptionWithoutProviderChanges()
    {
        var coordinator = new RecoveryLockdownActivationResumeCoordinator(
            new FakeIntentStore(Intent()), new FakeJournalStore(Journal(
                RecoveryLockdownActivationJournal.IntentPersisted,
                RecoveryLockdownActivationJournal.BaselineRevalidated)));

        var result = await coordinator.ReconcileAsync(TransactionId);

        Assert.Equal("ReviewRequired", result.Action);
        Assert.Equal(RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview, result.Disposition);
        Assert.Contains("before the first provider mutation", result.Detail, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RequiresReviewWhenIntentIsMissing()
    {
        var coordinator = new RecoveryLockdownActivationResumeCoordinator(
            new FakeIntentStore(null), new FakeJournalStore(Array.Empty<RecoveryLockdownActivationJournalEntry>()));

        var result = await coordinator.ReconcileAsync(TransactionId);

        Assert.Equal("ReviewRequired", result.Action);
        Assert.Equal(RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview, result.Disposition);
    }

    private sealed class FakeIntentStore(RecoveryLockdownActivationIntent? intent) : IRecoveryLockdownActivationIntentStore
    {
        public Task CreateAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Task.CompletedTask;

        public Task<RecoveryLockdownActivationIntent?> ReadAsync(string transactionId, CancellationToken cancellationToken) =>
            Task.FromResult(intent?.TransactionId == transactionId ? intent : null);
    }

    private sealed class FakeJournalStore(IReadOnlyList<RecoveryLockdownActivationJournalEntry> entries) : IRecoveryLockdownActivationJournalStore
    {
        public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
            string transactionId, CancellationToken cancellationToken) => Task.FromResult(entries);

        public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
            string transactionId, string deviceId, string sessionId, string attemptId,
            string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
            string? evidenceSha256 = null) =>
            throw new NotSupportedException();
    }
}