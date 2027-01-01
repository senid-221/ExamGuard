using System.Security.Cryptography;
using System.Text;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class LockdownPolicyManifestValidatorTests
{
    private const string PolicyId = "ExamGuard.KeyboardFilter.v1";

    [Fact]
    public void AcceptsManifestOnlyWhenDigestAndRecoveryInvariantsMatch()
    {
        var bytes = Encoding.UTF8.GetBytes(ValidManifest());
        var digest = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

        var result = LockdownPolicyManifestValidator.Validate(bytes, PolicyId, digest);

        Assert.Equal(PolicyId, result.PolicyId);
        Assert.Equal(digest, result.Sha256);
        Assert.True(result.KeyboardFilterEnabled);
        Assert.Equal(new[] { "Education", "Enterprise" }, result.SupportedEditions);
        Assert.Empty(result.BlockedKeys);
    }

    [Fact]
    public void RejectsChangedManifestBytesBeforeParsing()
    {
        var bytes = Encoding.UTF8.GetBytes(ValidManifest());
        var digest = new string('a', 64);

        Assert.Throws<CryptographicException>(() =>
            LockdownPolicyManifestValidator.Validate(bytes, PolicyId, digest));
    }

    [Fact]
    public void RejectsPolicyIdThatDoesNotMatchLocalPin()
    {
        var bytes = Encoding.UTF8.GetBytes(ValidManifest());
        var digest = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

        Assert.Throws<InvalidDataException>(() =>
            LockdownPolicyManifestValidator.Validate(bytes, "Other.Policy.v1", digest));
    }

    [Fact]
    public void RejectsDuplicateAndUnknownProperties()
    {
        var duplicate = ValidManifest().Replace("\"schemaVersion\":1,", "\"schemaVersion\":1,\"schemaVersion\":1,");
        AssertRejected(duplicate);

        var unknown = ValidManifest().Replace("\"schemaVersion\":1,", "\"schemaVersion\":1,\"unexpected\":true,");
        AssertRejected(unknown);
    }

    [Fact]
    public void RejectsUnsafeRecoveryInvariant()
    {
        AssertRejected(ValidManifest().Replace("\"blockCtrlAltDelete\":false", "\"blockCtrlAltDelete\":true"));
        AssertRejected(ValidManifest().Replace("\"administratorExemptionRequired\":true", "\"administratorExemptionRequired\":false"));
    }

    [Fact]
    public void AcceptsOnlyDocumentedReviewedPredefinedKeyIdentifiers()
    {
        var json = ValidManifest().Replace(
            "\"blockedKeys\":[]",
            "\"blockedKeys\":[\"Alt+Tab\",\"Alt+F4\",\"Shift+Ctrl+Esc\",\"Win+R\"]");
        var bytes = Encoding.UTF8.GetBytes(json);
        var digest = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

        var result = LockdownPolicyManifestValidator.Validate(bytes, PolicyId, digest);

        Assert.Equal(new[] { "Alt+Tab", "Alt+F4", "Shift+Ctrl+Esc", "Win+R" }, result.BlockedKeys);
    }

    [Fact]
    public void RejectsUnreviewedAndRecoveryCriticalKeyIdentifiers()
    {
        AssertRejected(ValidManifest().Replace("\"blockedKeys\":[]", "\"blockedKeys\":[\"Alt+Esc\"]"));
        AssertRejected(ValidManifest().Replace("\"blockedKeys\":[]", "\"blockedKeys\":[\"Ctrl+Alt+Del\"]"));
        AssertRejected(ValidManifest().Replace("\"blockedKeys\":[]", "\"blockedKeys\":[\"Windows\"]"));
        AssertRejected(ValidManifest().Replace("\"Education\",\"Enterprise\"", "\"Home\",\"Enterprise\""));
    }

    private static void AssertRejected(string json)
    {
        var bytes = Encoding.UTF8.GetBytes(json);
        var digest = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        Assert.Throws<InvalidDataException>(() =>
            LockdownPolicyManifestValidator.Validate(bytes, PolicyId, digest));
    }

    private static string ValidManifest() => """
    {
      "schemaVersion":1,
      "policyId":"ExamGuard.KeyboardFilter.v1",
      "displayName":"ExamGuard reviewed kiosk policy",
      "platform":{"family":"WindowsClient","minimumBuild":19045,"maximumBuild":30000},
      "components":{
        "assignedAccess":{"enabled":false,"mode":"None"},
        "keyboardFilter":{"enabled":true,"supportedEditions":["Education","Enterprise"],"blockedKeys":[]}
      },
      "recovery":{
        "administratorExemptionRequired":true,
        "preserveBreakoutKeyFromBaseline":true,
        "blockCtrlAltDelete":false,
        "rollbackRequired":true,
        "postRebootReadbackRequired":true
      }
    }
    """;
}
