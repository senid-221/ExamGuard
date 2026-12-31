using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Inputs for generating an Assigned Access single-app Edge profile.
/// AccountSid is kept as a separate identity binding for the activation
/// transaction; Assigned Access XML identifies the account by its local name.
/// </summary>
public sealed record AssignedAccessProfileRequest(
    Guid ProfileId,
    string AccountName,
    string AccountSid,
    string EdgeExecutablePath,
    Uri ExamUri,
    int WindowsBuild,
    int WindowsBuildRevision,
    string EditionId,
    int EdgeMajorVersion);

/// <summary>
/// Generates a deterministic single-app Microsoft Edge Assigned Access XML
/// document. This class only creates and validates XML; it never writes policy.
/// Windows 10 2004+ and Windows 11 are supported when the installed Edge
/// version meets Microsoft's Assigned Access kiosk-mode baseline.
/// </summary>
public static class AssignedAccessProfileGenerator
{
    // Windows 10 2004 (19041) is the minimum supported baseline here.
    // Windows 10 1909 and earlier are intentionally excluded because their
    // servicing and Edge kiosk prerequisites need separate legacy validation.
    public const int MinimumSupportedBuild = 19041;
    public const int MinimumEdgeMajorVersion = 90;
    public const int MinimumWindows10Revision = 867;

    private static readonly XNamespace AssignedAccess =
        "http://schemas.microsoft.com/AssignedAccess/2017/config";
    private static readonly XNamespace V4 =
        "http://schemas.microsoft.com/AssignedAccess/2021/config";

    private static readonly HashSet<string> SupportedEditions = new(StringComparer.OrdinalIgnoreCase)
    {
        "Pro", "Professional", "ProfessionalEducation",
        "Enterprise", "EnterpriseS", "Education",
        "IoTEnterprise", "IoTEnterpriseS"
    };

    public static string Generate(AssignedAccessProfileRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        Validate(request);

        var accountName = NormalizeAccountName(request.AccountName);
        var profileId = request.ProfileId.ToString("B").ToUpperInvariant();

        var root = new XElement(AssignedAccess + "AssignedAccessConfiguration",
            new XAttribute(XNamespace.Xmlns + "v4", V4),
            new XElement(AssignedAccess + "Profiles",
                new XElement(AssignedAccess + "Profile",
                    new XAttribute("Id", profileId),
                    new XElement(AssignedAccess + "KioskModeApp",
                        new XAttribute(V4 + "ClassicAppPath", request.EdgeExecutablePath),
                        new XAttribute(V4 + "ClassicAppArguments",
                            $"--kiosk {request.ExamUri.AbsoluteUri} --edge-kiosk-type=fullscreen --no-first-run")))),
            new XElement(AssignedAccess + "Configs",
                new XElement(AssignedAccess + "Config",
                    new XElement(AssignedAccess + "Account", accountName),
                    new XElement(AssignedAccess + "DefaultProfile",
                        new XAttribute("Id", profileId)))));

        var document = new XDocument(new XDeclaration("1.0", "utf-8", null), root);
        return document.ToString(SaveOptions.DisableFormatting);
    }

    public static void Validate(AssignedAccessProfileRequest request)
    {
        if (request.ProfileId == Guid.Empty)
            throw new InvalidDataException("Assigned Access profile ID must be a non-empty GUID.");

        if (request.WindowsBuild < MinimumSupportedBuild)
            throw new PlatformNotSupportedException(
                $"Native Edge Assigned Access requires Windows build {MinimumSupportedBuild} (Windows 10 2004) or later.");

        if (request.WindowsBuild < 22000 && request.WindowsBuildRevision < MinimumWindows10Revision)
            throw new PlatformNotSupportedException(
                $"Windows 10 requires servicing revision {MinimumWindows10Revision} or later for the supported Edge kiosk baseline.");

        if (string.IsNullOrWhiteSpace(request.EditionId) ||
            !SupportedEditions.Contains(request.EditionId.Trim()))
            throw new PlatformNotSupportedException(
                "This Windows edition is not listed as supporting Assigned Access kiosk mode.");

        if (request.EdgeMajorVersion < MinimumEdgeMajorVersion)
            throw new PlatformNotSupportedException(
                $"Microsoft Edge kiosk mode requires Edge {MinimumEdgeMajorVersion} or later.");

        if (string.IsNullOrWhiteSpace(request.AccountName) ||
            request.AccountName.Length > 66 ||
            !Regex.IsMatch(request.AccountName, @"^(?:\.\\)?[A-Za-z0-9._-]{1,64}$", RegexOptions.CultureInvariant))
            throw new InvalidDataException("Assigned Access local account name is invalid.");

        if (!Regex.IsMatch(request.AccountSid ?? string.Empty,
                @"^S-1-5-21-(?:[0-9]{1,10}-){2}[0-9]{1,10}-[0-9]{1,10}$",
                RegexOptions.CultureInvariant))
            throw new InvalidDataException("Assigned Access account SID is invalid.");

        if (string.IsNullOrWhiteSpace(request.EdgeExecutablePath) ||
            request.EdgeExecutablePath.Length > 512 ||
            request.EdgeExecutablePath.Any(char.IsControl) ||
            request.EdgeExecutablePath.Contains('"') ||
            !request.EdgeExecutablePath.EndsWith(@"\msedge.exe", StringComparison.OrdinalIgnoreCase) ||
            !(Regex.IsMatch(request.EdgeExecutablePath, @"^[A-Za-z]:\\", RegexOptions.CultureInvariant) ||
              request.EdgeExecutablePath.StartsWith(@"%ProgramFiles(x86)%\\", StringComparison.OrdinalIgnoreCase) ||
              request.EdgeExecutablePath.StartsWith(@"%ProgramFiles%\\", StringComparison.OrdinalIgnoreCase)))
            throw new InvalidDataException("Assigned Access Edge executable path is not an approved absolute Edge path.");

        if (request.ExamUri is null ||
            !request.ExamUri.IsAbsoluteUri ||
            request.ExamUri.Scheme != Uri.UriSchemeHttps ||
            string.IsNullOrWhiteSpace(request.ExamUri.Host) ||
            !string.IsNullOrEmpty(request.ExamUri.UserInfo))
            throw new InvalidDataException("Exam URL must be an absolute HTTPS URL without embedded credentials.");
    }

    private static string NormalizeAccountName(string accountName) =>
        accountName.StartsWith(@".\\", StringComparison.Ordinal)
            ? accountName[2..]
            : accountName;
}
