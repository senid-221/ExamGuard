using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownIntentPersistenceCoordinatorTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 29, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task PersistsIntentOnlyAfterTrustedFreshAssessmentPasses()
    {
        var assessment = Assessment();
        var clock = new TestTimeProvider(Now);
        var assessor = new FakeAssessor(assessment);
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(assessor, store, clock);

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.Equal(1, assessor.Calls);
        Assert.Equal(Now, assessor.ObservedTimeUtc);
        Assert.True(result.IntentPersisted);
        Assert.Equal("PlanOnly", result.Plan.Status);
        Assert.False(result.Plan.ExecutionEnabled);
        Assert.NotNull(store.Created);
        Assert.Equal(Now, store.Created!.RecordedAtUtc);
    }

    [Fact]
    public async Task PersistsIntentAndFirstJournalEventTogether()
    {
        var assessment = Assessment();
        var store = new FakeIntentStore();
        var journal = new FakeJournalStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(
            new FakeAssessor(assessment), store, journal, new TestTimeProvider(Now));

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.True(result.IntentPersisted);
        var entries = await journal.ReadAsync(assessment.Evidence.Authorization.TransactionId, CancellationToken.None);
        var entry = Assert.Single(entries);
        Assert.Equal(RecoveryLockdownActivationJournal.IntentPersisted, entry.Stage);
        Assert.Equal(store.Created!.TransactionId, entry.TransactionId);
        Assert.Equal(store.Created.DeviceId, entry.DeviceId);
        Assert.Equal(store.Created.SessionId, entry.SessionId);
        Assert.Equal(store.Created.AttemptId, entry.AttemptId);
    }

    [Fact]
    public async Task RetryRepairsMissingFirstJournalEventWithoutReplacingImmutableIntent()
    {
        var assessment = Assessment();
        var store = new FakeIntentStore();
        var journal = new FakeJournalStore { FailNextAppend = true };
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(
            new FakeAssessor(assessment), store, journal, new TestTimeProvider(Now));

        await Assert.ThrowsAsync<IOException>(() => coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId));
        Assert.NotNull(store.Created);
        var original = store.Created!;

        var retry = new RecoveryLockdownIntentPersistenceCoordinator(
            new FakeAssessor(assessment), store, journal, new TestTimeProvider(Now.AddSeconds(1)));
        var result = await retry.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.True(result.IntentPersisted);
        Assert.Same(original, store.Created);
        var entry = Assert.Single(await journal.ReadAsync(original.TransactionId, CancellationToken.None));
        Assert.Equal(RecoveryLockdownActivationJournal.IntentPersisted, entry.Stage);
        Assert.Equal(original.RecordedAtUtc, DateTimeOffset.Parse(entry.RecordedAtUtc));
    }

    [Fact]
    public async Task DoesNotPersistWhenLeaseHasExpiredAtAssessmentTime()
    {
        var assessment = Assessment();
        var clock = new TestTimeProvider(Now.AddMinutes(11));
        var assessor = new FakeAssessor(assessment);
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(assessor, store, clock);

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.Equal(1, assessor.Calls);
        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
        Assert.NotEmpty(result.Plan.BlockingReasons);
    }

    [Fact]
    public async Task DoesNotPersistWhenAuthorizationExpiresDuringCapabilityAssessment()
    {
        var assessment = Assessment();
        var clock = new TestTimeProvider(Now);
        var assessor = new FakeAssessor(assessment, () => clock.Advance(TimeSpan.FromMinutes(6)));
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(assessor, store, clock);

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
        Assert.NotEmpty(result.Plan.BlockingReasons);
    }

    [Fact]
    public async Task DoesNotPersistWhenPolicyHasNoEnforcementComponent()
    {
        var original = Assessment();
        var evidence = original.Evidence with
        {
            Policy = original.Evidence.Policy with
            {
                AssignedAccessEnabled = false,
                AssignedAccessMode = "None",
                KeyboardFilterEnabled = false
            }
        };
        var assessor = new FakeAssessor(original with { Evidence = evidence });
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(assessor, store, new TestTimeProvider(Now));

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            evidence.Baseline.DeviceId, evidence.Baseline.SessionId);

        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
    }

    [Theory]
    [InlineData("Professional")]
    [InlineData("Core")]
    public async Task DoesNotPersistFullLockdownIntentForProOrHomeEvenWhenManifestListsEdition(string edition)
    {
        var original = Assessment();
        var evidence = original.Evidence with
        {
            Policy = original.Evidence.Policy with { SupportedEditions = new[] { edition } }
        };
        var facts = original.Capabilities.Facts with { EditionId = edition };
        var assessment = original with
        {
            Evidence = evidence,
            Capabilities = original.Capabilities with { Facts = facts }
        };
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(
            new FakeAssessor(assessment), store, new TestTimeProvider(Now));

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            evidence.Baseline.DeviceId, evidence.Baseline.SessionId);

        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
        Assert.Contains(result.Plan.BlockingReasons, reason =>
            reason.Contains("not supported on this Windows edition", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task DoesNotPersistIntentWhenEitherFullLockdownEnforcementLayerIsMissing(
        bool assignedAccessEnabled, bool keyboardFilterEnabled)
    {
        var original = Assessment();
        var evidence = original.Evidence with
        {
            Policy = original.Evidence.Policy with
            {
                AssignedAccessEnabled = assignedAccessEnabled,
                AssignedAccessMode = assignedAccessEnabled ? "SingleApp" : "None",
                KeyboardFilterEnabled = keyboardFilterEnabled,
                SupportedEditions = keyboardFilterEnabled ? new[] { "Enterprise" } : Array.Empty<string>()
            }
        };
        var assessor = new FakeAssessor(original with { Evidence = evidence });
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(
            assessor, store, new TestTimeProvider(Now));

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            evidence.Baseline.DeviceId, evidence.Baseline.SessionId);

        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
        Assert.NotEmpty(result.Plan.BlockingReasons);
    }

    [Fact]
    public async Task DoesNotPersistIntentWhenManagedEdgeRecoveryEvidenceIsMissing()
    {
        var original = Assessment();
        var facts = original.Capabilities.Facts with { EdgeProcessRecoveryVerified = false };
        var assessment = original with
        {
            Capabilities = original.Capabilities with { Facts = facts }
        };
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(
            new FakeAssessor(assessment), store, new TestTimeProvider(Now));

        var result = await coordinator.PersistAsync(
            Array.Empty<byte>(), "policy", new string('b', 64), "signed-envelope",
            assessment.Evidence.Baseline.DeviceId, assessment.Evidence.Baseline.SessionId);

        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
    }

    private static RecoveryLockdownActivationAssessment Assessment()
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

    private sealed class TestTimeProvider(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan amount) => _now = _now.Add(amount);
    }

    private sealed class FakeAssessor(
        RecoveryLockdownActivationAssessment assessment,
        Action? afterAssessment = null) : IRecoveryLockdownActivationAssessor
    {
        public int Calls { get; private set; }
        public DateTimeOffset ObservedTimeUtc { get; private set; }

        public Task<RecoveryLockdownActivationAssessment> AssessAsync(
            ReadOnlyMemory<byte> manifestBytes,
            string locallyPinnedPolicyId,
            string locallyPinnedPolicySha256,
            string signedAuthorizationEnvelope,
            string expectedDeviceId,
            string expectedSessionId,
            DateTimeOffset nowUtc,
            bool? windows10SecurityUpdatesConfirmed = null,
            CancellationToken cancellationToken = default)
        {
            cancellationToken.ThrowIfCancellationRequested();
            Calls++;
            ObservedTimeUtc = nowUtc;
            afterAssessment?.Invoke();
            return Task.FromResult(assessment);
        }
    }

    private sealed class FakeJournalStore : IRecoveryLockdownActivationJournalStore
    {
        private readonly Dictionary<string, List<RecoveryLockdownActivationJournalEntry>> _entries = new();
        public bool FailNextAppend { get; set; }

        public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
            string transactionId, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return Task.FromResult<IReadOnlyList<RecoveryLockdownActivationJournalEntry>>(
                _entries.TryGetValue(transactionId, out var entries)
                    ? entries.ToArray()
                    : Array.Empty<RecoveryLockdownActivationJournalEntry>());
        }

        public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
            string transactionId, string deviceId, string sessionId, string attemptId,
            string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
            string? evidenceSha256 = null)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (FailNextAppend)
            {
                FailNextAppend = false;
                throw new IOException("Simulated journal write failure.");
            }

            if (!_entries.TryGetValue(transactionId, out var entries))
                _entries[transactionId] = entries = new List<RecoveryLockdownActivationJournalEntry>();
            var next = RecoveryLockdownActivationJournal.Append(
                entries, transactionId, deviceId, sessionId, attemptId, stage, recordedAtUtc);
            entries.Add(next);
            return Task.FromResult(next);
        }
    }

    private sealed class FakeIntentStore : IRecoveryLockdownActivationIntentStore
    {
        public RecoveryLockdownActivationIntent? Created { get; private set; }

        public Task CreateAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (Created is not null) throw new InvalidOperationException("Duplicate intent.");
            Created = intent;
            return Task.CompletedTask;
        }

        public Task<RecoveryLockdownActivationIntent?> ReadAsync(string transactionId, CancellationToken cancellationToken) =>
            Task.FromResult(Created?.TransactionId == transactionId ? Created : null);
    }
}