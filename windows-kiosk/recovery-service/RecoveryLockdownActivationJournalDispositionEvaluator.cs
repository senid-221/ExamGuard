namespace ExamGuard.RecoveryService;

public enum RecoveryLockdownActivationJournalDisposition
{
    ActivationVerified, RollbackVerified, RollbackRequired, RollbackInProgress,
    RollbackFailed, ActivationFailedNeedsReview, ActivationInProgress, Blocked,
    RebootRequired
}

/// <summary>Classifies durable activation evidence without changing Windows state.</summary>
public static class RecoveryLockdownActivationJournalDispositionEvaluator
{
    public static RecoveryLockdownActivationJournalDisposition Evaluate(string stage) =>
        stage switch
        {
            RecoveryLockdownActivationJournal.ActivationCompleted => RecoveryLockdownActivationJournalDisposition.ActivationVerified,
            RecoveryLockdownActivationJournal.RollbackCompleted => RecoveryLockdownActivationJournalDisposition.RollbackVerified,
            RecoveryLockdownActivationJournal.RollbackRequired => RecoveryLockdownActivationJournalDisposition.RollbackRequired,
            RecoveryLockdownActivationJournal.RollbackStarted => RecoveryLockdownActivationJournalDisposition.RollbackInProgress,
            RecoveryLockdownActivationJournal.RollbackFailed => RecoveryLockdownActivationJournalDisposition.RollbackFailed,
            RecoveryLockdownActivationJournal.ActivationFailed => RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview,
            RecoveryLockdownActivationJournal.RebootRequired => RecoveryLockdownActivationJournalDisposition.RebootRequired,
            RecoveryLockdownActivationJournal.IntentPersisted or
            RecoveryLockdownActivationJournal.BaselineRevalidated or
            RecoveryLockdownActivationJournal.FeatureEnableStarted or
            RecoveryLockdownActivationJournal.FeatureEnableCompleted or
            RecoveryLockdownActivationJournal.RebootObserved or
            RecoveryLockdownActivationJournal.ProvidersRevalidated or
            RecoveryLockdownActivationJournal.AssignedAccessApplyStarted or
            RecoveryLockdownActivationJournal.AssignedAccessApplyCompleted or
            RecoveryLockdownActivationJournal.KeyboardFilterApplyStarted or
            RecoveryLockdownActivationJournal.KeyboardFilterApplyCompleted or
            RecoveryLockdownActivationJournal.AppliedStateCaptured or
            RecoveryLockdownActivationJournal.AppliedStateDigestBound or
            RecoveryLockdownActivationJournal.ProviderConfigurationVerified or
            RecoveryLockdownActivationJournal.EffectiveBehaviorVerified =>
                RecoveryLockdownActivationJournalDisposition.ActivationInProgress,
            _ => throw new InvalidDataException("Unknown activation journal stage.")
        };
}