using System.Security.Cryptography;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

public sealed record VerifiedLockdownPolicyManifest(
    string PolicyId,
    string DisplayName,
    int MinimumBuild,
    int MaximumBuild,
    bool AssignedAccessEnabled,
    string AssignedAccessMode,
    bool KeyboardFilterEnabled,
    IReadOnlyList<string> SupportedEditions,
    IReadOnlyList<string> BlockedKeys,
    string Sha256);

/// <summary>
/// Validates an installed policy manifest against a separately provisioned digest.
/// This class is read-only: it never changes Windows policy or approves activation.
/// </summary>
public static class LockdownPolicyManifestValidator
{
    private const int MaximumManifestBytes = 64 * 1024;
    private static readonly HashSet<string> AllowedEditions = new(StringComparer.Ordinal)
    {
        "Education", "Enterprise", "IoTEnterprise", "IoTEnterpriseLTSC"
    };

    // Exact WEKF_PredefinedKey.Id values documented by Microsoft. This is a
    // manifest-validation allowlist only; it does not enable Keyboard Filter.
    // Keep Ctrl+Alt+Del, the Windows breakout key, and modifier-only rules out.
    // Every candidate still requires disposable-VM behavior and recovery tests
    // before any activation path may consume a policy containing these values.
    // Source: https://learn.microsoft.com/windows/configuration/keyboard-filter/predefined-key-combinations
    private static readonly HashSet<string> ReviewedKeyIdentifiers = new(StringComparer.Ordinal)
    {
        "Alt+F4",
        "Ctrl+F4",
        "Alt+Space",
        "Ctrl+Esc",
        "Alt+Tab",
        "Shift+Ctrl+Esc",
        "Win+E",
        "Win+R",
        "Win+Tab",
        "Win+D",
        "Win+M"
    };

    public static VerifiedLockdownPolicyManifest Validate(
        ReadOnlyMemory<byte> manifestBytes,
        string expectedPolicyId,
        string expectedSha256)
    {
        if (manifestBytes.Length is < 2 or > MaximumManifestBytes)
            throw new InvalidDataException("Lockdown policy manifest size is invalid.");
        if (string.IsNullOrWhiteSpace(expectedPolicyId) || expectedPolicyId.Length > 128 ||
            !IsSha256(expectedSha256))
            throw new InvalidDataException("Locally pinned policy identity or digest is invalid.");

        var actualDigest = Convert.ToHexString(SHA256.HashData(manifestBytes.Span)).ToLowerInvariant();
        var expectedBytes = Convert.FromHexString(expectedSha256);
        var actualBytes = Convert.FromHexString(actualDigest);
        if (!CryptographicOperations.FixedTimeEquals(actualBytes, expectedBytes))
            throw new CryptographicException("Installed lockdown policy manifest does not match its locally pinned SHA-256 digest.");

        using var document = JsonDocument.Parse(manifestBytes, new JsonDocumentOptions
        {
            AllowTrailingCommas = false,
            CommentHandling = JsonCommentHandling.Disallow,
            MaxDepth = 8
        });
        var root = document.RootElement;
        RequireObject(root, "manifest");
        RequireExactProperties(root, "schemaVersion", "policyId", "displayName", "platform", "components", "recovery");
        if (RequiredInt(root, "schemaVersion") != 1)
            throw new InvalidDataException("Lockdown policy manifest schema version is unsupported.");

        var policyId = RequiredString(root, "policyId", 128);
        if (!string.Equals(policyId, expectedPolicyId, StringComparison.Ordinal))
            throw new InvalidDataException("Manifest policy ID does not match the locally pinned policy ID.");
        var displayName = RequiredString(root, "displayName", 128);

        var platform = root.GetProperty("platform");
        RequireObject(platform, "platform");
        RequireExactProperties(platform, "family", "minimumBuild", "maximumBuild");
        if (RequiredString(platform, "family", 32) != "WindowsClient")
            throw new InvalidDataException("Lockdown policy platform is not WindowsClient.");
        var minimumBuild = RequiredPositiveInt(platform, "minimumBuild");
        var maximumBuild = RequiredPositiveInt(platform, "maximumBuild");
        if (maximumBuild < minimumBuild)
            throw new InvalidDataException("Lockdown policy build range is invalid.");

        var components = root.GetProperty("components");
        RequireObject(components, "components");
        RequireExactProperties(components, "assignedAccess", "keyboardFilter");

        var assigned = components.GetProperty("assignedAccess");
        RequireObject(assigned, "assignedAccess");
        RequireExactProperties(assigned, "enabled", "mode");
        var assignedEnabled = RequiredBoolean(assigned, "enabled");
        var assignedMode = RequiredString(assigned, "mode", 32);
        if (assignedMode is not ("SingleApp" or "None") ||
            (assignedEnabled && assignedMode != "SingleApp") ||
            (!assignedEnabled && assignedMode != "None"))
            throw new InvalidDataException("Assigned Access enabled/mode combination is invalid.");

        var keyboard = components.GetProperty("keyboardFilter");
        RequireObject(keyboard, "keyboardFilter");
        RequireExactProperties(keyboard, "enabled", "supportedEditions", "blockedKeys");
        var keyboardEnabled = RequiredBoolean(keyboard, "enabled");
        var editions = ReadUniqueStringArray(keyboard, "supportedEditions", 4, 32);
        if (editions.Any(value => !AllowedEditions.Contains(value)))
            throw new InvalidDataException("Keyboard Filter contains an unsupported Windows edition.");
        var blockedKeys = ReadUniqueStringArray(keyboard, "blockedKeys", 64, 64);
        if (blockedKeys.Any(value => !IsSafeKeyIdentifier(value)))
            throw new InvalidDataException("Keyboard Filter contains an invalid or unreviewed key identifier.");
        if (keyboardEnabled && editions.Count == 0)
            throw new InvalidDataException("Enabled Keyboard Filter requires explicit supported editions.");
        if (!keyboardEnabled && blockedKeys.Count != 0)
            throw new InvalidDataException("Disabled Keyboard Filter cannot declare blocked keys.");
        if (blockedKeys.Contains("Ctrl+Alt+Del", StringComparer.OrdinalIgnoreCase))
            throw new InvalidDataException("Ctrl+Alt+Del must remain available for recovery.");

        var recovery = root.GetProperty("recovery");
        RequireObject(recovery, "recovery");
        RequireExactProperties(recovery,
            "administratorExemptionRequired", "preserveBreakoutKeyFromBaseline",
            "blockCtrlAltDelete", "rollbackRequired", "postRebootReadbackRequired");
        if (!RequiredBoolean(recovery, "administratorExemptionRequired") ||
            !RequiredBoolean(recovery, "preserveBreakoutKeyFromBaseline") ||
            RequiredBoolean(recovery, "blockCtrlAltDelete") ||
            !RequiredBoolean(recovery, "rollbackRequired") ||
            !RequiredBoolean(recovery, "postRebootReadbackRequired"))
            throw new InvalidDataException("Lockdown policy violates mandatory recovery invariants.");

        return new VerifiedLockdownPolicyManifest(
            policyId, displayName, minimumBuild, maximumBuild,
            assignedEnabled, assignedMode, keyboardEnabled, editions, blockedKeys, actualDigest);
    }

