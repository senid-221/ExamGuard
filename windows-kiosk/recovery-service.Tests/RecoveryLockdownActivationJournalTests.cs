using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationJournalTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 30, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void AcceptsValidActivationAndRollbackSequence()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Add(RecoveryLockdownActivationJournal.IntentPersisted);
        Add(RecoveryLockdownActivationJournal.BaselineRevalidated);
        Add(RecoveryLockdownActivationJournal.AssignedAccessApplyStarted);
        Add(RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted);
        Add(RecoveryLockdownActivationJournal.KeyboardFilterApplyStarted);
        Add(RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted);
        Add(RecoveryLockdownActivationJournal.AppliedStateCaptured);
        Add(RecoveryLockdownActivationJournal.ProviderConfigurationVerified);
        Add(RecoveryLockdownActivationJournal.EffectiveBehaviorVerified);
        Add(RecoveryLockdownActivationJournal.ActivationCompleted);

        RecoveryLockdownActivationJournal.Validate(entries);
        Assert.Equal(10, entries.Count);

        void Add(string stage) => entries.Add(RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, stage, Now.AddSeconds(entries.Count)));
    }

    [Fact]
    public void AllowsRollbackAfterCompletedActivationForExpiryOrCancellation()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Add(RecoveryLockdownActivationJournal.IntentPersisted);
        Add(RecoveryLockdownActivationJournal.BaselineRevalidated);
        Add(RecoveryLockdownActivationJournal.AssignedAccessApplyStarted);
        Add(RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted);
        Add(RecoveryLockdownActivationJournal.KeyboardFilterApplyStarted);
        Add(RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted);
        Add(RecoveryLockdownActivationJournal.AppliedStateCaptured);
        Add(RecoveryLockdownActivationJournal.ProviderConfigurationVerified);
        Add(RecoveryLockdownActivationJournal.EffectiveBehaviorVerified);
        Add(RecoveryLockdownActivationJournal.ActivationCompleted);
        Add(RecoveryLockdownActivationJournal.RollbackRequired);
        Add(RecoveryLockdownActivationJournal.RollbackStarted);
        Add(RecoveryLockdownActivationJournal.RollbackCompleted);

        RecoveryLockdownActivationJournal.Validate(entries);
        Assert.Equal(13, entries.Count);

        void Add(string stage) => entries.Add(RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, stage, Now.AddSeconds(entries.Count)));
    }

    [Theory]
    [InlineData(RecoveryLockdownActivationJournal.RollbackCompleted)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackFailed)]
    public void RejectsAnyTransitionAfterTerminalRollbackState(string terminalStage)
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Add(RecoveryLockdownActivationJournal.IntentPersisted);
        Add(RecoveryLockdownActivationJournal.RollbackRequired);
        Add(RecoveryLockdownActivationJournal.RollbackStarted);
        Add(terminalStage);

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.RollbackStarted, Now.AddSeconds(entries.Count)));

        void Add(string stage) => entries.Add(RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, stage, Now.AddSeconds(entries.Count)));
    }

    [Fact]
    public void RejectsJournalThatDoesNotBeginWithIntent()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now));
    }

    [Fact]
    public void RejectsIllegalStageTransition()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.IntentPersisted, Now));

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.ActivationCompleted, Now.AddSeconds(1)));
    }

    [Fact]
    public void RejectsIdentityChangeWithinTransaction()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.IntentPersisted, Now));

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Guid.NewGuid().ToString(), Session, Attempt,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1)));
    }

    [Fact]
    public void RejectsTamperedHashAndSequence()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.IntentPersisted, Now));
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1)));

        var tamperedHash = entries.ToArray();
        tamperedHash[1] = tamperedHash[1] with { Stage = RecoveryLockdownActivationJournal.RollbackRequired };
        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Validate(tamperedHash));

        var tamperedSequence = entries.ToArray();
        tamperedSequence[1] = tamperedSequence[1] with { Sequence = 7 };
        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Validate(tamperedSequence));
    }

    [Fact]
    public void RejectsNonUtcAndBackwardsTimestamps()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        entries.Add(RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
            Attempt, RecoveryLockdownActivationJournal.IntentPersisted, Now));

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddHours(-1)));

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            new List<RecoveryLockdownActivationJournalEntry>(), Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.IntentPersisted, Now.ToOffset(TimeSpan.FromHours(2))));
    }

    [Theory]
    [InlineData(RecoveryLockdownActivationJournal.FeatureEnableCompleted)]
    [InlineData(RecoveryLockdownActivationJournal.ProvidersRevalidated)]
    [InlineData(RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted)]
    [InlineData(RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted)]
    [InlineData(RecoveryLockdownActivationJournal.AppliedStateCaptured)]
    [InlineData(RecoveryLockdownActivationJournal.ProviderConfigurationVerified)]
    [InlineData(RecoveryLockdownActivationJournal.EffectiveBehaviorVerified)]
    [InlineData(RecoveryLockdownActivationJournal.ActivationCompleted)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackStarted)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackCompleted)]
    public void RejectsSkippingRequiredActivationStagesFromInitialIntent(string attemptedStage)
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Add(RecoveryLockdownActivationJournal.IntentPersisted);
        var before = entries.ToArray();

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, attemptedStage, Now.AddSeconds(1)));

        Assert.Equal(before, entries);
        RecoveryLockdownActivationJournal.Validate(entries);

        void Add(string stage) => entries.Add(RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, stage, Now.AddSeconds(entries.Count)));
    }

    [Fact]
    public void RequiresEffectiveBehaviorVerificationBeforeActivationCanComplete()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Add(RecoveryLockdownActivationJournal.IntentPersisted);
        Add(RecoveryLockdownActivationJournal.BaselineRevalidated);
        Add(RecoveryLockdownActivationJournal.AssignedAccessApplyStarted);
        Add(RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted);
        Add(RecoveryLockdownActivationJournal.AppliedStateCaptured);
        Add(RecoveryLockdownActivationJournal.ProviderConfigurationVerified);

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.ActivationCompleted, Now.AddSeconds(entries.Count)));

        Add(RecoveryLockdownActivationJournal.EffectiveBehaviorVerified);
        Add(RecoveryLockdownActivationJournal.ActivationCompleted);
        RecoveryLockdownActivationJournal.Validate(entries);

        void Add(string stage) => entries.Add(RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, stage, Now.AddSeconds(entries.Count)));
    }

    [Fact]
    public void RequiresRollbackStartedBeforeRollbackCanBeCompleted()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>();
        Add(RecoveryLockdownActivationJournal.IntentPersisted);
        Add(RecoveryLockdownActivationJournal.RollbackRequired);

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt,
            RecoveryLockdownActivationJournal.RollbackCompleted, Now.AddSeconds(entries.Count)));

        Add(RecoveryLockdownActivationJournal.RollbackStarted);
        Add(RecoveryLockdownActivationJournal.RollbackCompleted);
        RecoveryLockdownActivationJournal.Validate(entries);

        void Add(string stage) => entries.Add(RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Attempt, stage, Now.AddSeconds(entries.Count)));
    }

    [Fact]
    public void RejectsAttemptToAppendWithDifferentSessionOrAttemptIdentity()
    {
        var entries = new List<RecoveryLockdownActivationJournalEntry>
        {
            RecoveryLockdownActivationJournal.Append(entries, Transaction, Device, Session,
                Attempt, RecoveryLockdownActivationJournal.IntentPersisted, Now)
        };

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Guid.NewGuid().ToString(), Attempt,
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1)));

        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournal.Append(
            entries, Transaction, Device, Session, Guid.NewGuid().ToString(),
            RecoveryLockdownActivationJournal.BaselineRevalidated, Now.AddSeconds(1)));

        Assert.Single(entries);
        RecoveryLockdownActivationJournal.Validate(entries);
    }

    private static string Transaction { get; } = Guid.NewGuid().ToString();
    private static string Device { get; } = Guid.NewGuid().ToString();
    private static string Session { get; } = Guid.NewGuid().ToString();
    private static string Attempt { get; } = Guid.NewGuid().ToString();
}