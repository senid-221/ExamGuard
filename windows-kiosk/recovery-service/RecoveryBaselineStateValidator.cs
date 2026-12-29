using System.Text.Json;
using System.Xml;
using System.Xml.Linq;

namespace ExamGuard.RecoveryService;

public static class RecoveryBaselineStateValidator
{
    public static void Validate(string adapterId, JsonElement originalState)
    {
        if (originalState.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException($"Baseline state for {adapterId} must be an object.");

        switch (adapterId)
        {
            case "AssignedAccess": ValidateAssignedAccess(originalState); break;
            case "KeyboardFilter": ValidateKeyboardFilter(originalState); break;
            default: throw new InvalidDataException($"Unsupported baseline adapter '{adapterId}'.");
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
            var xml = profile.GetString()!;
            if (xml.Length > 1_048_576)
                throw new InvalidDataException("Assigned Access profile XML exceeds the 1 MiB safety limit.");

            try
            {
                var settings = new XmlReaderSettings
                {
                    DtdProcessing = DtdProcessing.Prohibit,
                    XmlResolver = null,
                    IgnoreComments = false,
                    IgnoreWhitespace = true,
                    MaxCharactersInDocument = 1_048_576
                };
                using var reader = XmlReader.Create(new StringReader(xml), settings);
                var document = XDocument.Load(reader, LoadOptions.None);
                if (document.Root?.Name.LocalName != "AssignedAccessConfiguration" ||
                    !document.Root.Name.NamespaceName.StartsWith("http://schemas.microsoft.com/AssignedAccess/", StringComparison.Ordinal))
                    throw new InvalidDataException("Assigned Access XML has an unexpected root element or namespace.");
            }
            catch (XmlException ex)
            {
                throw new InvalidDataException("Assigned Access profile XML is malformed or unsafe.", ex);
            }
        }
        else if (profile.ValueKind != JsonValueKind.Null)
            throw new InvalidDataException("An unconfigured Assigned Access baseline must store profileXml as null.");
    }

    private static void ValidateKeyboardFilter(JsonElement state)
    {
        EnsureOnly(state, "featureEnabled", "rules", "settings");
        if (!state.TryGetProperty("featureEnabled", out var enabled) ||
            enabled.ValueKind is not (JsonValueKind.True or JsonValueKind.False) ||
            !state.TryGetProperty("rules", out var rules) ||
            rules.ValueKind != JsonValueKind.Array || rules.GetArrayLength() > 512)
            throw new InvalidDataException("Keyboard Filter baseline requires a boolean featureEnabled value and a bounded rules array.");

        var seenKeys = new HashSet<string>(StringComparer.Ordinal);
        foreach (var rule in rules.EnumerateArray())
        {
            if (rule.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException("Keyboard Filter rules must be structured data objects.");
            EnsureOnly(rule, "key", "action", "originalValue");
            if (!rule.TryGetProperty("key", out var key) || key.ValueKind != JsonValueKind.String ||
                string.IsNullOrWhiteSpace(key.GetString()) || key.GetString()!.Length > 128 ||
                !seenKeys.Add(key.GetString()!) ||
                !rule.TryGetProperty("action", out var action) || action.ValueKind != JsonValueKind.String ||
                action.GetString() != "Enabled" ||
                !rule.TryGetProperty("originalValue", out var original) ||
                original.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                throw new InvalidDataException("Keyboard Filter rule must have a unique key, Enabled action, and boolean originalValue.");
        }

        // Older signed snapshots remain readable for recovery compatibility.
        // Every newly captured baseline includes the full global-settings object.
        if (state.TryGetProperty("settings", out var settings))
        {
            if (settings.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException("Keyboard Filter global settings must be an object.");
            EnsureOnly(settings, "DisableKeyboardFilterForAdministrators", "ForceOffAccessibility", "BreakoutKeyScanCode");
            foreach (var name in new[] { "DisableKeyboardFilterForAdministrators", "ForceOffAccessibility" })
            {
                if (!settings.TryGetProperty(name, out var value) ||
                    value.ValueKind != JsonValueKind.String ||
                    value.GetString() is not ("true" or "false"))
                    throw new InvalidDataException($"Keyboard Filter global setting '{name}' must be the string true or false.");
            }
            if (!settings.TryGetProperty("BreakoutKeyScanCode", out var breakout) ||
                breakout.ValueKind != JsonValueKind.String ||
                !ushort.TryParse(breakout.GetString(), System.Globalization.NumberStyles.None,
                    System.Globalization.CultureInfo.InvariantCulture, out _))
                throw new InvalidDataException("Keyboard Filter breakout scan code must be a decimal UInt16 string.");
        }
    }

    private static void EnsureOnly(JsonElement element, params string[] allowed)
    {
        var permitted = new HashSet<string>(allowed, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in element.EnumerateObject())
            if (!permitted.Contains(property.Name) || !seen.Add(property.Name))
                throw new InvalidDataException($"Unknown or duplicate baseline property '{property.Name}'.");
    }
}
