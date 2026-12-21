using System.Text.Json;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Validates the exact, data-only baseline shapes accepted by the Windows
/// restore pipeline. This does not apply policy and does not interpret values
/// as commands.
/// </summary>
public static class RecoveryBaselineStateValidator
{
    public static void Validate(string adapterId, JsonElement originalState)
    {
        if (originalState.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException($"Baseline state for {adapterId} must be an object.");

        switch (adapterId)
        {
            case "AssignedAccess":
                ValidateAssignedAccess(originalState);
                break;
            case "KeyboardFilter":
                ValidateKeyboardFilter(originalState);
                break;
            default:
                throw new InvalidDataException($"Unsupported baseline adapter '{adapterId}'.");
        }
    }

    private static void ValidateAssignedAccess(JsonElement state)
    {
        EnsureOnly(state, "wasConfigured", "profileXml");
        if (!state.TryGetProperty("wasConfigured", out var configured) ||
            configured.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
            !state.TryGetProperty("profileXml", out var profile))
            throw new InvalidDataException("Assigned Access baseline requires wasConfigured and profileXml.");

        if (configured.GetBoolean())
        {
            if (profile.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(profile.GetString()))
                throw new InvalidDataException("A configured Assigned Access baseline must contain its original profile XML.");
            if (profile.GetString()!.Length > 1_048_576)
                throw new InvalidDataException("Assigned Access profile XML exceeds the 1 MiB safety limit.");
        }
        else if (profile.ValueKind != JsonValueKind.Null)
        {
            throw new InvalidDataException("An unconfigured Assigned Access baseline must store profileXml as null.");
        }
    }

    private static void ValidateKeyboardFilter(JsonElement state)
    {
        EnsureOnly(state, "featureEnabled", "rules");
        if (!state.TryGetProperty("featureEnabled", out var enabled) ||
            enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
            !state.TryGetProperty("rules", out var rules) ||
            rules.ValueKind != JsonValueKind.Array ||
            rules.GetArrayLength() > 512)
            throw new InvalidDataException("Keyboard Filter baseline requires a boolean featureEnabled value and a bounded rules array.");

        foreach (var rule in rules.EnumerateArray())
        {
            if (rule.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException("Keyboard Filter rules must be structured data objects.");
            EnsureOnly(rule, "key", "action", "originalValue");
            if (!rule.TryGetProperty("key", out var key) || key.ValueKind != JsonValueKind.String ||
                string.IsNullOrWhiteSpace(key.GetString()) || key.GetString()!.Length > 128 ||
                !rule.TryGetProperty("action", out var action) || action.ValueKind != JsonValueKind.String ||
                string.IsNullOrWhiteSpace(action.GetString()) || action.GetString()!.Length > 64 ||
                !rule.TryGetProperty("originalValue", out var original) ||
                original.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)
                throw new InvalidDataException("Keyboard Filter rule is missing a bounded key, action, or originalValue.");
        }
    }

    private static void EnsureOnly(JsonElement element, params string[] allowed)
    {
        var permitted = new HashSet<string>(allowed, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in element.EnumerateObject())
        {
            if (!permitted.Contains(property.Name) || !seen.Add(property.Name))
                throw new InvalidDataException($"Unknown or duplicate baseline property '{property.Name}'.");
        }
    }
}
