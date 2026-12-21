using System.Security.AccessControl;
using System.Security.Principal;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Protected boot-time observer for kiosk transaction state.
/// This first service milestone deliberately does not mutate Windows policies.
/// It preserves evidence and fails closed when it finds an unfinished transaction.
/// </summary>
public sealed class RecoveryWorker : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);
    private readonly ILogger<RecoveryWorker> _logger;
    private readonly string _root;
    private readonly string _activePath;

    public RecoveryWorker(ILogger<RecoveryWorker> logger)
    {
        _logger = logger;
        _root = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "ExamGuard", "Recovery");
        _activePath = Path.Combine(_root, "active-transaction.json");
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("ExamGuard Protected Recovery runs only on Windows.");

        Directory.CreateDirectory(_root);
        ProtectDirectory(_root);
        _logger.LogInformation("ExamGuard Protected Recovery observer started.");

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await InspectPendingTransactionAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Recovery inspection failed; no policy mutation was attempted.");
            }

            await Task.Delay(PollInterval, stoppingToken);
        }
    }

    private async Task InspectPendingTransactionAsync(CancellationToken cancellationToken)
    {
        if (!File.Exists(_activePath))
            return;

        var json = await File.ReadAllTextAsync(_activePath, cancellationToken);
        var transaction = JsonNode.Parse(json)
            ?? throw new InvalidDataException("Active transaction manifest is empty.");

        var state = transaction["state"]?.GetValue<string>() ?? "Unknown";
        if (state is "RestoreVerified")
        {
            _logger.LogInformation("A previously verified transaction is awaiting archival.");
            return;
        }

        var deadlineText = transaction["deadlineUtc"]?.GetValue<string>();
        if (!DateTimeOffset.TryParse(deadlineText, out var deadline))
        {
            await MarkRecoveryRequiredAsync(transaction, "Missing or invalid deadlineUtc.", cancellationToken);
            return;
        }

        if (deadline <= DateTimeOffset.UtcNow && state is not "RecoveryRequired")
        {
            await MarkRecoveryRequiredAsync(
                transaction,
                "Exam lease expired while a policy transaction remains unresolved. This observer does not yet apply policy restoration; technician recovery is required.",
                cancellationToken);
            return;
        }

        if (state is "ApplyInProgress" or "Active" or "RestoreInProgress" or "RollbackInProgress")
        {
            _logger.LogWarning(
                "Unfinished kiosk transaction detected. TransactionId={TransactionId}; State={State}; Deadline={Deadline}",
                transaction["transactionId"]?.GetValue<string>(), state, deadline);
        }
    }

    private async Task MarkRecoveryRequiredAsync(
        JsonNode transaction,
        string reason,
        CancellationToken cancellationToken)
    {
        transaction["state"] = "RecoveryRequired";
        transaction["recovery"] ??= new JsonObject();
        transaction["recovery"]!["lastRestoreVerification"] = "Failed";
        transaction["recovery"]!["recoveryRequiredReason"] = reason;
        transaction["journal"] ??= new JsonArray();

        var journal = transaction["journal"]!.AsArray();
        var sequence = journal.Count == 0
            ? 1
            : journal.Max(item => item?["sequence"]?.GetValue<int>() ?? 0) + 1;

        journal.Add(new JsonObject
        {
            ["sequence"] = sequence,
            ["event"] = "RecoveryRequired",
            ["atUtc"] = DateTimeOffset.UtcNow.ToString("O"),
            ["details"] = reason
        });

        var tempPath = _activePath + ".tmp";
        var output = transaction.ToJsonString(new JsonSerializerOptions { WriteIndented = true });
        await File.WriteAllTextAsync(tempPath, output, cancellationToken);
        ProtectFile(tempPath);
        File.Move(tempPath, _activePath, overwrite: true);
        ProtectFile(_activePath);

        _logger.LogCritical(
            "Kiosk transaction requires technician recovery. TransactionId={TransactionId}. {Reason}",
            transaction["transactionId"]?.GetValue<string>(), reason);
    }

    private static void ProtectDirectory(string path)
    {
        var security = new DirectorySecurity();
        security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        security.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
            FileSystemRights.FullControl,
            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
            PropagationFlags.None,
            AccessControlType.Allow));
        security.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null),
            FileSystemRights.FullControl,
            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
            PropagationFlags.None,
            AccessControlType.Allow));
        new DirectoryInfo(path).SetAccessControl(security);
    }

    private static void ProtectFile(string path)
    {
        var security = new FileSecurity();
        security.SetAccessRuleProtection(isProtected: true, preserveInheritance: false);
        security.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
            FileSystemRights.FullControl,
            AccessControlType.Allow));
        security.AddAccessRule(new FileSystemAccessRule(
            new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null),
            FileSystemRights.FullControl,
            AccessControlType.Allow));
        new FileInfo(path).SetAccessControl(security);
    }
}
