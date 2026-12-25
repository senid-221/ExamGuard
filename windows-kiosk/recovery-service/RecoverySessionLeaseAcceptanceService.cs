namespace ExamGuard.RecoveryService;

/// <summary>
/// Read-only gate that binds a server-signed lease to the active, hash-verified
/// schema-v2 recovery baseline. It does not persist acceptance or start/stop Edge.
/// </summary>
public sealed class RecoverySessionLeaseAcceptanceService
{
    private readonly IProtectedRecoveryTransactionStore _store;
    private readonly RecoveryBaselinePreLockdownVerifier _baselineVerifier;
    private readonly ITrustedLeasePublicKeyStore _publicKeys;
    private readonly string _deviceId;

    public RecoverySessionLeaseAcceptanceService(
        IProtectedRecoveryTransactionStore store,
        RecoveryBaselinePreLockdownVerifier baselineVerifier,
        ITrustedLeasePublicKeyStore publicKeys,
        string deviceId)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _baselineVerifier = baselineVerifier ?? throw new ArgumentNullException(nameof(baselineVerifier));
        _publicKeys = publicKeys ?? throw new ArgumentNullException(nameof(publicKeys));
        if (!Guid.TryParseExact(deviceId, "D", out _))
            throw new ArgumentException("Configured device ID must be a UUID.", nameof(deviceId));
        _deviceId = deviceId;
    }

    public async Task<VerifiedRecoverySessionLease> VerifyActiveLeaseAsync(
        string lease,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken)
    {
        var manifest = await _store.ReadActiveAsync(cancellationToken)
            ?? throw new InvalidDataException("No active recovery transaction is available for this lease.");

        if (manifest.SchemaVersion != 2 || string.IsNullOrWhiteSpace(manifest.AttemptId) ||
            !Guid.TryParse(manifest.AttemptId, out _))
            throw new InvalidDataException("An attempt-bound schema-v2 recovery manifest is required.");

        if (!string.Equals(manifest.DeviceId, _deviceId, StringComparison.Ordinal))
            throw new InvalidDataException("Active recovery manifest belongs to a different device.");

        var baseline = await _baselineVerifier.VerifyActiveBaselineAsync(
            _deviceId, manifest.SessionId, cancellationToken);

        if (!string.Equals(baseline.TransactionId, manifest.TransactionId, StringComparison.Ordinal) ||
            !string.Equals(baseline.AttemptId, manifest.AttemptId, StringComparison.Ordinal))
            throw new InvalidDataException("Verified baseline transaction or attempt binding changed during lease validation.");

        var keyId = RecoverySessionLeaseVerifier.GetKeyId(lease);
        var publicKeyPem = _publicKeys.ReadPublicKeyPem(keyId);
        var expected = new RecoverySessionLeaseIdentity(
            _deviceId, baseline.SessionId, baseline.AttemptId!);

        return RecoverySessionLeaseVerifier.Verify(
            lease, keyId, publicKeyPem, expected, nowUtc);
    }
}
