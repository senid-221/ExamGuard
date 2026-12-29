using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

public sealed record VerifiedRecoveryLockdownAuthorization(
    string KeyId,
    string TransactionId,
    string DeviceId,
    string SessionId,
    string AttemptId,
    string BaselineSha256,
    string PolicyId,
    string PolicySha256,
    DateTimeOffset IssuedAtUtc,
    DateTimeOffset DeadlineUtc);

/// <summary>
/// Verifies an API-signed, short-lived authorization for one exact lockdown policy
/// and one already-verified recovery baseline. Verification alone never applies policy.
/// </summary>
public sealed class RecoveryLockdownAuthorizationVerifier
{
    private const int MaximumEnvelopeCharacters = 16 * 1024;
    private const int MaximumPayloadBytes = 8 * 1024;
    private const int MaximumSignatureBytes = 1024;
    private static readonly TimeSpan ClockSkew = TimeSpan.FromSeconds(30);
    private readonly ITrustedLeasePublicKeyStore _publicKeys;

    public RecoveryLockdownAuthorizationVerifier(ITrustedLeasePublicKeyStore publicKeys) =>
        _publicKeys = publicKeys ?? throw new ArgumentNullException(nameof(publicKeys));

    public VerifiedRecoveryLockdownAuthorization Verify(
        string envelope,
        VerifiedRecoveryBaseline baseline,
        string expectedPolicyId,
        string expectedPolicySha256,
        DateTimeOffset nowUtc)
    {
        ArgumentNullException.ThrowIfNull(baseline);
        if (string.IsNullOrWhiteSpace(envelope) || envelope.Length > MaximumEnvelopeCharacters)
            throw new InvalidDataException("Lockdown authorization envelope size is invalid.");

        var parts = envelope.Split('.');
        if (parts.Length != 3 || !IsSafeKeyId(parts[0]))
            throw new InvalidDataException("Lockdown authorization envelope format is invalid.");

        var payloadBytes = Decode(parts[1], MaximumPayloadBytes, "payload");
        var signature = Decode(parts[2], MaximumSignatureBytes, "signature");
        var pem = _publicKeys.ReadPublicKeyPem(parts[0]);

        using var rsa = RSA.Create();
        try { rsa.ImportFromPem(pem); }
        catch (ArgumentException ex) { throw new InvalidDataException("Trusted lockdown authorization key is malformed.", ex); }
        if (rsa.KeySize is < 2048 or > 8192 || signature.Length != rsa.KeySize / 8)
            throw new InvalidDataException("Lockdown authorization signature size is invalid.");
        if (!rsa.VerifyData(Encoding.ASCII.GetBytes(parts[1]), signature,
                HashAlgorithmName.SHA256, RSASignaturePadding.Pss))
            throw new CryptographicException("Lockdown authorization signature is invalid.");

        using var document = JsonDocument.Parse(payloadBytes, new JsonDocumentOptions
        {
            AllowTrailingCommas = false,
            CommentHandling = JsonCommentHandling.Disallow,
            MaxDepth = 4
        });
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Lockdown authorization payload must be an object.");

        var allowed = new HashSet<string>(StringComparer.Ordinal)
        {
            "v", "transactionId", "deviceId", "sessionId", "attemptId",
            "baselineSha256", "policyId", "policySha256", "issuedAt", "deadline"
        };
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in root.EnumerateObject())
            if (!allowed.Contains(property.Name) || !seen.Add(property.Name))
                throw new InvalidDataException("Lockdown authorization contains an unknown or duplicate claim.");
        if (!seen.SetEquals(allowed))
            throw new InvalidDataException("Lockdown authorization is missing required claims.");

        if (RequiredInt(root, "v") != 1)
            throw new InvalidDataException("Lockdown authorization version is not supported.");

        var transactionId = RequiredUuid(root, "transactionId");
        var deviceId = RequiredUuid(root, "deviceId");
        var sessionId = RequiredUuid(root, "sessionId");
        var attemptId = RequiredUuid(root, "attemptId");
        var baselineSha = RequiredSha256(root, "baselineSha256");
        var policyId = RequiredString(root, "policyId", 128);
        var policySha = RequiredSha256(root, "policySha256");
        var issuedAt = FromUnixMilliseconds(RequiredLong(root, "issuedAt"));
        var deadline = FromUnixMilliseconds(RequiredLong(root, "deadline"));
        if (string.IsNullOrWhiteSpace(expectedPolicyId) || expectedPolicyId.Length > 128 ||
            !IsLowercaseSha256(expectedPolicySha256))
            throw new InvalidDataException("Installed lockdown policy identity or digest is invalid.");
        if (!string.Equals(policyId, expectedPolicyId, StringComparison.Ordinal) ||
            !string.Equals(policySha, expectedPolicySha256, StringComparison.Ordinal))
            throw new InvalidDataException("Signed authorization does not match the locally approved policy manifest.");

