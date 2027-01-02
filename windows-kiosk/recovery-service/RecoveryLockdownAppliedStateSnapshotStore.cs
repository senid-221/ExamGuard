using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownAppliedStateSnapshot(
    int SchemaVersion,
    string TransactionId,
    string DeviceId,
    string SessionId,
    string AttemptId,
    string PolicyId,
    string PolicySha256,
    string BaselineSha256,
    DateTimeOffset AppliedAtUtc,
    string AppliedStateJson,
    string AppliedStateSha256);

public interface IRecoveryLockdownAppliedStateSnapshotStore
{
    Task CreateAsync(RecoveryLockdownAppliedStateSnapshot snapshot, CancellationToken cancellationToken);
    Task<RecoveryLockdownAppliedStateSnapshot?> ReadAsync(string transactionId, CancellationToken cancellationToken);
}

/// <summary>
/// Stores the exact post-application provider state for one authorized transaction.
/// This component is persistence/validation only; it never applies Windows policy.
/// </summary>
public sealed class RecoveryLockdownAppliedStateSnapshotStore : IRecoveryLockdownAppliedStateSnapshotStore
{
    private const int MaximumBytes = 2 * 1024 * 1024;
    private readonly string _root;
    private readonly string _mutexName;
    private readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);

    public RecoveryLockdownAppliedStateSnapshotStore()
        : this(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "ExamGuard", "Recovery", "AppliedStateSnapshots"),
            @"Global\ExamGuard.Recovery.AppliedStateSnapshotStore") { }

    internal RecoveryLockdownAppliedStateSnapshotStore(string root, string mutexName)
    {
        _root = Path.GetFullPath(root ?? throw new ArgumentNullException(nameof(root)));
        _mutexName = string.IsNullOrWhiteSpace(mutexName)
            ? throw new ArgumentException("A mutex name is required.", nameof(mutexName))
            : mutexName;
    }

    public Task CreateAsync(RecoveryLockdownAppliedStateSnapshot snapshot, CancellationToken cancellationToken)
    {
        Validate(snapshot);
        return WithLockAsync(async () =>
        {
            Directory.CreateDirectory(_root);
            EnsureNotReparsePoint(_root, "Applied-state snapshot directory");
            ProtectDirectory(_root);
            EnsureProtectedDirectory(_root);
            var path = SnapshotPath(snapshot.TransactionId);
            if (File.Exists(path))
                throw new InvalidOperationException("An applied-state snapshot already exists for this transaction; snapshots are immutable.");

            var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(snapshot, _json));
            if (bytes.Length > MaximumBytes)
                throw new InvalidDataException("Applied-state snapshot is oversized.");

            var temporaryPath = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await using (var stream = new FileStream(temporaryPath, FileMode.CreateNew, FileAccess.Write,
                    FileShare.None, 4096, FileOptions.Asynchronous | FileOptions.WriteThrough))
                {
                    await stream.WriteAsync(bytes, cancellationToken);
                    await stream.FlushAsync(cancellationToken);
                    stream.Flush(flushToDisk: true);
                }

                ProtectFile(temporaryPath);
                EnsureProtectedFile(temporaryPath);
                File.Move(temporaryPath, path, overwrite: false);
                EnsureNotReparsePoint(path, "Applied-state snapshot file");
                EnsureProtectedFile(path);
            }
            finally
            {
                if (File.Exists(temporaryPath)) File.Delete(temporaryPath);
            }
        }, cancellationToken);
    }

    public Task<RecoveryLockdownAppliedStateSnapshot?> ReadAsync(
        string transactionId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(transactionId, out _))
            throw new InvalidDataException("Transaction ID is invalid.");

        return WithLockAsync<RecoveryLockdownAppliedStateSnapshot?>(async () =>
        {
            EnsureNotReparsePoint(_root, "Applied-state snapshot directory");
            EnsureProtectedDirectory(_root);
            var path = SnapshotPath(transactionId);
            if (!File.Exists(path)) return null;
            EnsureNotReparsePoint(path, "Applied-state snapshot file");
            EnsureProtectedFile(path);

            var info = new FileInfo(path);
            if (info.Length is < 2 or > MaximumBytes)
                throw new InvalidDataException("Applied-state snapshot size is invalid.");

            var json = await File.ReadAllTextAsync(path, new UTF8Encoding(false, true), cancellationToken);
            var snapshot = JsonSerializer.Deserialize<RecoveryLockdownAppliedStateSnapshot>(json, _json)
                ?? throw new InvalidDataException("Applied-state snapshot is corrupt.");
            Validate(snapshot);
            if (!string.Equals(snapshot.TransactionId, transactionId, StringComparison.Ordinal))
                throw new InvalidDataException("Applied-state snapshot transaction binding mismatch.");
            return snapshot;
        }, cancellationToken);
    }

    public static RecoveryLockdownAppliedStateSnapshot FromObservedState(
        RecoveryLockdownActivationIntent intent, JsonElement appliedState, DateTimeOffset appliedAtUtc)
    {
        ArgumentNullException.ThrowIfNull(intent);
        ValidateIntent(intent);
        ValidateAppliedState(appliedState);
        EnsureSnapshotBinding(appliedState, intent.TransactionId, intent.DeviceId, intent.SessionId,
            intent.AttemptId, intent.PolicyId, intent.PolicySha256, intent.BaselineSha256);

        var stateJson = appliedState.GetRawText();
        var stateHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(stateJson))).ToLowerInvariant();
        var snapshot = new RecoveryLockdownAppliedStateSnapshot(
            1, intent.TransactionId, intent.DeviceId, intent.SessionId, intent.AttemptId,
            intent.PolicyId, intent.PolicySha256, intent.BaselineSha256,
            appliedAtUtc.ToUniversalTime(), stateJson, stateHash);
        Validate(snapshot);

        if (snapshot.AppliedAtUtc < intent.RecordedAtUtc ||
            snapshot.AppliedAtUtc >= intent.AuthorizationDeadlineUtc ||
            snapshot.AppliedAtUtc >= intent.AcceptedLeaseDeadlineUtc)
            throw new InvalidDataException("Applied-state timestamp is outside the authorized intent and lease window.");

        return snapshot;
    }

    private string SnapshotPath(string transactionId) =>
        Path.Combine(_root, transactionId + ".applied-state.json");

    private static void Validate(RecoveryLockdownAppliedStateSnapshot snapshot)
    {
        if (snapshot is null || snapshot.SchemaVersion != 1 ||
            !Guid.TryParse(snapshot.TransactionId, out _) ||
            !Guid.TryParse(snapshot.DeviceId, out _) ||
            !Guid.TryParse(snapshot.SessionId, out _) ||
            !Guid.TryParse(snapshot.AttemptId, out _) ||
            string.IsNullOrWhiteSpace(snapshot.PolicyId) || snapshot.PolicyId.Length > 128 ||
            !IsSha256(snapshot.PolicySha256) || !IsSha256(snapshot.BaselineSha256) ||
            !IsSha256(snapshot.AppliedStateSha256) ||
            snapshot.AppliedAtUtc.Offset != TimeSpan.Zero ||
            string.IsNullOrWhiteSpace(snapshot.AppliedStateJson) ||
            Encoding.UTF8.GetByteCount(snapshot.AppliedStateJson) > MaximumBytes)
            throw new InvalidDataException("Applied-state snapshot identity, timestamp, digest, or size is invalid.");

        using var document = JsonDocument.Parse(snapshot.AppliedStateJson);
        ValidateAppliedState(document.RootElement);
        EnsureSnapshotBinding(document.RootElement, snapshot.TransactionId, snapshot.DeviceId,
            snapshot.SessionId, snapshot.AttemptId, snapshot.PolicyId, snapshot.PolicySha256, snapshot.BaselineSha256);
        var actual = SHA256.HashData(Encoding.UTF8.GetBytes(snapshot.AppliedStateJson));
        byte[] expected;
        try { expected = Convert.FromHexString(snapshot.AppliedStateSha256); }
        catch (FormatException ex) { throw new InvalidDataException("Applied-state digest is invalid.", ex); }
        if (expected.Length != actual.Length || !CryptographicOperations.FixedTimeEquals(actual, expected))
            throw new InvalidDataException("Applied-state snapshot digest does not match its payload.");
    }

    internal static void ValidateAppliedState(JsonElement state)
    {
        if (state.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Applied state must be a JSON object.");
        EnsureOnly(state, "schemaVersion", "transactionId", "deviceId", "sessionId", "attemptId",
            "policyId", "policySha256", "baselineSha256", "adapters");

        if (!state.TryGetProperty("schemaVersion", out var schema) || schema.ValueKind != JsonValueKind.Number ||
            !schema.TryGetInt32(out var schemaVersion) || schemaVersion != 1 ||
            !state.TryGetProperty("transactionId", out var transaction) || transaction.ValueKind != JsonValueKind.String ||
            !Guid.TryParse(transaction.GetString(), out _) ||
            !state.TryGetProperty("deviceId", out var device) || device.ValueKind != JsonValueKind.String ||
            !Guid.TryParse(device.GetString(), out _) ||
            !state.TryGetProperty("sessionId", out var session) || session.ValueKind != JsonValueKind.String ||
            !Guid.TryParse(session.GetString(), out _) ||
            !state.TryGetProperty("attemptId", out var attempt) || attempt.ValueKind != JsonValueKind.String ||
            !Guid.TryParse(attempt.GetString(), out _) ||
            !state.TryGetProperty("policyId", out var policy) || policy.ValueKind != JsonValueKind.String ||
            string.IsNullOrWhiteSpace(policy.GetString()) ||
            !state.TryGetProperty("policySha256", out var policyHash) || policyHash.ValueKind != JsonValueKind.String ||
            !IsSha256(policyHash.GetString()) ||
            !state.TryGetProperty("baselineSha256", out var baselineHash) || baselineHash.ValueKind != JsonValueKind.String ||
            !IsSha256(baselineHash.GetString()) ||
            !state.TryGetProperty("adapters", out var adapters) || adapters.ValueKind != JsonValueKind.Array ||
            adapters.GetArrayLength() != 2)
            throw new InvalidDataException("Applied-state snapshot metadata or adapter inventory is invalid.");

        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var adapter in adapters.EnumerateArray())
        {
            if (adapter.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException("Applied-state adapter entries must be objects.");
            EnsureOnly(adapter, "id", "state");
            if (!adapter.TryGetProperty("id", out var idElement) || idElement.ValueKind != JsonValueKind.String)
                throw new InvalidDataException("Applied-state adapter ID is missing.");
            var id = idElement.GetString();
            if (id is not ("AssignedAccess" or "KeyboardFilter") || !seen.Add(id))
                throw new InvalidDataException("Applied-state adapter ID is unknown or duplicated.");
            if (!adapter.TryGetProperty("state", out var adapterState))
                throw new InvalidDataException("Applied-state adapter payload is missing.");
            RecoveryBaselineStateValidator.Validate(id, adapterState);
        }

        if (!seen.SetEquals(new[] { "AssignedAccess", "KeyboardFilter" }))
            throw new InvalidDataException("Applied-state snapshot must contain both supported adapter states.");
    }

    private static void ValidateIntent(RecoveryLockdownActivationIntent intent)
    {
        if (intent.SchemaVersion != 1 || !Guid.TryParse(intent.TransactionId, out _) ||
            !Guid.TryParse(intent.DeviceId, out _) || !Guid.TryParse(intent.SessionId, out _) ||
            !Guid.TryParse(intent.AttemptId, out _) || string.IsNullOrWhiteSpace(intent.PolicyId) ||
            !IsSha256(intent.PolicySha256) || !IsSha256(intent.BaselineSha256) ||
            intent.RecordedAtUtc.Offset != TimeSpan.Zero ||
            intent.AuthorizationDeadlineUtc.Offset != TimeSpan.Zero ||
            intent.AcceptedLeaseDeadlineUtc.Offset != TimeSpan.Zero ||
            intent.AuthorizationDeadlineUtc <= intent.RecordedAtUtc ||
            intent.AuthorizationDeadlineUtc > intent.AcceptedLeaseDeadlineUtc)
            throw new InvalidDataException("Activation intent is invalid for applied-state snapshot creation.");
    }

    private static void EnsureSnapshotBinding(
        JsonElement state, string transactionId, string deviceId, string sessionId,
        string attemptId, string policyId, string policySha256, string baselineSha256)
    {
        if (!Matches(state, "transactionId", transactionId) ||
            !Matches(state, "deviceId", deviceId) ||
            !Matches(state, "sessionId", sessionId) ||
            !Matches(state, "attemptId", attemptId) ||
            !Matches(state, "policyId", policyId) ||
            !Matches(state, "policySha256", policySha256) ||
            !Matches(state, "baselineSha256", baselineSha256))
            throw new InvalidDataException("Applied-state payload does not match its authorized transaction, device, session, attempt, policy, or baseline.");
    }

    private static bool Matches(JsonElement root, string property, string? expected) =>
        root.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String &&
        !string.IsNullOrWhiteSpace(expected) && string.Equals(value.GetString(), expected, StringComparison.Ordinal);

    private static void EnsureOnly(JsonElement element, params string[] allowed)
    {
        var permitted = new HashSet<string>(allowed, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in element.EnumerateObject())
            if (!permitted.Contains(property.Name) || !seen.Add(property.Name))
                throw new InvalidDataException($"Unknown or duplicate applied-state property '{property.Name}'.");
    }


    private async Task<T> WithLockAsync<T>(Func<Task<T>> action, CancellationToken token)
    {
        if (Directory.Exists(_root))
            EnsureNotReparsePoint(_root, "Applied-state snapshot directory");
        else
            Directory.CreateDirectory(_root);
        EnsureNotReparsePoint(_root, "Applied-state snapshot directory");
        using var gate = new Semaphore(1, 1, _mutexName);
        if (!gate.WaitOne(TimeSpan.FromSeconds(10)))
            throw new IOException("Timed out acquiring applied-state snapshot store lock.");
        try { token.ThrowIfCancellationRequested(); return await action(); }
        finally { gate.Release(); }
    }

    private Task WithLockAsync(Func<Task> action, CancellationToken token) =>
        WithLockAsync(async () => { await action(); return true; }, token);


    private static void EnsureNotReparsePoint(string path, string description)
    {
        if (!Directory.Exists(path) && !File.Exists(path))
            throw new DirectoryNotFoundException(description + " is missing.");
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException(description + " cannot be a reparse point.");
    }

    private static void EnsureProtectedDirectory(string path)
    {
        var security = new DirectoryInfo(path).GetAccessControl(AccessControlSections.Access);
        EnsureSystemAndAdministratorsOnly(security, path);
    }

    private static void EnsureProtectedFile(string path)
    {
        var security = new FileInfo(path).GetAccessControl(AccessControlSections.Access);
        EnsureSystemAndAdministratorsOnly(security, path);
    }

    private static void EnsureSystemAndAdministratorsOnly(FileSystemSecurity security, string path)
    {
        if (!security.AreAccessRulesProtected)
            throw new UnauthorizedAccessException("Applied-state snapshot ACL is not protected from inheritance: " + path);

        var expected = new HashSet<string>(StringComparer.Ordinal)
        {
            new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null).Value,
            new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null).Value
        };
        var observed = new HashSet<string>(StringComparer.Ordinal);
        foreach (FileSystemAccessRule rule in security.GetAccessRules(true, true, typeof(SecurityIdentifier)))
        {
            var sid = ((SecurityIdentifier)rule.IdentityReference).Value;
            if (rule.AccessControlType != AccessControlType.Allow ||
                rule.FileSystemRights != FileSystemRights.FullControl ||
                !expected.Contains(sid) || !observed.Add(sid))
                throw new UnauthorizedAccessException("Applied-state snapshot ACL contains an unexpected or duplicate access rule: " + path);
        }

        if (!observed.SetEquals(expected))
            throw new UnauthorizedAccessException("Applied-state snapshot ACL must grant FullControl only to SYSTEM and Administrators: " + path);
    }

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

    private static bool IsSha256(string? value)
    {
        if (value is null || value.Length != 64) return false;
        try { return Convert.FromHexString(value).Length == 32; }
        catch (FormatException) { return false; }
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


/// <summary>
/// Binds the verified durable post-activation snapshot to the immutable intent
/// before its digest is written into the activation journal.
/// </summary>
public static class RecoveryLockdownAppliedStateSnapshotBinding
{
    public static void Validate(
        RecoveryLockdownAppliedStateSnapshot snapshot,
        RecoveryLockdownActivationIntent intent,
        string adapterEvidenceSha256)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        ArgumentNullException.ThrowIfNull(intent);

        if (snapshot.SchemaVersion != 1 ||
            snapshot.TransactionId != intent.TransactionId ||
            snapshot.DeviceId != intent.DeviceId ||
            snapshot.SessionId != intent.SessionId ||
            snapshot.AttemptId != intent.AttemptId ||
            snapshot.PolicyId != intent.PolicyId ||
            snapshot.PolicySha256 != intent.PolicySha256 ||
            snapshot.BaselineSha256 != intent.BaselineSha256 ||
            !string.Equals(snapshot.AppliedStateSha256, adapterEvidenceSha256, StringComparison.OrdinalIgnoreCase) ||
            snapshot.AppliedAtUtc.Offset != TimeSpan.Zero ||
            snapshot.AppliedAtUtc < intent.RecordedAtUtc ||
            snapshot.AppliedAtUtc >= intent.AuthorizationDeadlineUtc ||
            snapshot.AppliedAtUtc >= intent.AcceptedLeaseDeadlineUtc ||
            string.IsNullOrWhiteSpace(snapshot.AppliedStateJson) ||
            !IsPayloadDigestValid(snapshot) ||
            !PayloadMatchesSnapshotIdentity(snapshot))
        {
            throw new InvalidDataException(
                "Persisted applied-state snapshot does not match the immutable transaction, device, session, attempt, policy, baseline, payload digest, adapter digest, or authorization window.");
        }
    }

    private static bool IsPayloadDigestValid(RecoveryLockdownAppliedStateSnapshot snapshot)
    {
        var actual = SHA256.HashData(Encoding.UTF8.GetBytes(snapshot.AppliedStateJson));
        byte[] expected;
        try
        {
            expected = Convert.FromHexString(snapshot.AppliedStateSha256);
        }
        catch (FormatException)
        {
            return false;
        }

        return expected.Length == actual.Length &&
            CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    private static bool PayloadMatchesSnapshotIdentity(RecoveryLockdownAppliedStateSnapshot snapshot)
    {
        try
        {
            using var document = JsonDocument.Parse(snapshot.AppliedStateJson);
            var state = document.RootElement;
            if (state.ValueKind != JsonValueKind.Object)
                return false;

            RecoveryLockdownAppliedStateSnapshotStore.ValidateAppliedState(state);
            return Matches(state, "transactionId", snapshot.TransactionId) &&
                Matches(state, "deviceId", snapshot.DeviceId) &&
                Matches(state, "sessionId", snapshot.SessionId) &&
                Matches(state, "attemptId", snapshot.AttemptId) &&
                Matches(state, "policyId", snapshot.PolicyId) &&
                Matches(state, "policySha256", snapshot.PolicySha256) &&
                Matches(state, "baselineSha256", snapshot.BaselineSha256);
        }
        catch (JsonException)
        {
            return false;
        }
        catch (InvalidDataException)
        {
            return false;
        }
    }

    private static bool HasUniqueIdentityProperties(JsonElement state)
    {
        var identityProperties = new HashSet<string>(StringComparer.Ordinal)
        {
            "transactionId", "deviceId", "sessionId", "attemptId",
            "policyId", "policySha256", "baselineSha256"
        };
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in state.EnumerateObject())
        {
            if (identityProperties.Contains(property.Name) && !seen.Add(property.Name))
                return false;
        }

        return identityProperties.SetEquals(seen);
    }

    private static bool Matches(JsonElement state, string property, string expected) =>
        state.TryGetProperty(property, out var value) &&
        value.ValueKind == JsonValueKind.String &&
        string.Equals(value.GetString(), expected, StringComparison.Ordinal);

    private static bool IsSha256(string? value)
    {
        if (value is null || value.Length != 64) return false;
        try { return Convert.FromHexString(value).Length == 32; }
        catch (FormatException) { return false; }
    }
}