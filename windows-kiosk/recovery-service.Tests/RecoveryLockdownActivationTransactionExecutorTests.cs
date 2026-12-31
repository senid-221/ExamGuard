using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationTransactionExecutorTests
{
    [Fact]
    public async Task RejectsInvalidTransactionIdBeforeReadingIntentOrJournal()
    {
        var intentStore = new FakeIntentStore();
        var journalStore = new FakeJournalStore();
        var executor = CreateExecutor(intentStore, journalStore);

        await Assert.ThrowsAsync<InvalidDataException>(() => executor.ExecuteAsync(Request("not-a-guid")));

        Assert.Equal(0, intentStore.ReadCalls);
        Assert.Equal(0, journalStore.ReadCalls);
    }

    [Fact]
    public async Task RejectsRequestWhoseDeviceOrSessionDiffersFromImmutableIntent()
    {
        var intent = Intent();
        var intentStore = new FakeIntentStore { Value = intent };
        var journalStore = new FakeJournalStore();
        var executor = CreateExecutor(intentStore, journalStore);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            executor.ExecuteAsync(Request(intent.TransactionId, deviceId: Guid.NewGuid().ToString())));

        Assert.Equal(1, intentStore.ReadCalls);
        Assert.Equal(0, journalStore.ReadCalls);
    }

    [Fact]
    public async Task RejectsRequestWhoseSessionDiffersFromImmutableIntent()
    {
        var intent = Intent();
        var intentStore = new FakeIntentStore { Value = intent };
        var journalStore = new FakeJournalStore();
        var assessor = new ThrowingAssessor();
        var adapter = new CountingAdapter();
        var executor = new RecoveryLockdownActivationTransactionExecutor(
            assessor, intentStore, journalStore, adapter);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            executor.ExecuteAsync(Request(intent.TransactionId,
                deviceId: intent.DeviceId, sessionId: Guid.NewGuid().ToString())));

        Assert.Equal(1, intentStore.ReadCalls);
        Assert.Equal(0, journalStore.ReadCalls);
        Assert.Equal(0, assessor.Calls);
        Assert.Equal(0, adapter.MutationCalls);
    }

    [Fact]
    public async Task RefusesFreshJournalBoundToDifferentAttemptBeforeAssessmentOrMutation()
    {
        var intent = Intent();
        var intentStore = new FakeIntentStore { Value = intent };
        var journalStore = new FakeJournalStore();
        var wrongAttempt = Guid.NewGuid().ToString();
        journalStore.Entries = new[]
        {
            RecoveryLockdownActivationJournal.Append(
                Array.Empty<RecoveryLockdownActivationJournalEntry>(), intent.TransactionId,
                intent.DeviceId, intent.SessionId, wrongAttempt,
                RecoveryLockdownActivationJournal.IntentPersisted, intent.RecordedAtUtc)
        };
        var assessor = new ThrowingAssessor();
        var adapter = new CountingAdapter();
        var executor = new RecoveryLockdownActivationTransactionExecutor(
            assessor, intentStore, journalStore, adapter);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            executor.ExecuteAsync(Request(intent.TransactionId,
                deviceId: intent.DeviceId, sessionId: intent.SessionId)));

        Assert.Equal(0, assessor.Calls);
        Assert.Equal(0, adapter.MutationCalls);
        Assert.Equal(1, journalStore.ReadCalls);
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task RefusesFreshJournalBoundToDifferentDeviceOrSession(bool mismatchDevice, bool mismatchSession)
    {
        var intent = Intent();
        var intentStore = new FakeIntentStore { Value = intent };
        var journalStore = new FakeJournalStore();
        journalStore.Entries = new[]
        {
            RecoveryLockdownActivationJournal.Append(
                Array.Empty<RecoveryLockdownActivationJournalEntry>(), intent.TransactionId,
                mismatchDevice ? Guid.NewGuid().ToString() : intent.DeviceId,
                mismatchSession ? Guid.NewGuid().ToString() : intent.SessionId,
                intent.AttemptId, RecoveryLockdownActivationJournal.IntentPersisted,
                intent.RecordedAtUtc)
        };
        var assessor = new ThrowingAssessor();
        var adapter = new CountingAdapter();
        var executor = new RecoveryLockdownActivationTransactionExecutor(
            assessor, intentStore, journalStore, adapter);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            executor.ExecuteAsync(Request(intent.TransactionId,
                deviceId: intent.DeviceId, sessionId: intent.SessionId)));

        Assert.Equal(0, assessor.Calls);
        Assert.Equal(0, adapter.MutationCalls);
    }

    [Fact]
    public async Task RejectsTamperedJournalHashBeforeAssessmentOrProviderMutation()
    {
        var intent = Intent();
        var intentStore = new FakeIntentStore { Value = intent };
        var journalStore = new FakeJournalStore();
        var valid = RecoveryLockdownActivationJournal.Append(
            Array.Empty<RecoveryLockdownActivationJournalEntry>(), intent.TransactionId,
            intent.DeviceId, intent.SessionId, intent.AttemptId,
            RecoveryLockdownActivationJournal.IntentPersisted, intent.RecordedAtUtc);
        journalStore.Entries = new[]
        {
            valid with { EntrySha256 = new string('0', 64) }
        };
        var assessor = new ThrowingAssessor();
        var adapter = new CountingAdapter();
        var executor = new RecoveryLockdownActivationTransactionExecutor(
            assessor, intentStore, journalStore, adapter);

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            executor.ExecuteAsync(Request(intent.TransactionId,
                deviceId: intent.DeviceId, sessionId: intent.SessionId)));

        Assert.Equal(0, assessor.Calls);
        Assert.Equal(0, adapter.MutationCalls);
    }

    [Fact]
    public async Task RefusesInterruptedTransactionBeforeAssessmentOrAnyProviderMutation()
    {
        var intent = Intent();
        var intentStore = new FakeIntentStore { Value = intent };
        var journalStore = new FakeJournalStore();
        var first = RecoveryLockdownActivationJournal.Append(
            Array.Empty<RecoveryLockdownActivationJournalEntry>(), intent.TransactionId,
            intent.DeviceId, intent.SessionId, intent.AttemptId,
            RecoveryLockdownActivationJournal.IntentPersisted, intent.RecordedAtUtc);
        var second = RecoveryLockdownActivationJournal.Append(
            new[] { first }, intent.TransactionId, intent.DeviceId, intent.SessionId,
            intent.AttemptId, RecoveryLockdownActivationJournal.BaselineRevalidated,
            intent.RecordedAtUtc.AddSeconds(1));
        journalStore.Entries = new[] { first, second };
        var assessor = new ThrowingAssessor();
        var adapter = new CountingAdapter();
        var executor = new RecoveryLockdownActivationTransactionExecutor(
            assessor, intentStore, journalStore, adapter);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            executor.ExecuteAsync(Request(intent.TransactionId, deviceId: intent.DeviceId, sessionId: intent.SessionId)));

        Assert.Equal(0, assessor.Calls);
        Assert.Equal(0, adapter.MutationCalls);
        Assert.Equal(1, journalStore.ReadCalls);
    }

    private static RecoveryLockdownActivationTransactionExecutor CreateExecutor(
        FakeIntentStore intentStore, FakeJournalStore journalStore) =>
        new(new ThrowingAssessor(), intentStore, journalStore, new CountingAdapter());

    private static RecoveryLockdownActivationExecutionRequest Request(
        string transactionId, string? deviceId = null, string? sessionId = null) =>
        new(Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            deviceId ?? Guid.NewGuid().ToString(), sessionId ?? Guid.NewGuid().ToString(), transactionId);

    private static RecoveryLockdownActivationIntent Intent()
    {
        var now = new DateTimeOffset(2026, 12, 31, 10, 0, 0, TimeSpan.Zero);
        return new RecoveryLockdownActivationIntent(1, Guid.NewGuid().ToString(),
            Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), Guid.NewGuid().ToString(),
            "policy", new string('b', 64), new string('a', 64), "auth-key",
            new string('c', 64), now.AddMinutes(-1), now.AddMinutes(5),
            now.AddMinutes(10), now);
    }

    private sealed class FakeIntentStore : IRecoveryLockdownActivationIntentStore
    {
        public RecoveryLockdownActivationIntent? Value { get; init; }
        public int ReadCalls { get; private set; }
        public Task CreateAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public Task<RecoveryLockdownActivationIntent?> ReadAsync(string transactionId, CancellationToken cancellationToken)
        {
            ReadCalls++;
            return Task.FromResult(Value?.TransactionId == transactionId ? Value : null);
        }
    }

    private sealed class FakeJournalStore : IRecoveryLockdownActivationJournalStore
    {
        public IReadOnlyList<RecoveryLockdownActivationJournalEntry> Entries { get; set; } =
            Array.Empty<RecoveryLockdownActivationJournalEntry>();
        public int ReadCalls { get; private set; }
        public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
            string transactionId, CancellationToken cancellationToken)
        {
            ReadCalls++;
            return Task.FromResult(Entries);
        }
        public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
            string transactionId, string deviceId, string sessionId, string attemptId,
            string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
    }

    private sealed class ThrowingAssessor : IRecoveryLockdownActivationAssessor
    {
        public int Calls { get; private set; }
        public Task<RecoveryLockdownActivationAssessment> AssessAsync(
            ReadOnlyMemory<byte> manifestBytes, string locallyPinnedPolicyId,
            string locallyPinnedPolicySha256, string signedAuthorizationEnvelope,
            string expectedDeviceId, string expectedSessionId, DateTimeOffset nowUtc,
            bool? windows10SecurityUpdatesConfirmed = null, CancellationToken cancellationToken = default)
        {
            Calls++;
            throw new InvalidOperationException("Assessment must not be reached by a rejected transaction.");
        }
    }

    private sealed class CountingAdapter : IRecoveryLockdownActivationPolicyAdapter
    {
        public int MutationCalls { get; private set; }
        public Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistBeforeStateAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Mutated();
        public Task<RecoveryLockdownActivationMutationResult> ApplyAssignedAccessAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Mutated();
        public Task<RecoveryLockdownActivationMutationResult> ApplyKeyboardFilterAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Mutated();
        public Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistAppliedStateAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Mutated();
        public Task<bool> VerifyProviderConfigurationAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Task.FromResult(false);
        public Task<bool> VerifyEffectiveBehaviorAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Task.FromResult(false);
        public Task<bool> RollbackOwnedChangesAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) =>
            Task.FromResult(false);
        private Task<RecoveryLockdownActivationMutationResult> Mutated()
        {
            MutationCalls++;
            throw new InvalidOperationException("Provider adapter must not be called for a rejected transaction.");
        }
    }
}
