namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationExecutionResult(
    RecoveryLockdownActivationJournalDisposition Disposition,
    bool IntentPersisted,
    string? Error);

public interface IRecoveryLockdownActivationExecution
{
    Task<RecoveryLockdownActivationExecutionResult> ExecuteAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default,
        RecoveryLockdownPreparedProfileBinding? preparedProfileBinding = null);
}

/// <summary>
/// Sequences activation: re-assess, persist the immutable intent and its first
/// hash-chained journal event, then hand off to the transactional executor.
///
/// This coordinator is fail-closed by construction. The executor re-reads the
/// plan and refuses to mutate unless the plan explicitly enables execution and
/// both policy layers plus the Keyboard Filter feature are already active. Until
/// disposable-VM acceptance passes, the plan returns PlanOnly with execution
/// disabled, so every invocation fails closed without touching Windows policy.
/// </summary>
public sealed class RecoveryLockdownActivationExecutionCoordinator : IRecoveryLockdownActivationExecution
{
    private readonly IRecoveryLockdownActivationAssessor _assessor;
    private readonly RecoveryLockdownIntentPersistenceCoordinator _persistence;
    private readonly RecoveryLockdownActivationTransactionExecutor _executor;
    private readonly TimeProvider _clock;

    public RecoveryLockdownActivationExecutionCoordinator(
        IRecoveryLockdownActivationAssessor assessor,
        RecoveryLockdownIntentPersistenceCoordinator persistence,
        RecoveryLockdownActivationTransactionExecutor executor,
        TimeProvider? timeProvider = null)
    {
        _assessor = assessor ?? throw new ArgumentNullException(nameof(assessor));
        _persistence = persistence ?? throw new ArgumentNullException(nameof(persistence));
        _executor = executor ?? throw new ArgumentNullException(nameof(executor));
        _clock = timeProvider ?? TimeProvider.System;
    }

    public async Task<RecoveryLockdownActivationExecutionResult> ExecuteAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default,
        RecoveryLockdownPreparedProfileBinding? preparedProfileBinding = null)
    {
        cancellationToken.ThrowIfCancellationRequested();

        var intentPersisted = false;

        try
        {
            var persisted = await _persistence.PersistAsync(
                manifestBytes,
                locallyPinnedPolicyId,
                locallyPinnedPolicySha256,
                signedAuthorizationEnvelope,
                expectedDeviceId,
                expectedSessionId,
                windows10SecurityUpdatesConfirmed,
                cancellationToken);

            if (!persisted.IntentPersisted)
            {
                return new RecoveryLockdownActivationExecutionResult(
                    RecoveryLockdownActivationJournalDisposition.Blocked, false, "Activation plan is blocked or not enabled for execution.");
            }

            intentPersisted = true;
            var intent = persisted.Intent
                ?? throw new InvalidDataException("Persisted activation intent is missing.");

            var disposition = await _executor.ExecuteAsync(
                new RecoveryLockdownActivationExecutionRequest(
                    manifestBytes,
                    locallyPinnedPolicyId,
                    locallyPinnedPolicySha256,
                    signedAuthorizationEnvelope,
                    expectedDeviceId,
                    expectedSessionId,
                    intent.TransactionId,
                    windows10SecurityUpdatesConfirmed,
                    preparedProfileBinding),
                cancellationToken);

            return new RecoveryLockdownActivationExecutionResult(disposition, true, null);
        }
        catch (Exception ex) when (ex is InvalidDataException or InvalidOperationException or NotSupportedException or UnauthorizedAccessException)
        {
            return new RecoveryLockdownActivationExecutionResult(
                RecoveryLockdownActivationJournalDisposition.Blocked, intentPersisted, ex.Message);
        }
    }
}