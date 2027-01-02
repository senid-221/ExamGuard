namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationResumeResult(
    string TransactionId,
    RecoveryLockdownActivationJournalDisposition Disposition,
    string Action,
    string Detail);

/// <summary>
/// Read-only startup/restart classification for an activation transaction.
/// It never mutates Windows policy and never advances the journal. An interrupted
/// transaction before the first mutation is reported without provider changes.
/// A transaction at the reboot boundary (RebootRequired/RebootObserved) can continue
/// after the reboot. One after a provider mutation requires administrator/restore
/// review because automatic rollback across a reboot is not proven.
/// </summary>
public sealed class RecoveryLockdownActivationResumeCoordinator(
    IRecoveryLockdownActivationIntentStore intentStore,
    IRecoveryLockdownActivationJournalStore journalStore)
{
    private static readonly HashSet<string> PreMutationStages = new(StringComparer.Ordinal)
    {
        RecoveryLockdownActivationJournal.IntentPersisted,
        RecoveryLockdownActivationJournal.BaselineRevalidated,
    };

    private static readonly HashSet<string> RebootBoundaryStages = new(StringComparer.Ordinal)
    {
        RecoveryLockdownActivationJournal.FeatureEnableCompleted,
        RecoveryLockdownActivationJournal.RebootRequired,
        RecoveryLockdownActivationJournal.RebootObserved,
        RecoveryLockdownActivationJournal.ProvidersRevalidated,
    };

    private static readonly HashSet<string> TerminalStages = new(StringComparer.Ordinal)
    {
        RecoveryLockdownActivationJournal.ActivationCompleted,
        RecoveryLockdownActivationJournal.RollbackCompleted,
    };

    public async Task<RecoveryLockdownActivationResumeResult> ReconcileAsync(
        string transactionId,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(transactionId))
            throw new InvalidDataException("Activation transaction ID is required.");

        var intent = await intentStore.ReadAsync(transactionId, cancellationToken);
        if (intent is null)
            return new(transactionId, RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview,
                "ReviewRequired", "Activation intent does not exist or is not readable.");

        var entries = await journalStore.ReadAsync(transactionId, cancellationToken);
        if (entries.Count == 0)
            return new(transactionId, RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview,
                "ReviewRequired", "Activation journal is empty or unreadable.");

        var last = entries[^1];
        if (TerminalStages.Contains(last.Stage))
        {
            var disposition = RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate(last.Stage);
            return new(transactionId, disposition, "None",
                $"Transaction is terminal at {last.Stage} (sequence {last.Sequence}).");
        }

        if (RebootBoundaryStages.Contains(last.Stage))
        {
            var disposition = RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate(last.Stage);
            return new(transactionId, disposition, "Continue",
                $"Transaction is at reboot boundary ({last.Stage}, sequence {last.Sequence}); resume after reboot.");
        }

        if (!PreMutationStages.Contains(last.Stage))
            return new(transactionId, RecoveryLockdownActivationJournalDisposition.RollbackRequired,
                "ReviewRequired",
                $"Interrupted after a provider mutation at {last.Stage} (sequence {last.Sequence}). " +
                "Automatic rollback across reboot is not proven; require administrator/restore review.");

        return new(transactionId, RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview,
            "ReviewRequired",
            $"Interrupted before the first provider mutation at {last.Stage} (sequence {last.Sequence}); " +
            "no provider changes were recorded. Review before retry.");
    }
}