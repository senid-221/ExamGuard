namespace ExamGuard.RecoveryService;

public interface IRecoveryCommandDispatcher
{
    Task<RecoveryPipeResponse> DispatchAsync(VerifiedRecoveryCommand command, CancellationToken cancellationToken);
}

/// <summary>
/// Validates signed recovery commands and durably records release intent.
/// It deliberately does not invoke Windows restore adapters or claim a release.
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

        if (payload.Command is not ("ReleaseExam" or "EmergencyRelease"))
            throw new InvalidDataException("The recovery command is not supported by the dispatcher.");

        // A signed release request is durable intent only. Do not advance to Restoring:
        // the Windows restore coordinator is not authorized until live adapter,
        // reboot-boundary and independent effective-state acceptance gates pass.
        if (currentState == "Locked")
        {
            var requested = await _store.TransitionAsync(
                manifest.TransactionId, "ReleaseRequested", cancellationToken);
            return new RecoveryPipeResponse(
                "ReleaseIntentRecorded", payload.CommandId, payload.Command,
                "RestoreExecutionNotEnabled", requested.State);
        }

        if (currentState == "ReleaseRequested")
        {
            // Idempotent retry: the durable intent already exists.
            return new RecoveryPipeResponse(
                "ReleaseIntentRecorded", payload.CommandId, payload.Command,
                "RestoreExecutionNotEnabled", currentState);
        }

        var reason = currentState switch
        {
            "RecoveryRequired" => "RecoveryRequiresAdministratorReview",
            "Restoring" => "RecoveryAlreadyInProgress",
            _ => "ReleaseNotAllowedInCurrentState"
        };
        return new RecoveryPipeResponse(
            "VerifiedNotExecuted", payload.CommandId, payload.Command, reason, currentState);
    }
}
