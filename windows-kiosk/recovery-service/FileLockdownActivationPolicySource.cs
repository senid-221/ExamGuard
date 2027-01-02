using System.Text.Json;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Loads the concrete lockdown payload from protected storage, keyed by the
/// manifest SHA-256. The provisioning step writes the bound payload for an
/// authorized manifest; the adapter then applies it and verifies provider
/// read-back. Missing, unreadable, or malformed payloads fail closed (throw),
/// so activation cannot proceed without a fully provisioned, bound payload.
///
/// Closing the remaining gate item (signed digest binding of the payload into
/// the signed manifest) means verifying the payload digest against the signed
/// manifest rather than the filename; until then this source reads the
/// manifest-keyed artifact from a LocalSystem-only directory.
/// </summary>
public sealed class FileLockdownActivationPolicySource : ILockdownActivationPolicySource
{
    private const int MaxPayloadBytes = 1_100_000;
    private readonly string _root;

    public FileLockdownActivationPolicySource(string? root = null)
    {
        _root = string.IsNullOrWhiteSpace(root)
            ? Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                "ExamGuard", "ActivationPolicies")
            : root;
    }

    public Task<LockdownActivationPolicyPayload> LoadAsync(
        string expectedPolicySha256,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(expectedPolicySha256) || expectedPolicySha256.Length != 64)
            throw new InvalidDataException("Expected policy SHA-256 is invalid.");

        var path = Path.Combine(_root, expectedPolicySha256 + ".json");
        if (!File.Exists(path))
            throw new InvalidDataException("No provisioned policy payload is bound to this manifest.");

        var raw = File.ReadAllText(path);
        if (raw.Length > MaxPayloadBytes)
            throw new InvalidDataException("Provisioned policy payload exceeds the safety limit.");

        var dto = JsonSerializer.Deserialize<PolicyPayloadFile>(raw, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        }) ?? throw new InvalidDataException("Policy payload file is empty.");

        if (string.IsNullOrWhiteSpace(dto.AssignedAccessProfileXml))
            throw new InvalidDataException("Policy payload is missing the Assigned Access profile XML.");
        if (string.IsNullOrWhiteSpace(dto.ProfileSha256) || !IsSha256(dto.ProfileSha256))
            throw new InvalidDataException("Policy payload is missing a valid profile digest binding.");
        if (!string.Equals(dto.ManifestSha256, expectedPolicySha256, StringComparison.Ordinal))
            throw new InvalidDataException("Provisioned policy payload is not bound to this manifest digest.");

        var rules = (dto.KeyboardFilterRules ?? new List<KeyboardFilterRuleFile>())
            .Select(rule =>
            {
                if (string.IsNullOrWhiteSpace(rule.Key) || rule.Enabled is null)
                    throw new InvalidDataException("Policy payload contains an incomplete Keyboard Filter rule.");
                return new KeyboardFilterRule(rule.Key, rule.Enabled.Value);
            })
            .ToList();

        var payload = LockdownActivationPolicyPayload.CreateBound(
            dto.AssignedAccessProfileXml, rules, dto.ProfileSha256, dto.ManifestSha256!);
        if (!payload.VerifySelf())
            throw new InvalidDataException("Provisioned policy payload failed its self-consistency digest check.");
        return Task.FromResult(payload);
    }

    private static bool IsSha256(string value) =>
        value is { Length: 64 } && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    private sealed record KeyboardFilterRuleFile(string? Key, bool? Enabled);

    private sealed record PolicyPayloadFile(
        string? AssignedAccessProfileXml,
        List<KeyboardFilterRuleFile>? KeyboardFilterRules,
        string? ProfileSha256,
        string? ManifestSha256);
}