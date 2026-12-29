namespace ExamGuard.RecoveryService;

public interface IRecoveryLockdownActivationAssessor
{
    Task<RecoveryLockdownActivationAssessment> AssessAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        DateTimeOffset nowUtc,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default);
}
