using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationJournalEntry(
    long Sequence,
    string TransactionId,
    string DeviceId,
    string SessionId,
    string AttemptId,
    string Stage,
    string RecordedAtUtc,
    string PreviousEntrySha256,
    string EntrySha256,
    string? EvidenceSha256 = null);

/// <summary>
/// Validates the append-only activation event sequence. This is deliberately a
/// journal model/validator only: it does not persist events or mutate Windows.
/// </summary>
public static class RecoveryLockdownActivationJournal
{
    public const string IntentPersisted = "IntentPersisted";
    public const string BaselineRevalidated = "BaselineRevalidated";
    public const string FeatureEnableStarted = "FeatureEnableStarted";
    public const string FeatureEnableCompleted = "FeatureEnableCompleted";
    public const string RebootRequired = "RebootRequired";
    public const string RebootObserved = "RebootObserved";
    public const string ProvidersRevalidated = "ProvidersRevalidated";
    public const string AssignedAccessApplyStarted = "AssignedAccessApplyStarted";
    public const string AssignedAccessApplyCompleted = "AssignedAccessApplyCompleted";
    public const string KeyboardFilterApplyStarted = "KeyboardFilterApplyStarted";
    public const string KeyboardFilterApplyCompleted = "KeyboardFilterApplyCompleted";
    public const string AppliedStateCaptured = "AppliedStateCaptured";
    public const string AppliedStateDigestBound = "AppliedStateDigestBound";
    public const string ProviderConfigurationVerified = "ProviderConfigurationVerified";
    public const string EffectiveBehaviorVerified = "EffectiveBehaviorVerified";
    public const string ActivationCompleted = "ActivationCompleted";
    public const string ActivationFailed = "ActivationFailed";
    public const string RollbackRequired = "RollbackRequired";
    public const string RollbackStarted = "RollbackStarted";
    public const string RollbackCompleted = "RollbackCompleted";
    public const string RollbackFailed = "RollbackFailed";

    private static readonly HashSet<string> KnownStages = new(StringComparer.Ordinal)
    {
        IntentPersisted, BaselineRevalidated, FeatureEnableStarted, FeatureEnableCompleted,
        RebootRequired, RebootObserved, ProvidersRevalidated, AssignedAccessApplyStarted,
        AssignedAccessApplyCompleted, KeyboardFilterApplyStarted, KeyboardFilterApplyCompleted,
        AppliedStateCaptured, AppliedStateDigestBound, ProviderConfigurationVerified, EffectiveBehaviorVerified,
        ActivationCompleted, ActivationFailed, RollbackRequired, RollbackStarted,
        RollbackCompleted, RollbackFailed
    };

    public static RecoveryLockdownActivationJournalEntry Append(
        IReadOnlyList<RecoveryLockdownActivationJournalEntry> existing,
        string transactionId, string deviceId, string sessionId, string attemptId,
        string stage, DateTimeOffset recordedAtUtc, string? evidenceSha256 = null)
    {
        ArgumentNullException.ThrowIfNull(existing);
        Validate(existing);
        ValidateIdentity(transactionId, deviceId, sessionId, attemptId);
        if (!KnownStages.Contains(stage)) throw new InvalidDataException("Unknown activation journal stage.");
        if (recordedAtUtc.Offset != TimeSpan.Zero)
            throw new InvalidDataException("Activation journal timestamps must be UTC.");
        if (stage == AppliedStateDigestBound ? !IsSha256(evidenceSha256) : evidenceSha256 is not null)
            throw new InvalidDataException("Only AppliedStateDigestBound may carry a valid evidence digest.");

        if (existing.Count == 0)
        {
            if (stage != IntentPersisted) throw new InvalidDataException("Activation journal must begin with IntentPersisted.");
        }
        else
        {
            var last = existing[^1];
            EnsureIdentity(last, transactionId, deviceId, sessionId, attemptId);
            if (!CanTransition(last.Stage, stage))
                throw new InvalidDataException($"Illegal activation journal transition: {last.Stage} -> {stage}.");
            if (recordedAtUtc < DateTimeOffset.Parse(last.RecordedAtUtc, CultureInfo.InvariantCulture))
                throw new InvalidDataException("Activation journal timestamps cannot move backwards.");
        }

        var previousHash = existing.Count == 0 ? new string('0', 64) : existing[^1].EntrySha256;
        var sequence = existing.Count + 1L;
        var timestamp = recordedAtUtc.ToString("O", CultureInfo.InvariantCulture);
        var hash = ComputeHash(sequence, transactionId, deviceId, sessionId, attemptId, stage, timestamp, previousHash, evidenceSha256);
        return new RecoveryLockdownActivationJournalEntry(sequence, transactionId, deviceId,
            sessionId, attemptId, stage, timestamp, previousHash, hash, evidenceSha256);
    }