        var now = nowUtc.ToUniversalTime();

        if (transactionId != baseline.TransactionId || deviceId != baseline.DeviceId ||
            sessionId != baseline.SessionId || attemptId != baseline.AttemptId ||
            !string.Equals(baselineSha, baseline.BaselineSha256, StringComparison.Ordinal))
            throw new InvalidDataException("Lockdown authorization does not match the verified device, session, attempt, and baseline.");

        if (issuedAt > now + ClockSkew || deadline <= now || deadline <= issuedAt ||
            deadline - issuedAt > TimeSpan.FromMinutes(10))
            throw new InvalidDataException("Lockdown authorization is expired or has an invalid lifetime.");

        return new VerifiedRecoveryLockdownAuthorization(
            parts[0], transactionId, deviceId, sessionId, attemptId, baselineSha,
            policyId, policySha, issuedAt, deadline);
    }

    private static byte[] Decode(string value, int maxBytes, string field)
    {
        if (string.IsNullOrEmpty(value) || value.Length > maxBytes * 2 || value.Contains('=') ||
            value.Any(c => !(c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '-' or '_')))
            throw new InvalidDataException($"Lockdown authorization {field} is not canonical base64url.");
        var base64 = value.Replace('-', '+').Replace('_', '/');
        base64 += new string('=', (4 - base64.Length % 4) % 4);
        byte[] bytes;
        try { bytes = Convert.FromBase64String(base64); }
        catch (FormatException ex) { throw new InvalidDataException($"Lockdown authorization {field} is malformed.", ex); }
        var canonical = Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        if (canonical != value || bytes.Length > maxBytes)
            throw new InvalidDataException($"Lockdown authorization {field} is non-canonical or oversized.");
        return bytes;
    }

    private static int RequiredInt(JsonElement root, string name)
    {
        var value = root.GetProperty(name);
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var result))
            throw new InvalidDataException($"Claim '{name}' must be an integer.");
        return result;
    }

    private static long RequiredLong(JsonElement root, string name)
    {
        var value = root.GetProperty(name);
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt64(out var result))
            throw new InvalidDataException($"Claim '{name}' must be an integer.");
        return result;
    }

    private static string RequiredString(JsonElement root, string name, int max)
    {
        var value = root.GetProperty(name);
        if (value.ValueKind != JsonValueKind.String) throw new InvalidDataException($"Claim '{name}' must be a string.");
        var result = value.GetString() ?? "";
        if (string.IsNullOrWhiteSpace(result) || result.Length > max)
            throw new InvalidDataException($"Claim '{name}' is empty or oversized.");
        return result;
    }

    private static string RequiredUuid(JsonElement root, string name)
    {
        var value = RequiredString(root, name, 36);
        if (!Guid.TryParseExact(value, "D", out _)) throw new InvalidDataException($"Claim '{name}' must be a canonical UUID.");
        return value;
    }

    private static string RequiredSha256(JsonElement root, string name)
    {
        var value = RequiredString(root, name, 64);
        if (value.Length != 64 || value.Any(c => !(c is >= '0' and <= '9' or >= 'a' and <= 'f')))
            throw new InvalidDataException($"Claim '{name}' must be a lowercase SHA-256 digest.");
        return value;
    }

    private static DateTimeOffset FromUnixMilliseconds(long value)
    {
        try { return DateTimeOffset.FromUnixTimeMilliseconds(value); }
        catch (ArgumentOutOfRangeException ex) { throw new InvalidDataException("Authorization timestamp is out of range.", ex); }
    }

    private static bool IsLowercaseSha256(string value) =>
        value is { Length: 64 } && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    private static bool IsSafeKeyId(string value) =>
        !string.IsNullOrWhiteSpace(value) && value.Length <= 128 &&
        value.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '_' or '-');
}
