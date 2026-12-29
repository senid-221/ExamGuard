using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationIntent(
    int SchemaVersion,
    string TransactionId,
    string DeviceId,
    string SessionId,
    string AttemptId,
    string PolicyId,
    string PolicySha256,
    string BaselineSha256,
    string AuthorizationKeyId,
    string AuthorizationSha256,
    DateTimeOffset AuthorizationIssuedAtUtc,
    DateTimeOffset AuthorizationDeadlineUtc,
    DateTimeOffset AcceptedLeaseDeadlineUtc,
    DateTimeOffset RecordedAtUtc);

public interface IRecoveryLockdownActivationIntentStore
{
    Task CreateAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken);
    Task<RecoveryLockdownActivationIntent?> ReadAsync(string transactionId, CancellationToken cancellationToken);
}

/// <summary>
/// Immutable, SYSTEM/Administrators-only activation intent. It records only verified
/// claims and an authorization digest; it cannot apply policy, enable features, or reboot.
/// </summary>
public sealed class RecoveryLockdownActivationIntentStore : IRecoveryLockdownActivationIntentStore
{
    private const int MaximumBytes = 16 * 1024;
    private readonly string _root;
    private readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);

    public RecoveryLockdownActivationIntentStore()
        : this(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "ExamGuard", "Recovery", "ActivationIntents")) { }

    internal RecoveryLockdownActivationIntentStore(string root) => _root = Path.GetFullPath(root);

    public Task CreateAsync(RecoveryLockdownActivationIntent intent, CancellationToken cancellationToken)
    {
        Validate(intent);
        return WithLockAsync(async () =>
        {
            Directory.CreateDirectory(_root);
            ProtectDirectory(_root);
            var path = IntentPath(intent.TransactionId);
            if (File.Exists(path))
                throw new InvalidOperationException("An activation intent already exists for this transaction; intents are immutable.");
            var json = JsonSerializer.Serialize(intent, _json);
            var bytes = Encoding.UTF8.GetBytes(json);
            if (bytes.Length > MaximumBytes) throw new InvalidDataException("Activation intent is oversized.");
            var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None,
                    4096, FileOptions.Asynchronous | FileOptions.WriteThrough))
                {
                    await stream.WriteAsync(bytes, cancellationToken);
                    await stream.FlushAsync(cancellationToken);
                    stream.Flush(flushToDisk: true);
                }
                ProtectFile(temp);
                File.Move(temp, path, overwrite: false);
                ProtectFile(path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }, cancellationToken);
    }

    public Task<RecoveryLockdownActivationIntent?> ReadAsync(string transactionId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(transactionId, out _)) throw new InvalidDataException("Transaction ID is invalid.");
        return WithLockAsync<RecoveryLockdownActivationIntent?>(async () =>
        {
            var path = IntentPath(transactionId);
            if (!File.Exists(path)) return null;
            var attributes = File.GetAttributes(path);
            if ((attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidDataException("Activation intent cannot be a reparse point.");
            var info = new FileInfo(path);
            if (info.Length is < 2 or > MaximumBytes) throw new InvalidDataException("Activation intent size is invalid.");
            var json = await File.ReadAllTextAsync(path, new UTF8Encoding(false, true), cancellationToken);
            var intent = JsonSerializer.Deserialize<RecoveryLockdownActivationIntent>(json, _json)
                ?? throw new InvalidDataException("Activation intent is corrupt.");
            Validate(intent);
            if (!string.Equals(intent.TransactionId, transactionId, StringComparison.Ordinal))
                throw new InvalidDataException("Activation intent transaction binding mismatch.");
            return intent;
        }, cancellationToken);
    }

    public static RecoveryLockdownActivationIntent FromVerifiedEvidence(
        VerifiedLockdownActivationEvidence evidence, string signedAuthorizationEnvelope, DateTimeOffset recordedAtUtc)
    {
        ArgumentNullException.ThrowIfNull(evidence);
        if (string.IsNullOrWhiteSpace(signedAuthorizationEnvelope) || signedAuthorizationEnvelope.Length > 16 * 1024)
            throw new InvalidDataException("Signed authorization envelope is missing or oversized.");
        var auth = evidence.Authorization;
        var lease = evidence.AcceptedLease;
        var baseline = evidence.Baseline;
        var envelopeHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(signedAuthorizationEnvelope))).ToLowerInvariant();
        var intent = new RecoveryLockdownActivationIntent(1, auth.TransactionId, auth.DeviceId,
            auth.SessionId, auth.AttemptId, evidence.Policy.PolicyId, evidence.Policy.Sha256,
            auth.BaselineSha256, auth.KeyId, envelopeHash, auth.IssuedAtUtc, auth.DeadlineUtc,
            lease.DeadlineUtc, recordedAtUtc.ToUniversalTime());
        Validate(intent);
        if (auth.PolicyId != evidence.Policy.PolicyId || auth.PolicySha256 != evidence.Policy.Sha256 ||
            lease.TransactionId != intent.TransactionId || lease.DeviceId != intent.DeviceId ||
            lease.SessionId != intent.SessionId || lease.AttemptId != intent.AttemptId ||
            lease.BaselineSha256 != intent.BaselineSha256 ||
            baseline.TransactionId != intent.TransactionId || baseline.DeviceId != intent.DeviceId ||
            baseline.SessionId != intent.SessionId || baseline.AttemptId != intent.AttemptId ||
            baseline.BaselineSha256 != intent.BaselineSha256 ||
            auth.DeadlineUtc > lease.DeadlineUtc)
            throw new InvalidDataException("Verified activation evidence is not consistently bound to one transaction, device, session, attempt, policy, baseline, and lease.");
        return intent;
    }

    private string IntentPath(string id) => Path.Combine(_root, id + ".activation-intent.json");

    private static void Validate(RecoveryLockdownActivationIntent i)
    {
        if (i is null || i.SchemaVersion != 1 || !Guid.TryParse(i.TransactionId, out _) ||
            !Guid.TryParse(i.DeviceId, out _) || !Guid.TryParse(i.SessionId, out _) ||
            !Guid.TryParse(i.AttemptId, out _) || string.IsNullOrWhiteSpace(i.PolicyId) || i.PolicyId.Length > 128 ||
            !IsSha(i.PolicySha256) || !IsSha(i.BaselineSha256) || !IsSha(i.AuthorizationSha256) ||
            string.IsNullOrWhiteSpace(i.AuthorizationKeyId) || i.AuthorizationKeyId.Length > 64 ||
            i.AuthorizationIssuedAtUtc.Offset != TimeSpan.Zero || i.AuthorizationDeadlineUtc.Offset != TimeSpan.Zero ||
            i.AcceptedLeaseDeadlineUtc.Offset != TimeSpan.Zero || i.RecordedAtUtc.Offset != TimeSpan.Zero ||
            i.AuthorizationDeadlineUtc <= i.AuthorizationIssuedAtUtc ||
            i.AuthorizationDeadlineUtc > i.AcceptedLeaseDeadlineUtc ||
            i.RecordedAtUtc < i.AuthorizationIssuedAtUtc || i.RecordedAtUtc >= i.AuthorizationDeadlineUtc)
            throw new InvalidDataException("Activation intent claims, timestamps, or evidence bindings are invalid.");
    }

    private static bool IsSha(string? value)
    {
        if (value is null || value.Length != 64) return false;
        try { return Convert.FromHexString(value).Length == 32; }
        catch (FormatException) { return false; }
    }

    private async Task<T> WithLockAsync<T>(Func<Task<T>> action, CancellationToken token)
    {
        Directory.CreateDirectory(_root);
        using var gate = new Semaphore(1, 1, @"Global\ExamGuard.Recovery.ActivationIntentStore");
        var acquired = gate.WaitOne(TimeSpan.FromSeconds(10));
        if (!acquired) throw new IOException("Timed out acquiring activation intent store lock.");
        try { token.ThrowIfCancellationRequested(); return await action(); }
        finally { gate.Release(); }
    }

    private Task WithLockAsync(Func<Task> action, CancellationToken token) =>
        WithLockAsync(async () => { await action(); return true; }, token);

    private static void ProtectDirectory(string path)
    {
        var security = new DirectorySecurity();
        security.SetAccessRuleProtection(true, false);
        AddSystemAndAdmins(security, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit);
        new DirectoryInfo(path).SetAccessControl(security);
    }

    private static void ProtectFile(string path)
    {
        var security = new FileSecurity();
        security.SetAccessRuleProtection(true, false);
        AddSystemAndAdmins(security, InheritanceFlags.None);
        new FileInfo(path).SetAccessControl(security);
    }

    private static void AddSystemAndAdmins(FileSystemSecurity security, InheritanceFlags inheritance)
    {
        security.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), FileSystemRights.FullControl,
            inheritance, PropagationFlags.None, AccessControlType.Allow));
        security.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), FileSystemRights.FullControl,
            inheritance, PropagationFlags.None, AccessControlType.Allow));
    }
}
