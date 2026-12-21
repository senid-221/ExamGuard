using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryCommandDispatcherTests
{
    [Fact]
    public async Task GetStatus_IsReadOnlyAndReturnsVerifiedJournalState()
    {
        var store = new FakeStore("Locked");
        var response = await new RecoveryCommandDispatcher(store).DispatchAsync(Command("GetStatus"), CancellationToken.None);
        Assert.Equal("Executed", response.Status);
        Assert.Equal("Locked", response.CurrentState);
        Assert.Null(response.ErrorCode);
        Assert.Equal(0, store.Transitions);
    }

    [Theory]
    [InlineData("ReleaseExam")]
    [InlineData("EmergencyRelease")]
    public async Task ReleaseCommands_AreNotExecutedUntilRestoreWorkflowIsWired(string commandName)
    {
        var store = new FakeStore("RecoveryRequired");
        var response = await new RecoveryCommandDispatcher(store).DispatchAsync(Command(commandName), CancellationToken.None);
        Assert.Equal("VerifiedNotExecuted", response.Status);
        Assert.Equal("ReleaseExecutionNotEnabled", response.ErrorCode);
        Assert.Equal("RecoveryRequired", response.CurrentState);
        Assert.Equal(0, store.Transitions);
    }

    [Fact]
    public async Task RejectsWhenActiveTransactionDisappears()
    {
        var dispatcher = new RecoveryCommandDispatcher(new FakeStore(null));
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            dispatcher.DispatchAsync(Command("GetStatus"), CancellationToken.None));
    }

    private static VerifiedRecoveryCommand Command(string name)
    {
        var payload = new RecoveryCommandPayload(
            1, "33333333-3333-4333-8333-333333333333", "device-01",
            "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222",
            name, DateTimeOffset.UtcNow.ToString("O"), DateTimeOffset.UtcNow.AddMinutes(1).ToString("O"),
            new string('n', 32), name == "EmergencyRelease" ? "Approved emergency recovery" : null);
        return new VerifiedRecoveryCommand("test-key", payload, DateTimeOffset.UtcNow);
    }

    private sealed class FakeStore(string? state) : IProtectedRecoveryTransactionStore
    {
        public int Transitions { get; private set; }
        public Task CreateAsync(RecoveryTransactionManifest manifest, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<RecoveryTransactionManifest?> ReadActiveAsync(CancellationToken cancellationToken) =>
            Task.FromResult(state is null ? null : new RecoveryTransactionManifest(
                1, "11111111-1111-4111-8111-111111111111", "device-01",
                "22222222-2222-4222-8222-222222222222", DateTimeOffset.UtcNow.ToString("O"),
                "{}", new string('a', 64)));
        public Task<IReadOnlyList<RecoveryTransactionJournalEntry>> ReadJournalAsync(string transactionId, CancellationToken cancellationToken)
        {
            IReadOnlyList<RecoveryTransactionJournalEntry> entries = state is null
                ? Array.Empty<RecoveryTransactionJournalEntry>()
                : new[] { new RecoveryTransactionJournalEntry(
                    1, transactionId, state, DateTimeOffset.UtcNow.ToString("O"),
                    new string('0', 64), new string('b', 64)) };
            return Task.FromResult(entries);
        }
        public Task<RecoveryTransactionJournalEntry> TransitionAsync(string transactionId, string nextState, CancellationToken cancellationToken)
        {
            Transitions++;
            throw new InvalidOperationException("Dispatcher must not mutate journal state.");
        }

        public Task<RecoveryTransactionJournalEntry> CompleteVerifiedRestorationAsync(
            string transactionId, long expectedJournalSequence, string expectedJournalEntrySha256,
            CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Dispatcher must not complete recovery transactions.");

        public Task<RecoveryAdapterProgressEntry> RecordAdapterProgressAsync(
            string transactionId, string adapterId, string stage, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Dispatcher must not record adapter progress.");

        public Task<IReadOnlyList<RecoveryAdapterProgressEntry>> ReadAdapterProgressAsync(
            string transactionId, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<RecoveryAdapterProgressEntry>>(Array.Empty<RecoveryAdapterProgressEntry>());
    }
}
