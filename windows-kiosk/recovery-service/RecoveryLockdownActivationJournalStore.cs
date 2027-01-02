using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

public interface IRecoveryLockdownActivationJournalStore
{
    Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
        string transactionId, CancellationToken cancellationToken);
    Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
        string transactionId, string deviceId, string sessionId, string attemptId,
        string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
        string? evidenceSha256 = null);
}

/// <summary>
/// SYSTEM/Administrators-only durable activation journal. Appends are serialized
/// across service processes and committed by write-through temp-file replacement.
/// It stores evidence only and never changes Windows configuration.
/// </summary>
public sealed class RecoveryLockdownActivationJournalStore : IRecoveryLockdownActivationJournalStore
{
    private const int MaximumBytes = 1024 * 1024;
    private readonly string _root;
    private readonly string _mutexName;
    private readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);
    private static readonly HashSet<string> JournalEntryProperties = new(StringComparer.Ordinal)
    {
        "sequence", "transactionId", "deviceId", "sessionId", "attemptId",
        "stage", "recordedAtUtc", "previousEntrySha256", "entrySha256", "evidenceSha256"
    };

    public RecoveryLockdownActivationJournalStore()
        : this(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "ExamGuard", "Recovery", "ActivationJournals"),
            @"Global\ExamGuard.Recovery.ActivationJournalStore") { }

    internal RecoveryLockdownActivationJournalStore(string root, string mutexName)
    {
        _root = Path.GetFullPath(root ?? throw new ArgumentNullException(nameof(root)));
        _mutexName = string.IsNullOrWhiteSpace(mutexName)
            ? throw new ArgumentException("A mutex name is required.", nameof(mutexName))
            : mutexName;
    }

    public Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadAsync(
        string transactionId, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(transactionId, out _))
            throw new InvalidDataException("Transaction ID is invalid.");
        return WithLockAsync<IReadOnlyList<RecoveryLockdownActivationJournalEntry>>(
            () => ReadCoreAsync(transactionId, cancellationToken), cancellationToken);
    }

    public Task<RecoveryLockdownActivationJournalEntry> AppendAsync(
        string transactionId, string deviceId, string sessionId, string attemptId,
        string stage, DateTimeOffset recordedAtUtc, CancellationToken cancellationToken,
        string? evidenceSha256 = null)
    {
        return WithLockAsync(async () =>
        {
            var current = await ReadCoreAsync(transactionId, cancellationToken);
            var next = RecoveryLockdownActivationJournal.Append(current, transactionId,
                deviceId, sessionId, attemptId, stage, recordedAtUtc, evidenceSha256);
            var updated = current.Append(next).ToArray();
            var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(updated, _json));
            if (bytes.Length > MaximumBytes)
                throw new InvalidDataException("Activation journal exceeds the maximum permitted size.");

            Directory.CreateDirectory(_root);
            ProtectDirectory(_root);
            var path = JournalPath(transactionId);
            var temporaryPath = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await using (var stream = new FileStream(temporaryPath, FileMode.CreateNew,
                    FileAccess.Write, FileShare.None, 4096,
                    FileOptions.Asynchronous | FileOptions.WriteThrough))
                {
                    await stream.WriteAsync(bytes, cancellationToken);
                    await stream.FlushAsync(cancellationToken);
                    stream.Flush(flushToDisk: true);
                }
                ProtectFile(temporaryPath);
                if (File.Exists(path))
                    File.Replace(temporaryPath, path, destinationBackupFileName: null, ignoreMetadataErrors: true);
                else
                    File.Move(temporaryPath, path, overwrite: false);
                ProtectFile(path);
            }
            finally
            {
                if (File.Exists(temporaryPath)) File.Delete(temporaryPath);
            }
            return next;
        }, cancellationToken);
    }

    private async Task<IReadOnlyList<RecoveryLockdownActivationJournalEntry>> ReadCoreAsync(
        string transactionId, CancellationToken cancellationToken)
    {
        var path = JournalPath(transactionId);
        if (!File.Exists(path)) return Array.Empty<RecoveryLockdownActivationJournalEntry>();
        if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException("Activation journal cannot be a reparse point.");
        var info = new FileInfo(path);
        if (info.Length is < 2 or > MaximumBytes)
            throw new InvalidDataException("Activation journal size is invalid.");
        var json = await File.ReadAllTextAsync(path, new UTF8Encoding(false, true), cancellationToken);
        ValidateJournalJsonShape(json);
        var entries = JsonSerializer.Deserialize<RecoveryLockdownActivationJournalEntry[]>(json, _json)
            ?? throw new InvalidDataException("Activation journal is corrupt.");
        RecoveryLockdownActivationJournal.Validate(entries);
        if (entries.Length > 0 && entries[0].TransactionId != transactionId)
            throw new InvalidDataException("Activation journal transaction binding mismatch.");
        return entries;
    }

    private static void ValidateJournalJsonShape(string json)
    {
        using var document = JsonDocument.Parse(json, new JsonDocumentOptions
        {
            AllowTrailingCommas = false,
            CommentHandling = JsonCommentHandling.Disallow,
            MaxDepth = 16
        });

        if (document.RootElement.ValueKind != JsonValueKind.Array)
            throw new InvalidDataException("Activation journal must be a JSON array.");

        foreach (var entry in document.RootElement.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException("Activation journal entries must be JSON objects.");

            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in entry.EnumerateObject())
            {
                if (!JournalEntryProperties.Contains(property.Name) || !seen.Add(property.Name))
                    throw new InvalidDataException("Activation journal contains an unknown or duplicate property.");
            }

            if (!seen.SetEquals(JournalEntryProperties))
                throw new InvalidDataException("Activation journal entry is missing a required property.");
        }
    }

    private string JournalPath(string transactionId) =>
        Path.Combine(_root, transactionId + ".activation-journal.json");

    private async Task<T> WithLockAsync<T>(Func<Task<T>> action, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_root);
        using var gate = new Semaphore(1, 1, _mutexName);
        var acquired = false;
        try
        {
            acquired = gate.WaitOne(TimeSpan.FromSeconds(15));
            if (!acquired) throw new IOException("Timed out acquiring activation journal lock.");
            cancellationToken.ThrowIfCancellationRequested();
            return await action();
        }
        finally
        {
            if (acquired) gate.Release();
        }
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