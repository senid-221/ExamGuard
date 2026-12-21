namespace ExamGuard.RecoveryService;

public interface IRecoveryCommandDispatcher
{
    Task<RecoveryPipeResponse> DispatchAsync(VerifiedRecoveryCommand command, CancellationToken cancellationToken);
}

/// <summary>
/// Fail-closed router. GetStatus is read-only. Release commands remain unexecuted
/// because the signed release path is not yet wired to the restore transaction executor.
/// </summary>
public sealed class RecoveryCommandDispatcher : IRecoveryCommandDispatcher
{
    private readonly IProtectedRecoveryTransactionStore _store;

    public RecoveryCommandDispatcher(IProtectedRecoveryTransactionStore store) => _store = store;

    public async Task<RecoveryPipeResponse> DispatchAsync(
        VerifiedRecoveryCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        var payload = command.Payload;
        var manifest = await _store.ReadActiveAsync(cancellationToken)
            ?? throw new InvalidDataException("No active recovery transaction exists.");
        var journal = await _store.ReadJournalAsync(manifest.TransactionId, cancellationToken);
        var currentState = RecoveryCommandTransactionBinding.Validate(payload, manifest, journal);

        if (payload.Command == "GetStatus")
            return new RecoveryPipeResponse("Executed", payload.CommandId, payload.Command, null, currentState);

        if (payload.Command is "ReleaseExam" or "EmergencyRelease")
            return new RecoveryPipeResponse(
                "VerifiedNotExecuted", payload.CommandId, payload.Command,
                "ReleaseExecutionNotEnabled", currentState);

        throw new InvalidDataException("The recovery command is not supported by the dispatcher.");
    }
}
