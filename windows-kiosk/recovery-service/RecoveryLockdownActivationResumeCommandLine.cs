using System.Text.Json;
using System.Text.Json.Serialization;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Read-only recovery command for a possibly interrupted activation transaction.
/// It classifies the durable journal and never mutates Windows policy or advances
/// the journal. Exit 0 means the transaction is terminal and verified; exit 1
/// means an administrator/restore review is required before retry.
/// </summary>
public sealed class RecoveryLockdownActivationResumeCommandLine
{
    public static async Task<int> RunAsync(string[] args, IServiceProvider services, TextWriter output)
    {
        if (!TryGetOption(args, "--transaction", out var transactionId) || !Guid.TryParse(transactionId, out _))
        {
            await output.WriteLineAsync("usage: ExamGuard.RecoveryService resume --transaction <transaction-guid>");
            return 2;
        }

        try
        {
            var coordinator = services.GetRequiredService<RecoveryLockdownActivationResumeCoordinator>();
            var result = await coordinator.ReconcileAsync(transactionId);
            await output.WriteLineAsync(JsonSerializer.Serialize(new
            {
                result.TransactionId,
                result.Disposition,
                result.Action,
                result.Detail,
            }, new JsonSerializerOptions
            {
                WriteIndented = true,
                Converters = { new JsonStringEnumConverter() }
            }));

            return result.Action == "None" || result.Action == "Continue" ? 0 : 1;
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            await output.WriteLineAsync($"Resume review failed: {ex.Message}");
            return 1;
        }
    }

    private static bool TryGetOption(string[] args, string name, out string value)
    {
        for (var i = 0; i < args.Length - 1; i++)
        {
            if (string.Equals(args[i], name, StringComparison.Ordinal))
            {
                value = args[i + 1];
                return true;
            }
        }

        value = "";
        return false;
    }
}