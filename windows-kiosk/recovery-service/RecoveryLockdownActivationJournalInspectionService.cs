namespace ExamGuard.RecoveryService;

/// <summary>
/// Read-only inspection boundary for durable activation evidence. It binds any
/// discovered journal to the active recovery transaction and never changes Windows.
/// </summary>
public sealed class RecoveryLockdownActivationJournalInspectionService
{
    private readonly IRecoveryLockdownActivationJournalStore _store;

    public RecoveryLockdownActivationJournalInspectionService(
        IRecoveryLockdownActivationJournalStore store)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
    }

    public async Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> InspectAsync(
        string transactionId,
        string deviceId,
        string sessionId,
        string attemptId,
        CancellationToken cancellationToken = default)
    {
        var entries = await _store.ReadAsync(transactionId, cancellationToken);
        foreach (var entry in entries)
        {
            if (!string.Equals(entry.TransactionId, transactionId, StringComparison.Ordinal) ||
                !string.Equals(entry.DeviceId, deviceId, StringComparison.Ordinal) ||
                !string.Equals(entry.SessionId, sessionId, StringComparison.Ordinal) ||
                !string.Equals(entry.AttemptId, attemptId, StringComparison.Ordinal))
            {
                throw new InvalidDataException(
                    "Activation journal identity does not match the active recovery transaction.");
            }
        }

        return entries;
    }
}
