using System.Security.Cryptography;
using System.Text;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryReleaseOrchestrationCoordinatorTests
{
    private readonly RecoveryReleaseOrchestrationCoordinator _coordinator = new();

    [Fact]
    public void ReleaseRequestedProducesAcceptanceWaitPlanWithoutExecutingAnything()
    {
        var manifest = Manifest();
        var plan = _coordinator.CreatePlan(manifest, Journal(manifest, "ReleaseRequested"), Array.Empty<RecoveryAdapterProgressEntry>());

        Assert.Equal("AwaitWindowsAcceptanceEvidence", plan.NextSafeStep);
        Assert.False(plan.RestoreExecutionEnabled);
        Assert.False(plan.RebootRequested);
        Assert.False(plan.TerminalCompletionAllowed);
        Assert.Empty(plan.AdapterProgress);
    }

    [Fact]
    public void RestoringPlanIdentifiesDurableProgressNeededAfterCrash()
    {
        var manifest = Manifest();
        var progress = new[]
        {
            Progress(1, manifest, "KeyboardFilter", "RestoreStarted"),
            Progress(2, manifest, "KeyboardFilter", "RestoreCompleted", Progress(1, manifest, "KeyboardFilter", "RestoreStarted").EntrySha256)
        };

        var plan = _coordinator.CreatePlan(manifest, Journal(manifest, "Restoring"), progress);

        Assert.Equal("ResumeFromDurableAdapterProgressAfterAcceptance", plan.NextSafeStep);
        Assert.Equal("RestoreCompleted", plan.AdapterProgress["KeyboardFilter"]);
        Assert.False(plan.RestoreExecutionEnabled);
        Assert.False(plan.RebootRequested);
    }

    [Fact]
    public void FailedAdapterRequiresPlatformAdminReview()
    {
        var manifest = Manifest();
        var progress = new[]
        {
            Progress(1, manifest, "AssignedAccess", "RestoreStarted"),
            Progress(2, manifest, "AssignedAccess", "RestoreFailed", Progress(1, manifest, "AssignedAccess", "RestoreStarted").EntrySha256)
        };

        var plan = _coordinator.CreatePlan(manifest, Journal(manifest, "Restoring"), progress);

        Assert.Equal("PlatformAdminReviewRequired", plan.NextSafeStep);
        Assert.Contains(plan.BlockingReasons, reason => reason.Contains("terminal failure", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("AssignedAccess", "KeyboardFilter")]
    [InlineData("KeyboardFilter", "AssignedAccess")]
    public void RestoringPlanShowsMissingAdapterExplicitly(string startedAdapter, string missingAdapter)
    {
        var manifest = Manifest();
        var progress = new[]
        {
            Progress(1, manifest, startedAdapter, "RestoreStarted")
        };

        var plan = _coordinator.CreatePlan(manifest, Journal(manifest, "Restoring"), progress);

        Assert.Equal("RestoreStarted", plan.AdapterProgress[startedAdapter]);
        Assert.Equal("NotStarted", plan.AdapterProgress[missingAdapter]);
        Assert.Contains(plan.BlockingReasons, reason => reason.Contains(missingAdapter, StringComparison.Ordinal));
        Assert.Equal("ResumeFromDurableAdapterProgressAfterAcceptance", plan.NextSafeStep);
        Assert.False(plan.RestoreExecutionEnabled);
        Assert.False(plan.RebootRequested);
        Assert.False(plan.TerminalCompletionAllowed);
    }

    [Theory]
    [InlineData("AssignedAccess", "RestoreFailed")]
    [InlineData("KeyboardFilter", "VerificationFailed")]
    public void FailedAdapterIsNamedForPlatformAdminReview(string adapter, string failedStage)
    {
        var manifest = Manifest();
        var progress = failedStage == "RestoreFailed"
            ? new[]
            {
                Progress(1, manifest, adapter, "RestoreStarted"),
                Progress(2, manifest, adapter, failedStage, Progress(1, manifest, adapter, "RestoreStarted").EntrySha256)
            }
            : new[]
            {
                Progress(1, manifest, adapter, "RestoreStarted"),
                Progress(2, manifest, adapter, "RestoreCompleted", Progress(1, manifest, adapter, "RestoreStarted").EntrySha256),
                Progress(3, manifest, adapter, failedStage, Progress(2, manifest, adapter, "RestoreCompleted", Progress(1, manifest, adapter, "RestoreStarted").EntrySha256).EntrySha256)
            };

        var plan = _coordinator.CreatePlan(manifest, Journal(manifest, "Restoring"), progress);

        Assert.Equal(failedStage, plan.AdapterProgress[adapter]);
        Assert.Equal("NotStarted", plan.AdapterProgress[adapter == "AssignedAccess" ? "KeyboardFilter" : "AssignedAccess"]);
        Assert.Contains(plan.BlockingReasons, reason => reason.Contains(adapter, StringComparison.Ordinal));
        Assert.Equal("PlatformAdminReviewRequired", plan.NextSafeStep);
        Assert.False(plan.RestoreExecutionEnabled);
        Assert.False(plan.RebootRequested);
        Assert.False(plan.TerminalCompletionAllowed);
    }

    [Fact]
    public void RecoveryRequiredNeverAutomaticallyResumes()
    {
        var manifest = Manifest();
        var plan = _coordinator.CreatePlan(manifest, Journal(manifest, "RecoveryRequired"), Array.Empty<RecoveryAdapterProgressEntry>());

        Assert.Equal("PlatformAdminReviewRequired", plan.NextSafeStep);
        Assert.False(plan.RestoreExecutionEnabled);
        Assert.False(plan.TerminalCompletionAllowed);
    }

    [Fact]
    public void RejectsProgressBeforeRestoringState()
    {
        var manifest = Manifest();
        var progress = new[] { Progress(1, manifest, "AssignedAccess", "RestoreStarted") };

        Assert.Throws<InvalidDataException>(() =>
            _coordinator.CreatePlan(manifest, Journal(manifest, "ReleaseRequested"), progress));
    }

    [Fact]
    public void RejectsUnknownAdapterAndInvalidSequence()
    {
        var manifest = Manifest();
        var unknown = Progress(1, manifest, "UnknownAdapter", "RestoreStarted");
        Assert.Throws<InvalidDataException>(() =>
            _coordinator.CreatePlan(manifest, Journal(manifest, "Restoring"), new[] { unknown }));

        var skippedSequence = Progress(2, manifest, "AssignedAccess", "RestoreStarted");
        Assert.Throws<InvalidDataException>(() =>
            _coordinator.CreatePlan(manifest, Journal(manifest, "Restoring"), new[] { skippedSequence }));
    }

    private static RecoveryTransactionManifest Manifest()
    {
        const string snapshot = "{}";
        return new RecoveryTransactionManifest(1,
            "11111111-1111-4111-8111-111111111111", "device-01",
            "22222222-2222-4222-8222-222222222222", DateTimeOffset.UtcNow.ToString("O"),
            snapshot, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))).ToLowerInvariant());
    }

    private static IReadOnlyList<RecoveryTransactionJournalEntry> Journal(
        RecoveryTransactionManifest manifest, string state) =>
        new[] { new RecoveryTransactionJournalEntry(1, manifest.TransactionId, state,
            DateTimeOffset.UtcNow.ToString("O"), new string('0', 64), new string('a', 64)) };

    private static RecoveryAdapterProgressEntry Progress(
        long sequence, RecoveryTransactionManifest manifest, string adapter, string stage,
        string? previousHash = null)
    {
        var timestamp = DateTimeOffset.UtcNow.ToString("O");
        var previous = previousHash ?? new string('0', 64);
        var input = $"{sequence}\n{manifest.TransactionId}\n{adapter}\n{stage}\n{timestamp}\n{previous}";
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input))).ToLowerInvariant();
        return new RecoveryAdapterProgressEntry(sequence, manifest.TransactionId, adapter, stage,
            timestamp, previous, hash);
    }
}
