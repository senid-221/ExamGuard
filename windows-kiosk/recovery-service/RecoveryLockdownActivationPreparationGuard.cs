using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace ExamGuard.RecoveryService;

public sealed class RecoveryLockdownPreparedProfileBinding
{
    internal RecoveryLockdownPreparedProfileBinding(
        string transactionId, string deviceId, string sessionId, string attemptId,
        Guid profileId, string accountSid, string accountName, string edgeExecutablePath,
        string examUrl, string profileSha256, string baselineSha256, string profileXml)
    {
        TransactionId = transactionId;
        DeviceId = deviceId;
        SessionId = sessionId;
        AttemptId = attemptId;
        ProfileId = profileId;
        StudentSid = accountSid;
        AccountName = accountName;
        EdgeExecutablePath = edgeExecutablePath;
        ExamUrl = examUrl;
        ProfileSha256 = profileSha256;
        BaselineSha256 = baselineSha256;
        ProfileXml = profileXml;
    }

    public string TransactionId { get; }
    public string DeviceId { get; }
    public string SessionId { get; }
    public string AttemptId { get; }
    public Guid ProfileId { get; }
    public string StudentSid { get; }
    public string AccountName { get; }
    public string EdgeExecutablePath { get; }
    public string ExamUrl { get; }
    public string ProfileSha256 { get; }
    public string BaselineSha256 { get; }
    public string ProfileXml { get; }
}

/// <summary>
/// Final read-only gate before a future activation executor may consume an
/// Assigned Access profile. It binds the generated XML to the authorized
/// student SID, exam URL, immutable transaction intent, and live deadlines.
/// It does not write the journal or change Windows configuration.
/// </summary>
public static class RecoveryLockdownActivationPreparationGuard
{
    private static readonly XNamespace AssignedAccess =
        "http://schemas.microsoft.com/AssignedAccess/2017/config";
    private static readonly XNamespace V4 =
        "http://schemas.microsoft.com/AssignedAccess/2021/config";

