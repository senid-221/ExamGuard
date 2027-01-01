namespace ExamGuard.RecoveryService;

/// <summary>
/// SYSTEM-side registration boundary. The caller supplies only a PID; all process
/// metadata, owner SID, transaction identity, lease claims, and profile path are
/// independently resolved by the privileged service.
/// </summary>
public sealed class ManagedEdgeProcessBindingAcceptanceService
{
    private readonly IProtectedRecoveryTransactionStore _transactions;
    private readonly IRecoverySessionLeaseAcceptanceStore _leases;
    private readonly IManagedEdgeProcessBindingStore _bindings;
    private readonly IManagedEdgeProcessController _processes;
    private readonly string _studentSid;
    private readonly string _deviceId;
    private readonly string _profilesRoot;
    private readonly IReadOnlyCollection<string> _trustedEdgePaths;

    public ManagedEdgeProcessBindingAcceptanceService(
        IProtectedRecoveryTransactionStore transactions,
        IRecoverySessionLeaseAcceptanceStore leases,
        IManagedEdgeProcessBindingStore bindings,
        IManagedEdgeProcessController processes,
        string studentSid,
        string deviceId,
        string profilesRoot,
        IReadOnlyCollection<string> trustedEdgePaths)
    {
        _transactions = transactions ?? throw new ArgumentNullException(nameof(transactions));
        _leases = leases ?? throw new ArgumentNullException(nameof(leases));
        _bindings = bindings ?? throw new ArgumentNullException(nameof(bindings));
        _processes = processes ?? throw new ArgumentNullException(nameof(processes));
        _studentSid = studentSid?.Trim() ?? "";
        _deviceId = deviceId?.Trim() ?? "";
        _profilesRoot = profilesRoot ?? throw new ArgumentNullException(nameof(profilesRoot));
        _trustedEdgePaths = trustedEdgePaths ?? throw new ArgumentNullException(nameof(trustedEdgePaths));
    }

    public async Task<ManagedEdgeProcessBindingAcceptanceResult> AcceptAsync(
        int processId,
        int clientProcessId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken)
    {
        if (processId <= 0 || clientProcessId <= 0 || processId == clientProcessId || nowUtc.Offset != TimeSpan.Zero ||
            !IsSid(_studentSid) ||
            !Guid.TryParseExact(_deviceId, "D", out _))
            throw new InvalidDataException("Managed Edge registration request or service identity is invalid.");

        var clientProcess = await _processes.GetSnapshotAsync(clientProcessId, cancellationToken)
            ?? throw new UnauthorizedAccessException("The named-pipe client process could not be independently resolved by LocalSystem.");
        if (clientProcess.ProcessId != clientProcessId ||
            clientProcess.WindowsSessionId < 0 ||
            clientProcess.ProcessCreatedAtUtc.Offset != TimeSpan.Zero ||
            clientProcess.ProcessCreatedAtUtc <= DateTimeOffset.UnixEpoch ||
            clientProcess.ProcessCreatedAtUtc > nowUtc.AddSeconds(5) ||
            string.IsNullOrWhiteSpace(clientProcess.ExecutablePath) ||
            !Path.IsPathFullyQualified(clientProcess.ExecutablePath) ||
            string.Equals(Path.GetFileName(clientProcess.ExecutablePath), "msedge.exe", StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(clientProcess.OwnerSid, _studentSid, StringComparison.Ordinal))
            throw new UnauthorizedAccessException("The live pipe client is not a valid, distinct ExamGuard agent process for the enrolled student account.");

        var manifest = await _transactions.ReadActiveAsync(cancellationToken)
            ?? throw new InvalidDataException("No active recovery transaction exists.");
        var lease = await _leases.ReadAsync(cancellationToken)
            ?? throw new InvalidDataException("No server-accepted session lease exists.");
        if (lease.TransactionId != manifest.TransactionId ||
            lease.DeviceId != _deviceId ||
            lease.SessionId != manifest.SessionId ||
            lease.AttemptId != manifest.AttemptId ||
            lease.DeadlineUtc <= nowUtc)
            throw new InvalidDataException("The persisted signed lease is not valid for the active transaction.");

        var process = await _processes.GetSnapshotAsync(processId, cancellationToken)
            ?? throw new InvalidDataException("The requested Edge process does not exist.");
        if (process.WindowsSessionId != clientProcess.WindowsSessionId)
            throw new UnauthorizedAccessException("The requested Edge process is not in the calling student's Windows session.");

        var record = ManagedEdgeProcessBindingVerifier.Verify(
            manifest, lease, process, _studentSid, _deviceId,
            _profilesRoot, _trustedEdgePaths, nowUtc);

        return await _bindings.AcceptVerifiedAsync(record, cancellationToken);
    }

    private static bool IsSid(string value) =>
        System.Text.RegularExpressions.Regex.IsMatch(
            value, @"^S-1-5-21-(?:[0-9]+-){3}[0-9]+$",
            System.Text.RegularExpressions.RegexOptions.CultureInvariant |
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);
}
