namespace ExamGuard.RecoveryService;

public sealed record VerifiedLockdownActivationEvidence(
    VerifiedLockdownPolicyManifest Policy,
    VerifiedRecoveryLockdownAuthorization Authorization,
    RecoverySessionLeaseAcceptanceRecord AcceptedLease,
    VerifiedRecoveryBaseline Baseline);

/// <summary>
/// Read-only, fail-closed join of the locally pinned manifest, signed lockdown
/// authorization, fresh protected baseline, and durable accepted exam lease.
/// This coordinator never changes Windows policy or writes the recovery journal.
/// </summary>
public sealed class RecoveryLockdownEvidenceCoordinator
{
    private readonly RecoveryBaselinePreLockdownVerifier _baselineVerifier;
    private readonly RecoveryLockdownAuthorizationVerifier _authorizationVerifier;
    private readonly IRecoverySessionLeaseAcceptanceStore _leaseStore;

    public RecoveryLockdownEvidenceCoordinator(
        RecoveryBaselinePreLockdownVerifier baselineVerifier,
        RecoveryLockdownAuthorizationVerifier authorizationVerifier,
        IRecoverySessionLeaseAcceptanceStore leaseStore)
    {
        _baselineVerifier = baselineVerifier ?? throw new ArgumentNullException(nameof(baselineVerifier));
        _authorizationVerifier = authorizationVerifier ?? throw new ArgumentNullException(nameof(authorizationVerifier));
        _leaseStore = leaseStore ?? throw new ArgumentNullException(nameof(leaseStore));
    }

    public async Task<VerifiedLockdownActivationEvidence> VerifyAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        DateTimeOffset nowUtc,
        CancellationToken cancellationToken)
    {
        var policy = LockdownPolicyManifestValidator.Validate(
            manifestBytes, locallyPinnedPolicyId, locallyPinnedPolicySha256);

        var baseline = await _baselineVerifier.VerifyActiveBaselineAsync(
            expectedDeviceId, expectedSessionId, cancellationToken);

        var acceptedLease = await _leaseStore.ReadAsync(cancellationToken)
            ?? throw new InvalidDataException("No durable accepted exam session lease is available.");

        if (acceptedLease.SchemaVersion != 1 ||
            !Same(acceptedLease.TransactionId, baseline.TransactionId) ||
            !Same(acceptedLease.DeviceId, baseline.DeviceId) ||
            !Same(acceptedLease.SessionId, baseline.SessionId) ||
            string.IsNullOrWhiteSpace(baseline.AttemptId) ||
            !Same(acceptedLease.AttemptId, baseline.AttemptId) ||
            !Same(acceptedLease.BaselineSha256, baseline.BaselineSha256))
            throw new InvalidDataException("Durable accepted exam lease does not match the freshly verified recovery baseline.");

        var now = nowUtc.ToUniversalTime();
        if (acceptedLease.DeadlineUtc <= now ||
            acceptedLease.IssuedAtUtc > now.AddSeconds(30) ||
            acceptedLease.DeadlineUtc <= acceptedLease.IssuedAtUtc)
            throw new InvalidDataException("Durable accepted exam lease is expired or has invalid timestamps.");

        var authorization = _authorizationVerifier.Verify(
            signedAuthorizationEnvelope, baseline, policy.PolicyId, policy.Sha256, now);

        if (!Same(authorization.TransactionId, acceptedLease.TransactionId) ||
            !Same(authorization.DeviceId, acceptedLease.DeviceId) ||
            !Same(authorization.SessionId, acceptedLease.SessionId) ||
            !Same(authorization.AttemptId, acceptedLease.AttemptId) ||
            !Same(authorization.BaselineSha256, acceptedLease.BaselineSha256) ||
            authorization.DeadlineUtc > acceptedLease.DeadlineUtc)
            throw new InvalidDataException("Signed lockdown authorization exceeds or differs from the durable accepted exam lease.");

        return new VerifiedLockdownActivationEvidence(policy, authorization, acceptedLease, baseline);
    }

    private static bool Same(string left, string right) =>
        string.Equals(left, right, StringComparison.Ordinal);
}
