using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationJournalDispositionEvaluatorTests
{
    [Theory]
    [InlineData(RecoveryLockdownActivationJournal.ActivationCompleted, RecoveryLockdownActivationJournalDisposition.ActivationVerified)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackCompleted, RecoveryLockdownActivationJournalDisposition.RollbackVerified)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackRequired, RecoveryLockdownActivationJournalDisposition.RollbackRequired)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackStarted, RecoveryLockdownActivationJournalDisposition.RollbackInProgress)]
    [InlineData(RecoveryLockdownActivationJournal.RollbackFailed, RecoveryLockdownActivationJournalDisposition.RollbackFailed)]
    [InlineData(RecoveryLockdownActivationJournal.ActivationFailed, RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview)]
    [InlineData(RecoveryLockdownActivationJournal.IntentPersisted, RecoveryLockdownActivationJournalDisposition.ActivationInProgress)]
    [InlineData(RecoveryLockdownActivationJournal.EffectiveBehaviorVerified, RecoveryLockdownActivationJournalDisposition.ActivationInProgress)]
    public void Evaluate_ClassifiesLastStageWithoutTreatingFailureAsSafe(string stage, RecoveryLockdownActivationJournalDisposition expected)
    {
        Assert.Equal(expected, RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate(stage));
    }

    [Fact]
    public void Evaluate_RejectsUnknownStage() =>
        Assert.Throws<InvalidDataException>(() => RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate("UnknownStage"));
}