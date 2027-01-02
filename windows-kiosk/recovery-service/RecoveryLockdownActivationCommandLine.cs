using System.Text.Json;
using System.Text.Json.Serialization;

namespace ExamGuard.RecoveryService;

/// <summary>
/// LocalSystem-only command line for executing a prepared, guard-issued activation.
/// The request file must be produced by the trusted preparation/orchestration flow
/// and be readable only by SYSTEM/Administrators. The coordinator still re-assesses
/// the signed authorization, lease, baseline, and policy, and the executor still
/// anchors the binding to that authorization; this command cannot introduce policy.
/// </summary>
public sealed class RecoveryLockdownActivationCommandLine
{
    private sealed class ActivationRequest
    {
        public string ManifestPath { get; set; } = "";
        public string PinnedPolicyId { get; set; } = "";
        public string PinnedPolicySha256 { get; set; } = "";
        public string AuthorizationEnvelope { get; set; } = "";
        public string DeviceId { get; set; } = "";
        public string SessionId { get; set; } = "";
        public string TransactionId { get; set; } = "";
        public string AttemptId { get; set; } = "";
        public string ProfileId { get; set; } = "";
        public string AccountSid { get; set; } = "";
        public string AccountName { get; set; } = "";
        public string EdgeExecutablePath { get; set; } = "";
        public string ExamUrl { get; set; } = "";
        public string ProfileSha256 { get; set; } = "";
        public string BaselineSha256 { get; set; } = "";
        public string ProfileXml { get; set; } = "";
    }

    public static async Task<int> RunAsync(string[] args, IServiceProvider services, TextWriter output)
    {
        if (!TryGetOption(args, "--request", out var requestPath))
        {
            await output.WriteLineAsync("usage: ExamGuard.RecoveryService activate --request <protected-request.json>");
            return 2;
        }

        ActivationRequest? request;
        try
        {
            request = JsonSerializer.Deserialize<ActivationRequest>(await File.ReadAllTextAsync(requestPath));
        }
        catch (Exception ex) when (ex is InvalidDataException or JsonException or IOException or UnauthorizedAccessException)
        {
            await output.WriteLineAsync($"Invalid activation request: {ex.Message}");
            return 2;
        }

        if (request is null ||
            string.IsNullOrWhiteSpace(request.ManifestPath) ||
            string.IsNullOrWhiteSpace(request.PinnedPolicyId) ||
            !IsSha256(request.PinnedPolicySha256) ||
            string.IsNullOrWhiteSpace(request.AuthorizationEnvelope) ||
            string.IsNullOrWhiteSpace(request.DeviceId) ||
            string.IsNullOrWhiteSpace(request.SessionId) ||
            !Guid.TryParse(request.TransactionId, out _) ||
            !Guid.TryParse(request.AttemptId, out _) ||
            !Guid.TryParse(request.ProfileId, out _) ||
            !IsSha256(request.ProfileSha256) ||
            !IsSha256(request.BaselineSha256) ||
            string.IsNullOrWhiteSpace(request.AccountSid) ||
            string.IsNullOrWhiteSpace(request.AccountName) ||
            string.IsNullOrWhiteSpace(request.EdgeExecutablePath) ||
            string.IsNullOrWhiteSpace(request.ExamUrl) ||
            string.IsNullOrWhiteSpace(request.ProfileXml))
        {
            await output.WriteLineAsync("Invalid or incomplete activation request.");
            return 2;
        }

        try
        {
            var manifestBytes = await File.ReadAllBytesAsync(request.ManifestPath);
            var binding = new RecoveryLockdownPreparedProfileBinding(
                request.TransactionId,
                request.DeviceId,
                request.SessionId,
                request.AttemptId,
                Guid.Parse(request.ProfileId),
                request.AccountSid,
                request.AccountName,
                request.EdgeExecutablePath,
                request.ExamUrl,
                request.ProfileSha256,
                request.BaselineSha256,
                request.ProfileXml);

            var runner = services.GetRequiredService<RecoveryLockdownActivationRunner>();
            var result = await runner.RunAsync(
                manifestBytes,
                request.PinnedPolicyId,
                request.PinnedPolicySha256,
                request.AuthorizationEnvelope,
                request.DeviceId,
                request.SessionId,
                binding);

            await output.WriteLineAsync(JsonSerializer.Serialize(new
            {
                result.Disposition,
                result.IntentPersisted,
                result.Error,
            }, new JsonSerializerOptions
            {
                WriteIndented = true,
                Converters = { new JsonStringEnumConverter() }
            }));

            return result.Disposition == RecoveryLockdownActivationJournalDisposition.Blocked ? 1 : 0;
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or PlatformNotSupportedException or InvalidDataException or InvalidOperationException or IOException)
        {
            await output.WriteLineAsync($"Activation refused: {ex.Message}");
            return 1;
        }
        catch (Exception ex)
        {
            await output.WriteLineAsync($"Activation failed: {ex.Message}");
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

    private static bool IsSha256(string? value)
    {
        if (value is null || value.Length != 64) return false;
        return value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
    }
}