    private static void RequireObject(JsonElement value, string name)
    {
        if (value.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException($"'{name}' must be an object.");
    }

    private static void RequireExactProperties(JsonElement value, params string[] names)
    {
        var expected = new HashSet<string>(names, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in value.EnumerateObject())
            if (!expected.Contains(property.Name) || !seen.Add(property.Name))
                throw new InvalidDataException("Manifest contains an unknown or duplicate property.");
        if (!seen.SetEquals(expected))
            throw new InvalidDataException("Manifest is missing a required property.");
    }

    private static string RequiredString(JsonElement parent, string name, int max)
    {
        var value = parent.GetProperty(name);
        if (value.ValueKind != JsonValueKind.String)
            throw new InvalidDataException($"'{name}' must be a string.");
        var result = value.GetString() ?? "";
        if (string.IsNullOrWhiteSpace(result) || result.Length > max ||
            result.Any(char.IsControl))
            throw new InvalidDataException($"'{name}' is empty or invalid.");
        return result;
    }

    private static int RequiredInt(JsonElement parent, string name)
    {
        var value = parent.GetProperty(name);
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var result))
            throw new InvalidDataException($"'{name}' must be an integer.");
        return result;
    }

    private static int RequiredPositiveInt(JsonElement parent, string name)
    {
        var value = RequiredInt(parent, name);
        if (value <= 0) throw new InvalidDataException($"'{name}' must be positive.");
        return value;
    }

    private static bool RequiredBoolean(JsonElement parent, string name)
    {
        var value = parent.GetProperty(name);
        if (value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            throw new InvalidDataException($"'{name}' must be a boolean.");
        return value.GetBoolean();
    }

    private static List<string> ReadUniqueStringArray(JsonElement parent, string name, int maxItems, int maxLength)
    {
        var value = parent.GetProperty(name);
        if (value.ValueKind != JsonValueKind.Array || value.GetArrayLength() > maxItems)
            throw new InvalidDataException($"'{name}' must be a bounded array.");
        var result = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in value.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.String)
                throw new InvalidDataException($"'{name}' entries must be strings.");
            var entry = item.GetString() ?? "";
            if (string.IsNullOrWhiteSpace(entry) || entry.Length > maxLength ||
                entry.Any(char.IsControl) || !seen.Add(entry))
                throw new InvalidDataException($"'{name}' contains an invalid or duplicate entry.");
            result.Add(entry);
        }
        return result;
    }

    private static bool IsSafeKeyIdentifier(string value) =>
        value.Length <= 64 && ReviewedKeyIdentifiers.Contains(value);

    private static bool IsSha256(string value) =>
        value is { Length: 64 } && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
}
