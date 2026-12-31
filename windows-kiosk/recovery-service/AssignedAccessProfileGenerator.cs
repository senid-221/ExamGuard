using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Inputs for generating an Assigned Access single-app Edge profile.
/// The account SID is retained as a separate binding for the caller's
/// transaction/evidence checks; Windows XML itself addresses the account name.
/// </summary>
public sealed record AssignedAccessProfileRequest(
    Guid ProfileId,
    string AccountName,
    string AccountSid,
    string EdgeExecutablePath,
    Uri ExamUri,
    int WindowsBuild,
    string EditionId);

/// <summary>
/// Generates a deterministic, single-app Microsoft Edge Assigned Access XML
/// document for supported Windows 11 Education/Enterprise devices.
/// This class only creates and validates XML. It never writes Windows policy.
/// </summary>
public static class AssignedAccessProfileGenerator
{
    public const int MinimumSupportedBuild = 22000;
    private static readonly XNamespace AssignedAccess =
        "http://schemas.microsoft.com/AssignedAccess/2017/config";
    private static readonly XNamespace V4 =
        "http://schemas.microsoft.com/AssignedAccess/2021/config";

    public static string Generate(AssignedAccessProfileRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        Validate(request);

        var root = new XElement(AssignedAccess + "AssignedAccessConfiguration",
            new XAttribute(XNamespace.Xmlns + "v4", V4),
            new XElement(AssignedAccess + "Profiles",
                new XElement(AssignedAccess + "Profile",
                    new XAttribute("Id", request.ProfileId.ToString("B").ToUpperInvariant()),
                    new XElement(AssignedAccess + "KioskModeApp",
                        new XAttribute(V4 + "ClassicAppPath", request.EdgeExecutablePath),
                        new XAttribute(V4 + "ClassicAppArguments",
                            $"--kiosk {request.ExamUri.AbsoluteUri} --edge-kiosk-type=fullscreen --no-first-run")))),
            new XElement(AssignedAccess + "Configs",
                new XElement(AssignedAccess + "Config",
                    new XElement(AssignedAccess + "Account", request.AccountName),
                    new XElement(AssignedAccess + "DefaultProfile",
                        new XAttribute("Id", request.ProfileId.ToString("B").ToUpperInvariant())))));

        var document = new XDocument(new XDeclaration("1.0", "utf-8", null), root);
        return document.ToString(SaveOptions.DisableFormatting);
    }

    public static void Validate(AssignedAccessProfileRequest request)
    {
        if (request.ProfileId == Guid.Empty)
            throw new InvalidDataException("Assigned Access profile ID must be a non-empty GUID.");

        if (request.WindowsBuild < MinimumSupportedBuild)
            throw new PlatformNotSupportedException(
                $"Native ExamGuard Assigned Access profile generation requires Windows build {MinimumSupportedBuild} or later.");

        if (request.EditionId is not ("Education" or "Enterprise"))
            throw new PlatformNotSupportedException(
                "Native ExamGuard Assigned Access is limited to verified Windows Education and Enterprise editions.");

        if (string.IsNullOrWhiteSpace(request.AccountName) ||
            request.AccountName.Length > 128 ||
            !Regex.IsMatch(request.AccountName, @"^[A-Za-z0-9._\\-]+$", RegexOptions.CultureInvariant))
            throw new InvalidDataException("Assigned Access account name is invalid.");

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
              request.EdgeExecutablePath.StartsWith(@"%ProgramFiles(x86)%\", StringComparison.OrdinalIgnoreCase) ||
              request.EdgeExecutablePath.StartsWith(@"%ProgramFiles%\", StringComparison.OrdinalIgnoreCase)))
            throw new InvalidDataException("Assigned Access Edge executable path is not an approved absolute Edge path.");

        if (request.ExamUri is null ||
            !request.ExamUri.IsAbsoluteUri ||
            request.ExamUri.Scheme != Uri.UriSchemeHttps ||
            string.IsNullOrWhiteSpace(request.ExamUri.Host) ||
            !string.IsNullOrEmpty(request.ExamUri.UserInfo))
            throw new InvalidDataException("Exam URL must be an absolute HTTPS URL without embedded credentials.");
    }
}
