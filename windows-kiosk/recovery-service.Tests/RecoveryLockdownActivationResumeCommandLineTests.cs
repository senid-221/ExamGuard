using System.IO;
using Microsoft.Extensions.DependencyInjection;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationResumeCommandLineTests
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

    private static readonly string[] TerminalStages =
    [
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
        RecoveryLockdownActivationJournal.ActivationCompleted,
    ];

    [Fact]
    public async Task ReportsTerminalTransactionAsClean()
    {
        var services = new Microsoft.Extensions.DependencyInjection.ServiceCollection();
        services.AddSingleton<IRecoveryLockdownActivationIntentStore>(new FakeIntentStore(Intent()));
        services.AddSingleton<IRecoveryLockdownActivationJournalStore>(new FakeJournalStore(Journal(TerminalStages)));
        services.AddSingleton<RecoveryLockdownActivationResumeCoordinator>();
        using var provider = services.BuildServiceProvider();
        var output = new StringWriter();

        var exit = await RecoveryLockdownActivationResumeCommandLine.RunAsync(
            new[] { "resume", "--transaction", TransactionId }, provider, output);
        Assert.Equal(0, exit);
        Assert.Contains("ActivationVerified", output.ToString());
    }

    [Fact]
    public async Task ReportsPreMutationInterruptionAsReviewRequired()
    {
        var services = new Microsoft.Extensions.DependencyInjection.ServiceCollection();
        services.AddSingleton<IRecoveryLockdownActivationIntentStore>(new FakeIntentStore(Intent()));
        services.AddSingleton<IRecoveryLockdownActivationJournalStore>(new FakeJournalStore(Journal(
            RecoveryLockdownActivationJournal.IntentPersisted,
            RecoveryLockdownActivationJournal.BaselineRevalidated)));
        services.AddSingleton<RecoveryLockdownActivationResumeCoordinator>();
        using var provider = services.BuildServiceProvider();
        var output = new StringWriter();

        var exit = await RecoveryLockdownActivationResumeCommandLine.RunAsync(
            new[] { "resume", "--transaction", TransactionId }, provider, output);

        Assert.Equal(1, exit);
        Assert.Contains("before the first provider mutation", output.ToString());
    }

    [Fact]
    public async Task ReportsMissingIntentAsReviewRequired()
    {
        var services = new Microsoft.Extensions.DependencyInjection.ServiceCollection();
        services.AddSingleton<IRecoveryLockdownActivationIntentStore>(new FakeIntentStore(null));
        services.AddSingleton<IRecoveryLockdownActivationJournalStore>(new FakeJournalStore(Array.Empty<RecoveryLockdownActivationJournalEntry>()));
        services.AddSingleton<RecoveryLockdownActivationResumeCoordinator>();
        using var provider = services.BuildServiceProvider();
        var output = new StringWriter();

        var exit = await RecoveryLockdownActivationResumeCommandLine.RunAsync(
            new[] { "resume", "--transaction", TransactionId }, provider, output);

        Assert.Equal(1, exit);
        Assert.Contains("does not exist", output.ToString());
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