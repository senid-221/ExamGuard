using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationJournalInspectionServiceTests
{
    [Fact]
    public async Task InspectAsync_ReturnsJournal_WhenIdentityMatchesActiveTransaction()
    {
        var now = DateTimeOffset.UtcNow;
        var first = RecoveryLockdownActivationJournal.Append(
            Array.Empty<RecoveryLockdownActivationJournalEntry>(),
            "11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",
            "33333333-3333-4333-8333-333333333333",
            "44444444-4444-4444-8444-444444444444",
            RecoveryLockdownActivationJournal.IntentPersisted,
            now);
        var store = new FakeStore([first]);
        var service = new RecoveryLockdownActivationJournalInspectionService(store);

        var result = await service.InspectAsync(
            first.TransactionId, first.DeviceId, first.SessionId, first.AttemptId);

        Assert.Single(result);
        Assert.Equal(first.EntrySha256, result[0].EntrySha256);
    }

    [Fact]
    public async Task InspectAsync_RejectsJournalBoundToDifferentActiveIdentity()
    {
        var now = DateTimeOffset.UtcNow;
        var first = RecoveryLockdownActivationJournal.Append(
            Array.Empty<RecoveryLockdownActivationJournalEntry>(),
            "11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",
            "33333333-3333-4333-8333-333333333333",
            "44444444-4444-4444-8444-444444444444",
            RecoveryLockdownActivationJournal.IntentPersisted,
            now);
        var service = new RecoveryLockdownActivationJournalInspectionService(new FakeStore([first]));

        await Assert.ThrowsAsync<InvalidDataException>(() => service.InspectAsync(
            first.TransactionId,
            "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            first.SessionId,
            first.AttemptId));
    }

    private sealed class FakeStore(
        IReadOnlyList<RecoveryLockdownActivationJournalEntry> entries)
        : IRecoveryLockdownActivationJournalStore
    {
        public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
            string transactionId, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return Task.FromResult(entries);
        }

        public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
            string transactionId, string deviceId, string sessionId, string attemptId,
            string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
            string? evidenceSha256 = null) =>
            throw new NotSupportedException("Inspection tests must not append or mutate the journal.");
    }
}
