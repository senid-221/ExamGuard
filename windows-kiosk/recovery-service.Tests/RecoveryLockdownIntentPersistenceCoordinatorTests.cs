using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownIntentPersistenceCoordinatorTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 29, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task PersistsIntentOnlyAfterFreshPlanOnlyAssessmentPasses()
    {
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(store);
        var result = await coordinator.PersistAsync(Assessment(), "signed-envelope", Now);

        Assert.True(result.IntentPersisted);
        Assert.Equal("PlanOnly", result.Plan.Status);
        Assert.False(result.Plan.ExecutionEnabled);
        Assert.NotNull(store.Created);
    }

    [Fact]
    public async Task DoesNotPersistWhenLeaseHasExpiredSinceAssessment()
    {
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(store);
        var result = await coordinator.PersistAsync(Assessment(), "signed-envelope", Now.AddMinutes(11));

        Assert.False(result.IntentPersisted);
        Assert.Equal("Blocked", result.Plan.Status);
        Assert.Null(store.Created);
        Assert.NotEmpty(result.Plan.BlockingReasons);
    }

    [Fact]
    public async Task DoesNotPersistWhenAssessmentHasNoEnforcementComponent()
    {
        var store = new FakeIntentStore();
        var coordinator = new RecoveryLockdownIntentPersistenceCoordinator(store);
        var assessment = Assessment();
        var evidence = assessment.Evidence with
        {
            Policy = assessment.Evidence.Policy with
            {
                AssignedAccessEnabled = false,
                AssignedAccessMode = "None",
                KeyboardFilterEnabled = false
            }
        };
        var result = await coordinator.PersistAsync(
            assessment with { Evidence = evidence }, "signed-envelope", Now);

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
            true, "SingleApp", false, Array.Empty<string>(), Array.Empty<string>(), policyHash);
        var evidence = new VerifiedLockdownActivationEvidence(policy, authorization, lease, baseline);
        var facts = new RecoveryReadinessFacts(true, 26100, "Enterprise", true,
            true, true, true, null, true, false, true, false);
        var capabilities = new WindowsKioskCapabilityReport(
            facts, "Windows", "24H2", "26100", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
            Array.Empty<string>());
        var decision = RecoveryLockdownActivationPreflight.Evaluate(evidence, facts, Now);
        return new RecoveryLockdownActivationAssessment(evidence, capabilities, decision);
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
