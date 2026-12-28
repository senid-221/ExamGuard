namespace ExamGuard.RecoveryService;

/// <summary>
/// Authorizes closing only the exact Edge process accepted by LocalSystem for the
/// active transaction. Authorization requires either a durable signed-command
/// release intent or expiry of the server-signed session lease. All evidence must
/// bind to the same transaction, device, session, attempt, and baseline.
/// </summary>
public sealed class VerifiedManagedEdgeReleaseGate : IManagedEdgeReleaseGate
{
    private readonly IProtectedRecoveryTransactionStore _transactions;
    private readonly IRecoverySessionLeaseAcceptanceStore _leases;
    private readonly IManagedEdgeProcessBindingStore _bindings;

    public VerifiedManagedEdgeReleaseGate(
        IProtectedRecoveryTransactionStore transactions,
        IRecoverySessionLeaseAcceptanceStore leases,
        IManagedEdgeProcessBindingStore bindings)
    {
        _transactions = transactions ?? throw new ArgumentNullException(nameof(transactions));
        _leases = leases ?? throw new ArgumentNullException(nameof(leases));
        _bindings = bindings ?? throw new ArgumentNullException(nameof(bindings));
    }

    public async Task<bool> IsReleaseAuthorizedAsync(
        ManagedEdgeProcessBinding binding, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(binding);

        // ReadActiveAsync and ReadJournalAsync validate the protected manifest and
        // hash-linked journal. Missing, corrupt, or mismatched evidence fails closed.
        var manifest = await _transactions.ReadActiveAsync(cancellationToken);
        if (manifest is null) return false;

        var journal = await _transactions.ReadJournalAsync(
            manifest.TransactionId, cancellationToken);
        if (journal.Count == 0) return false;

        var latestState = journal[^1].State;
        var explicitReleaseIntent = latestState is
            "ReleaseRequested" or "EmergencyReleaseRequested" or "Restoring";

        var acceptedLease = await _leases.ReadAsync(cancellationToken);
        if (acceptedLease is null ||
            acceptedLease.TransactionId != manifest.TransactionId ||
            acceptedLease.DeviceId != manifest.DeviceId ||
            acceptedLease.SessionId != manifest.SessionId ||
            acceptedLease.AttemptId != manifest.AttemptId ||
            acceptedLease.BaselineSha256 != manifest.BaselineSha256)
            return false;

        var acceptedBinding = await _bindings.ReadAsync(cancellationToken);
        if (acceptedBinding is null ||
            acceptedBinding.TransactionId != manifest.TransactionId ||
            acceptedBinding.DeviceId != manifest.DeviceId ||
            acceptedBinding.SessionId != manifest.SessionId ||
            acceptedBinding.AttemptId != manifest.AttemptId ||
            acceptedBinding.BaselineSha256 != manifest.BaselineSha256 ||
            acceptedBinding.Binding != binding)
            return false;

        var leaseExpired = acceptedLease.DeadlineUtc <= DateTimeOffset.UtcNow;
        return explicitReleaseIntent || leaseExpired;
    }
}
