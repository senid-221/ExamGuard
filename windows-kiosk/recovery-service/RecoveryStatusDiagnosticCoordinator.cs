namespace ExamGuard.RecoveryService;

public sealed record RecoveryStatusDiagnostic(
    bool HasActiveTransaction,
    string? TransactionId,
    string? CurrentState,
    IReadOnlyDictionary<string, string> AdapterProgress,
    IReadOnlyList<string> BlockingReasons,
    string RecommendedNextStep,
    bool PlatformAdminReviewRequired,
    bool RestoreExecutionEnabled,
    bool RebootRequested,
    bool TerminalCompletionAllowed);

/// <summary>
/// Builds a read-only Platform Admin diagnostic from the protected transaction journal.
/// It never mutates the journal, invokes adapters, changes Windows policy, or reboots.
/// </summary>
public sealed class RecoveryStatusDiagnosticCoordinator
{
    private readonly IProtectedRecoveryTransactionStore _store;
    private readonly RecoveryReleaseOrchestrationCoordinator _orchestration;

    public RecoveryStatusDiagnosticCoordinator(
        IProtectedRecoveryTransactionStore store,
        RecoveryReleaseOrchestrationCoordinator orchestration)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _orchestration = orchestration ?? throw new ArgumentNullException(nameof(orchestration));
    }

    public async Task<RecoveryStatusDiagnostic> GetStatusAsync(CancellationToken cancellationToken)
    {
        var manifest = await _store.ReadActiveAsync(cancellationToken);
        if (manifest is null)
        {
            return new RecoveryStatusDiagnostic(
                false, null, null,
                new Dictionary<string, string>(StringComparer.Ordinal),
                Array.Empty<string>(),
                "NoActiveRecoveryTransaction",
                false,
                RestoreExecutionEnabled: false,
                RebootRequested: false,
                TerminalCompletionAllowed: false);
        }

        var journal = await _store.ReadJournalAsync(manifest.TransactionId, cancellationToken);
        var progress = await _store.ReadAdapterProgressAsync(manifest.TransactionId, cancellationToken);
        var plan = _orchestration.CreatePlan(manifest, journal, progress);

        var requiresReview = plan.NextSafeStep == "PlatformAdminReviewRequired";
        return new RecoveryStatusDiagnostic(
            true,
            plan.TransactionId,
            plan.ObservedState,
            plan.AdapterProgress,
            plan.BlockingReasons,
            plan.NextSafeStep,
            requiresReview,
            RestoreExecutionEnabled: false,
            RebootRequested: false,
            TerminalCompletionAllowed: false);
    }
}