    public static RecoveryLockdownPreparedProfileBinding Validate(
        AssignedAccessProfileArtifact artifact,
        string expectedStudentSid,
        Uri expectedExamUrl,
        RecoveryLockdownActivationIntent intent,
        DateTimeOffset nowUtc)
    {
        ArgumentNullException.ThrowIfNull(artifact);
        ArgumentNullException.ThrowIfNull(expectedExamUrl);
        ArgumentNullException.ThrowIfNull(intent);

        if (!AssignedAccessProfileArtifactFactory.VerifyIntegrity(artifact))
            throw new InvalidDataException("Assigned Access profile artifact failed its integrity check.");

        if (string.IsNullOrWhiteSpace(expectedStudentSid) ||
            !Regex.IsMatch(expectedStudentSid,
                @"^S-1-5-21-(?:[0-9]{1,10}-){2}[0-9]{1,10}-[0-9]{1,10}$",
                RegexOptions.CultureInvariant) ||
            !string.Equals(artifact.AccountSid, expectedStudentSid, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Assigned Access profile is not bound to the authorized student SID.");

        if (!expectedExamUrl.IsAbsoluteUri || expectedExamUrl.Scheme != Uri.UriSchemeHttps ||
            !string.IsNullOrEmpty(expectedExamUrl.UserInfo) ||
            !Uri.TryCreate(artifact.ExamUrl, UriKind.Absolute, out var artifactUrl) ||
            !Uri.Compare(artifactUrl, expectedExamUrl, UriComponents.AbsoluteUri,
                UriFormat.SafeUnescaped, StringComparison.Ordinal).Equals(0))
            throw new InvalidDataException("Assigned Access profile exam URL does not match the authorized exam URL.");

        ValidateIntent(intent, nowUtc);

        XDocument document;
        try
        {
            document = XDocument.Parse(artifact.ProfileXml, LoadOptions.None);
        }
        catch (Exception ex) when (ex is System.Xml.XmlException or ArgumentException)
        {
            throw new InvalidDataException("Assigned Access profile XML is malformed.", ex);
        }

        var root = document.Root;
        if (root?.Name != AssignedAccess + "AssignedAccessConfiguration")
            throw new InvalidDataException("Assigned Access profile has an unexpected root element.");

        var profiles = root.Element(AssignedAccess + "Profiles")?
            .Elements(AssignedAccess + "Profile").ToArray() ?? [];
        if (profiles.Length != 1 ||
            !Guid.TryParse((string?)profiles[0].Attribute("Id"), out var xmlProfileId) ||
            xmlProfileId != artifact.ProfileId)
            throw new InvalidDataException("Assigned Access profile ID or profile count is invalid.");

        var kioskApp = profiles[0].Element(AssignedAccess + "KioskModeApp");
        var edgePath = (string?)kioskApp?.Attribute(V4 + "ClassicAppPath");
        var arguments = (string?)kioskApp?.Attribute(V4 + "ClassicAppArguments");
        // Match the complete generated argument string. A substring check would
        // accept a URL-prefix collision (for example, the authorized URL followed
        // by an attacker-controlled suffix) or extra, unreviewed Edge switches.
        var expectedArguments =
            $"--kiosk {expectedExamUrl.AbsoluteUri} --edge-kiosk-type=fullscreen --no-first-run";
        if (!string.Equals(edgePath, artifact.EdgeExecutablePath, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals(arguments, expectedArguments, StringComparison.Ordinal))
            throw new InvalidDataException("Assigned Access XML does not exactly match the authorized full-screen Edge launch.");

        var accounts = root.Element(AssignedAccess + "Configs")?
            .Elements(AssignedAccess + "Config")
            .Select(config => (string?)config.Element(AssignedAccess + "Account"))
            .ToArray() ?? [];
        if (accounts.Length != 1 ||
            !string.Equals(accounts[0], artifact.AccountName, StringComparison.Ordinal))
            throw new InvalidDataException("Assigned Access XML account does not match the SID-bound profile artifact.");

        return new RecoveryLockdownPreparedProfileBinding(
            intent.TransactionId,
            intent.DeviceId,
            intent.SessionId,
            intent.AttemptId,
            artifact.ProfileId,
            expectedStudentSid,
            artifact.AccountName,
            artifact.EdgeExecutablePath,
            expectedExamUrl.AbsoluteUri,
            artifact.ProfileSha256,
            intent.BaselineSha256,
            artifact.ProfileXml);
    }

    private static void ValidateIntent(RecoveryLockdownActivationIntent intent, DateTimeOffset nowUtc)
    {
        var now = nowUtc.ToUniversalTime();
        if (intent.SchemaVersion != 1 ||
            !Guid.TryParse(intent.TransactionId, out _) ||
            !Guid.TryParse(intent.DeviceId, out _) ||
            !Guid.TryParse(intent.SessionId, out _) ||
            !Guid.TryParse(intent.AttemptId, out _) ||
            string.IsNullOrWhiteSpace(intent.PolicyId) ||
            !IsSha256(intent.PolicySha256) ||
            !IsSha256(intent.BaselineSha256) ||
            !IsSha256(intent.AuthorizationSha256) ||
            intent.AuthorizationIssuedAtUtc.Offset != TimeSpan.Zero ||
            intent.AuthorizationDeadlineUtc.Offset != TimeSpan.Zero ||
            intent.AcceptedLeaseDeadlineUtc.Offset != TimeSpan.Zero ||
            intent.RecordedAtUtc.Offset != TimeSpan.Zero ||
            intent.AuthorizationDeadlineUtc <= now ||
            intent.AcceptedLeaseDeadlineUtc <= now ||
            intent.AuthorizationDeadlineUtc > intent.AcceptedLeaseDeadlineUtc ||
            intent.RecordedAtUtc < intent.AuthorizationIssuedAtUtc ||
            intent.RecordedAtUtc >= intent.AuthorizationDeadlineUtc)
            throw new InvalidDataException("Activation intent is invalid, expired, or no longer authorized.");
    }

    private static bool IsSha256(string? value)
    {
        if (value is not { Length: 64 }) return false;
        try { return Convert.FromHexString(value).Length == 32; }
        catch (FormatException) { return false; }
    }
}
