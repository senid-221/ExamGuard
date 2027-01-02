using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationExecutionCoordinatorTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 31, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ReportsIntentPersistedAndMakesNoAdapterMutationWhenExecutorRejectsBeforeMutation()
    {
        var assessment = ReadyAssessment();
        var assessor = new FakeAssessor(assessment);
        var intentStore = new FakeIntentStore();
        var journalStore = new FakeJournalStore();
        var adapter = new CountingAdapter();
        var clock = new TestTimeProvider(Now);
        var persistence = new RecoveryLockdownIntentPersistenceCoordinator(
            assessor, intentStore, journalStore, clock);
        var executor = new RecoveryLockdownActivationTransactionExecutor(
            assessor, intentStore, journalStore, adapter, clock);
        var coordinator = new RecoveryLockdownActivationExecutionCoordinator(
            assessor, persistence, executor, clock);

        var persisted = await persistence.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.True(persisted.IntentPersisted);
        Assert.NotNull(persisted.Intent);
        Assert.Equal(0, adapter.MutationCalls);

        // Simulate a foreign/extra journal event before the executor resumes. The
        // executor must refuse to start and must not touch the adapter.
        var intent = persisted.Intent!;
        await journalStore.AppendAsync(
            intent.TransactionId, intent.DeviceId, intent.SessionId, intent.AttemptId,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddMinutes(1), default);

        var second = await coordinator.ExecuteAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.True(second.IntentPersisted);
        Assert.Equal(RecoveryLockdownActivationJournalDisposition.Blocked, second.Disposition);
        Assert.Equal(0, adapter.MutationCalls);
        Assert.False(string.IsNullOrEmpty(second.Error));
    }

    private static RecoveryLockdownActivationAssessment ReadyAssessment()
    {
        var transaction = Guid.NewGuid().ToString();
        var device = Guid.NewGuid().ToString();
        var session = Guid.NewGuid().ToString();
        var attempt = Guid.NewGuid().ToString();
        var baselineHash = new string('a', 64);
        var policyHash = new string('b', 64);
        using var document = JsonDocument.Parse("{}");
        var baseline = new VerifiedRecoveryBaseline(transaction, device, session, Now.AddMinutes(-2),
            document.RootElement.Clone(), document.RootElement.Clone(), baselineHash, attempt);
        var lease = new RecoverySessionLeaseAcceptanceRecord(1, transaction, device, session, attempt,
            "lease-key", "lease-id", baselineHash, new string('c', 64),
            Now.AddMinutes(-2), Now.AddMinutes(10), Now.AddMinutes(-1));
        var authorization = new VerifiedRecoveryLockdownAuthorization("auth-key", transaction, device,
            session, attempt, baselineHash, "policy", policyHash, Now.AddMinutes(-1), Now.AddMinutes(5));
        var policy = new VerifiedLockdownPolicyManifest("policy", "Test policy", 19045, 26100,
            true, "SingleApp", true, new[] { "Enterprise" }, Array.Empty<string>(), policyHash);
        var evidence = new VerifiedLockdownActivationEvidence(policy, authorization, lease, baseline);
        var facts = new RecoveryReadinessFacts(true, 26100, "Enterprise", true,
            true, true, true, null, true, true, true, false);
        var capabilities = new WindowsKioskCapabilityReport(
            facts, "Windows", "24H2", "26100", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
            Array.Empty<string>());
        var decision = RecoveryLockdownActivationPreflight.Evaluate(evidence, facts, Now);
        return new RecoveryLockdownActivationAssessment(evidence, capabilities, decision);
    }

    private sealed class FakeAssessor(RecoveryLockdownActivationAssessment assessment) : IRecoveryLockdownActivationAssessor
    {
        public Task<RecoveryLockdownActivationAssessment> AssessAsync(
            ReadOnlyMemory<byte> manifestBytes,
            string locallyPinnedPolicyId,
            string locallyPinnedPolicySha256,
            string signedAuthorizationEnvelope,
            string expectedDeviceId,
            string expectedSessionId,
            DateTimeOffset nowUtc,
            bool? windows10SecurityUpdatesConfirmed = null,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(assessment);
    }

    private sealed class FakeIntentStore : IRecoveryLockdownActivationIntentStore
    {
        public RecoveryLockdownActivationIntent? Created { get; private set; }

        public Task CreateAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken)
        {
            Created = intent;
            return Task.CompletedTask;
        }

        public Task<RecoveryLockdownActivationIntent?> ReadAsync(string transactionId, CancellationToken cancellationToken) =>
            Task.FromResult(Created?.TransactionId == transactionId ? Created : null);
    }

    private sealed class FakeJournalStore : IRecoveryLockdownActivationJournalStore
    {
        private readonly Dictionary<string, List<RecoveryLockdownActivationJournalEntry>> _entries = new();

        public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
            string transactionId, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<RecoveryLockdownActivationJournalEntry>>(
                _entries.TryGetValue(transactionId, out var entries)
                    ? entries.ToArray()
                    : Array.Empty<RecoveryLockdownActivationJournalEntry>());

        public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
            string transactionId, string deviceId, string sessionId, string attemptId,
            string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
            string? evidenceSha256 = null)
        {
            if (!_entries.TryGetValue(transactionId, out var entries))
                _entries[transactionId] = entries = new List<RecoveryLockdownActivationJournalEntry>();
            var next = RecoveryLockdownActivationJournal.Append(
                entries, transactionId, deviceId, sessionId, attemptId, stage, recordedAtUtc, evidenceSha256);
            entries.Add(next);
            return Task.FromResult(next);
        }
    }

    private sealed class CountingAdapter : IRecoveryLockdownActivationPolicyAdapter
    {
        public int MutationCalls { get; private set; }

        public Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistBeforeStateAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent,
            CancellationToken cancellationToken)
        {
            MutationCalls++;
            throw new InvalidOperationException("Adapter must not run for a rejected transaction.");
        }

        public Task<RecoveryLockdownActivationMutationResult> ApplyAssignedAccessAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent,
            CancellationToken cancellationToken)
        {
            MutationCalls++;
            throw new InvalidOperationException("Adapter must not run for a rejected transaction.");
        }

        public Task<RecoveryLockdownActivationMutationResult> ApplyKeyboardFilterAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent,
            CancellationToken cancellationToken)
        {
            MutationCalls++;
            throw new InvalidOperationException("Adapter must not run for a rejected transaction.");
        }

        public Task<RecoveryLockdownActivationMutationResult> CaptureAndPersistAppliedStateAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent,
            CancellationToken cancellationToken)
        {
            MutationCalls++;
            throw new InvalidOperationException("Adapter must not run for a rejected transaction.");
        }

        public Task<bool> VerifyProviderConfigurationAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent,
            CancellationToken cancellationToken) => Task.FromResult(false);

        public Task<bool> VerifyPreparedProfileAsync(
            VerifiedLockdownActivationEvidence evidence,
            RecoveryLockdownActivationIntent intent,
            RecoveryLockdownPreparedProfileBinding binding,
            CancellationToken cancellationToken) => Task.FromResult(true);

        public Task<bool> VerifyEffectiveBehaviorAsync(
            VerifiedLockdownActivationEvidence evidence, RecoveryLockdownActivationIntent intent,
            CancellationToken cancellationToken) => Task.FromResult(false);

        public Task<bool> RollbackOwnedChangesAsync(
            RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken) => Task.FromResult(false);
    }

    private sealed class TestTimeProvider(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}