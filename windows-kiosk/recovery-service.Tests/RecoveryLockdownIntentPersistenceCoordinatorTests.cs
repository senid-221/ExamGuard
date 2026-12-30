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