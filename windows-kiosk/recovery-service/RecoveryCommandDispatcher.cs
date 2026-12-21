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
    private readonly RecoveryReleaseReadinessCoordinator _readinessCoordinator;
    private readonly RecoveryStatusDiagnosticCoordinator? _diagnostics;

    public RecoveryCommandDispatcher(IProtectedRecoveryTransactionStore store)
        : this(store, new RecoveryReleaseReadinessCoordinator(new UnverifiedWindowsReleaseAcceptanceProvider()), null)
    {
    }

    public RecoveryCommandDispatcher(
        IProtectedRecoveryTransactionStore store,
        RecoveryReleaseReadinessCoordinator readinessCoordinator)
        : this(store, readinessCoordinator, null)
    {
    }

    public RecoveryCommandDispatcher(
        IProtectedRecoveryTransactionStore store,
        RecoveryReleaseReadinessCoordinator readinessCoordinator,
        RecoveryStatusDiagnosticCoordinator? diagnostics)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _readinessCoordinator = readinessCoordinator ?? throw new ArgumentNullException(nameof(readinessCoordinator));
        _diagnostics = diagnostics;
    }

    public async Task<RecoveryPipeResponse> DispatchAsync(
        VerifiedRecoveryCommand command, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(command);
        var payload = command.Payload;

        // GetStatus is signed and device-bound by the verifier. It is deliberately
        // independent of active-transaction availability so diagnostics can report
        // corrupt/unreadable metadata instead of failing before a response is sent.
        if (payload.Command == "GetStatus")
        {
            var diagnostic = _diagnostics is null
                ? null
                : await _diagnostics.GetStatusAsync(cancellationToken);
            return new RecoveryPipeResponse(
                "Executed", payload.CommandId, payload.Command, null,
                diagnostic?.CurrentState, diagnostic);
        }

        var manifest = await _store.ReadActiveAsync(cancellationToken);
        if (manifest is null)
            throw new InvalidDataException("No active recovery transaction exists.");
        var journal = await _store.ReadJournalAsync(manifest.TransactionId, cancellationToken);
        var currentState = RecoveryCommandTransactionBinding.Validate(payload, manifest, journal);

        if (payload.Command == "GetStatus")
        {
            var diagnostic = _diagnostics is null
                ? null
                : await _diagnostics.GetStatusAsync(cancellationToken);
            return new RecoveryPipeResponse("Executed", payload.CommandId, payload.Command, null, currentState, diagnostic);
        }

        if (payload.Command is not ("ReleaseExam" or "EmergencyRelease"))
            throw new InvalidDataException("The recovery command is not supported by the dispatcher.");

        // A signed release request is durable intent only. Assess readiness after the
        // intent is durable, but never advance to Restoring in this coordinator.
        if (currentState == "Locked")
        {
            var requested = await _store.TransitionAsync(
                manifest.TransactionId, "ReleaseRequested", cancellationToken);
            currentState = requested.State;
            journal = await _store.ReadJournalAsync(manifest.TransactionId, cancellationToken);
        }

        if (currentState == "ReleaseRequested")
        {
            _ = await _readinessCoordinator.AssessAsync(manifest, journal, cancellationToken);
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
