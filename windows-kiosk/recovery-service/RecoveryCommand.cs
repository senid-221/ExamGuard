namespace ExamGuard.RecoveryService;

public sealed record RecoveryCommandPayload(
    int SchemaVersion,
    string CommandId,
    string DeviceId,
    string TransactionId,
    string SessionId,
    string Command,
    string IssuedAtUtc,
    string ExpiresAtUtc,
    string Nonce,
    string? Reason);

public sealed record VerifiedRecoveryCommand(
    string KeyId,
    RecoveryCommandPayload Payload,
    DateTimeOffset AcceptedAtUtc);

public interface IRecoveryCommandVerifier
{
    Task<VerifiedRecoveryCommand> VerifyAndReserveAsync(
        string envelopeJson,
        CancellationToken cancellationToken);
}
