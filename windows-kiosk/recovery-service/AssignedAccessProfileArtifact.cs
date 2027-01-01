using System.Security.Principal;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Resolves a local Windows account name to its authoritative machine-local SID.
/// This is read-only and never creates, renames, or modifies Windows accounts.
/// </summary>
public interface ILocalWindowsAccountIdentityResolver
{
    string ResolveLocalAccountSid(string accountName);
}

public sealed class WindowsLocalAccountIdentityResolver : ILocalWindowsAccountIdentityResolver
{
    public string ResolveLocalAccountSid(string accountName)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("Local Windows account resolution is Windows-only.");

        var normalized = NormalizeLocalAccountName(accountName);
        if (string.IsNullOrWhiteSpace(normalized) ||
            normalized.Length > 64 ||
            normalized is "." or ".." ||
            normalized.EndsWith(".", StringComparison.Ordinal) ||
            normalized.Any(c => !(char.IsAsciiLetterOrDigit(c) || c is '.' or '_' or '-')))
            throw new InvalidDataException("Local Windows account name is invalid.");

        try
        {
            var account = new NTAccount(Environment.MachineName, normalized);
            var sid = (SecurityIdentifier)account.Translate(typeof(SecurityIdentifier));
            if (!sid.IsAccountSid())
                throw new InvalidDataException("Resolved identity is not a Windows account SID.");
            return sid.Value;
        }
        catch (IdentityNotMappedException ex)
        {
            throw new InvalidDataException("The requested local Windows account does not exist.", ex);
        }
    }

    internal static string NormalizeLocalAccountName(string accountName) =>
        accountName.StartsWith(@".\", StringComparison.Ordinal)
            ? accountName[2..]
            : accountName;
}

/// <summary>
/// A validated, in-memory Assigned Access profile bound to the actual local
/// Windows account SID. It is an artifact only: it is not installed or applied.
/// </summary>
public sealed record AssignedAccessProfileArtifact(
    Guid ProfileId,
    string AccountName,
    string AccountSid,
    string EdgeExecutablePath,
    string ExamUrl,
    string ProfileXml,
    string ProfileSha256);

public sealed class AssignedAccessProfileArtifactFactory
{
    private const int MaximumProfileXmlCharacters = 1_048_576;
    private readonly ILocalWindowsAccountIdentityResolver _identityResolver;

    public AssignedAccessProfileArtifactFactory(ILocalWindowsAccountIdentityResolver identityResolver)
    {
        _identityResolver = identityResolver ?? throw new ArgumentNullException(nameof(identityResolver));
    }

    public AssignedAccessProfileArtifact Create(AssignedAccessProfileRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        AssignedAccessProfileGenerator.Validate(request);

        var resolvedSid = _identityResolver.ResolveLocalAccountSid(request.AccountName);
        if (!string.Equals(resolvedSid, request.AccountSid, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException(
                "Assigned Access account name does not resolve to the SID authorized for this exam session.");

        var xml = AssignedAccessProfileGenerator.Generate(request);
        if (xml.Length is < 2 or > MaximumProfileXmlCharacters)
            throw new InvalidDataException("Generated Assigned Access profile size is invalid.");

        var artifact = new AssignedAccessProfileArtifact(
            request.ProfileId,
            WindowsLocalAccountIdentityResolver.NormalizeLocalAccountName(request.AccountName),
            resolvedSid,
            request.EdgeExecutablePath,
            request.ExamUri.AbsoluteUri,
            xml,
            string.Empty);
        return artifact with { ProfileSha256 = ComputeDigest(artifact) };
    }

    public static bool VerifyIntegrity(AssignedAccessProfileArtifact artifact)
    {
        ArgumentNullException.ThrowIfNull(artifact);
        if (artifact.ProfileId == Guid.Empty ||
            string.IsNullOrWhiteSpace(artifact.AccountName) ||
            string.IsNullOrWhiteSpace(artifact.AccountSid) ||
            string.IsNullOrWhiteSpace(artifact.EdgeExecutablePath) ||
            string.IsNullOrWhiteSpace(artifact.ExamUrl) ||
            string.IsNullOrWhiteSpace(artifact.ProfileXml) ||
            artifact.ProfileXml.Length > MaximumProfileXmlCharacters ||
            artifact.ProfileSha256 is not { Length: 64 })
            return false;

        try
        {
            var expected = Convert.FromHexString(artifact.ProfileSha256);
            var actual = Convert.FromHexString(ComputeDigest(artifact));
            return expected.Length == actual.Length &&
                CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (FormatException)
        {
            return false;
        }
    }

    // Bind all security-relevant metadata as well as the XML into one digest.
    internal static string ComputeDigest(AssignedAccessProfileArtifact artifact)
    {
        var canonical = JsonSerializer.Serialize(new
        {
            artifact.ProfileId,
            artifact.AccountName,
            artifact.AccountSid,
            artifact.EdgeExecutablePath,
            artifact.ExamUrl,
            artifact.ProfileXml
        });
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)))
            .ToLowerInvariant();
    }
}

