namespace ExamGuard.RecoveryService;

/// <summary>
/// LocalSystem-only entry point for a prepared, guard-issued activation binding.
/// It performs no assessment or policy work itself; it only enforces the service
/// identity and hands the signed request to the fail-closed coordinator/executor.
/// </summary>
public sealed class RecoveryLockdownActivationRunner(
    IRecoveryLockdownActivationExecution execution,
    IWindowsRecoveryExecutionContext executionContext)
{
    public async Task<RecoveryLockdownActivationExecutionResult> RunAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        RecoveryLockdownPreparedProfileBinding preparedProfileBinding,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(preparedProfileBinding);
        executionContext.EnsureLocalSystem();

        return await execution.ExecuteAsync(
            manifestBytes,
            locallyPinnedPolicyId,
            locallyPinnedPolicySha256,
            signedAuthorizationEnvelope,
            expectedDeviceId,
            expectedSessionId,
            windows10SecurityUpdatesConfirmed,
            cancellationToken,
            preparedProfileBinding);
    }
}