    public static void Validate(IReadOnlyList<RecoveryLockdownActivationJournalEntry> entries)
    {
        ArgumentNullException.ThrowIfNull(entries);
        string? transaction = null, device = null, session = null, attempt = null;
        var previousHash = new string('0', 64);
        var previousStage = "";
        DateTimeOffset previousTime = DateTimeOffset.MinValue;
        for (var index = 0; index < entries.Count; index++)
        {
            var entry = entries[index] ?? throw new InvalidDataException("Activation journal contains a null entry.");
            ValidateIdentity(entry.TransactionId, entry.DeviceId, entry.SessionId, entry.AttemptId);
            if (!KnownStages.Contains(entry.Stage) || entry.Sequence != index + 1L ||
                !DateTimeOffset.TryParse(entry.RecordedAtUtc, CultureInfo.InvariantCulture,
                    DateTimeStyles.RoundtripKind, out var timestamp) || timestamp.Offset != TimeSpan.Zero ||
                timestamp < previousTime ||
                !string.Equals(entry.PreviousEntrySha256, previousHash, StringComparison.Ordinal) ||
                !IsSha256(entry.EntrySha256) ||
                (entry.Stage == AppliedStateDigestBound ? !IsSha256(entry.EvidenceSha256) : entry.EvidenceSha256 is not null))
                throw new InvalidDataException("Activation journal sequence, timestamp, or hash-chain metadata is invalid.");

            if (index == 0)
            {
                if (entry.Stage != IntentPersisted)
                    throw new InvalidDataException("Activation journal must begin with IntentPersisted.");
                transaction = entry.TransactionId; device = entry.DeviceId;
                session = entry.SessionId; attempt = entry.AttemptId;
            }
            else
            {
                EnsureIdentity(entry, transaction!, device!, session!, attempt!);
                if (!CanTransition(previousStage, entry.Stage))
                    throw new InvalidDataException("Activation journal contains an illegal stage transition.");
            }

            var expected = ComputeHash(entry.Sequence, entry.TransactionId, entry.DeviceId,
                entry.SessionId, entry.AttemptId, entry.Stage, entry.RecordedAtUtc, entry.PreviousEntrySha256, entry.EvidenceSha256);
            if (!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(expected),
                    Convert.FromHexString(entry.EntrySha256)))
                throw new InvalidDataException("Activation journal hash-chain integrity check failed.");

            previousHash = entry.EntrySha256;
            previousStage = entry.Stage;
            previousTime = timestamp;
        }
    }

    private static bool CanTransition(string from, string to) => (from, to) switch
    {
        (IntentPersisted, BaselineRevalidated or ActivationFailed or RollbackRequired) => true,
        (BaselineRevalidated, FeatureEnableStarted or AssignedAccessApplyStarted or KeyboardFilterApplyStarted or ActivationFailed or RollbackRequired) => true,
        (FeatureEnableStarted, FeatureEnableCompleted or ActivationFailed or RollbackRequired) => true,
        (FeatureEnableCompleted, RebootRequired or ProvidersRevalidated or ActivationFailed or RollbackRequired) => true,
        (RebootRequired, RebootObserved or ActivationFailed or RollbackRequired) => true,
        (RebootObserved, ProvidersRevalidated or ActivationFailed or RollbackRequired) => true,
        (ProvidersRevalidated, AssignedAccessApplyStarted or KeyboardFilterApplyStarted or ActivationFailed or RollbackRequired) => true,
        (AssignedAccessApplyStarted, AssignedAccessApplyCompleted or ActivationFailed or RollbackRequired) => true,
        (AssignedAccessApplyCompleted, KeyboardFilterApplyStarted or AppliedStateCaptured or ActivationFailed or RollbackRequired) => true,
        (KeyboardFilterApplyStarted, KeyboardFilterApplyCompleted or ActivationFailed or RollbackRequired) => true,
        (KeyboardFilterApplyCompleted, AppliedStateCaptured or ActivationFailed or RollbackRequired) => true,
        (AppliedStateCaptured, AppliedStateDigestBound or ActivationFailed or RollbackRequired) => true,
        (AppliedStateDigestBound, ProviderConfigurationVerified or ActivationFailed or RollbackRequired) => true,
        (ProviderConfigurationVerified, EffectiveBehaviorVerified or ActivationFailed or RollbackRequired) => true,
        (EffectiveBehaviorVerified, ActivationCompleted or ActivationFailed or RollbackRequired) => true,
        // A verified active session can still expire or be cancelled; record its
        // deactivation as a rollback transaction rather than treating Active as terminal.
        (ActivationCompleted, RollbackRequired) => true,
        (ActivationFailed, RollbackRequired) => true,
        (RollbackRequired, RollbackStarted) => true,
        (RollbackStarted, RollbackCompleted or RollbackFailed) => true,
        _ => false
    };

    private static string ComputeHash(long sequence, string transactionId, string deviceId,
        string sessionId, string attemptId, string stage, string timestamp, string previousHash, string? evidenceSha256 = null)
    {
        var payload = string.Join("\n", sequence.ToString(CultureInfo.InvariantCulture),
            transactionId, deviceId, sessionId, attemptId, stage, timestamp, previousHash);
        if (evidenceSha256 is not null) payload += "\\n" + evidenceSha256;
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
    }

    private static void ValidateIdentity(string transactionId, string deviceId, string sessionId, string attemptId)
    {
        if (!Guid.TryParse(transactionId, out _) || !Guid.TryParse(deviceId, out _) ||
            !Guid.TryParse(sessionId, out _) || !Guid.TryParse(attemptId, out _))
            throw new InvalidDataException("Activation journal identity must bind valid transaction, device, session, and attempt GUIDs.");
    }

    private static void EnsureIdentity(RecoveryLockdownActivationJournalEntry entry,
        string transaction, string device, string session, string attempt)
    {
        if (entry.TransactionId != transaction || entry.DeviceId != device ||
            entry.SessionId != session || entry.AttemptId != attempt)
            throw new InvalidDataException("Activation journal identity changed within a transaction.");
    }

    private static bool IsSha256(string? value)
    {
        if (value is null || value.Length != 64) return false;
        try { return Convert.FromHexString(value).Length == 32; }
        catch (FormatException) { return false; }
    }
}