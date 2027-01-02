using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class FileLockdownActivationPolicySourceTests
{
    private static readonly string ManifestSha256 = new string('a', 64);
    private static readonly string ProfileSha256 = new string('d', 64);
    private const string Xml = "<AssignedAccessConfiguration><Profiles><Profile Id=\"{11111111-1111-1111-1111-111111111111}\"/></Profiles></AssignedAccessConfiguration>";

    [Fact]
    public async Task LoadsPayloadBoundToManifestAndProfile()
    {
        var root = NewRoot();
        try
        {
            WritePayload(root, ManifestSha256, ProfileSha256, Xml, rules: 1);
            var source = new FileLockdownActivationPolicySource(root);

            var payload = await source.LoadAsync(ManifestSha256, default);

            Assert.Equal(Xml, payload.AssignedAccessProfileXml);
            Assert.Single(payload.KeyboardFilterRules);
            Assert.Equal(ProfileSha256, payload.ProfileSha256);
            Assert.Equal(ManifestSha256, payload.ManifestSha256);
            Assert.True(payload.VerifySelf());
            Assert.True(payload.VerifyBindings(ProfileSha256, ManifestSha256));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task RejectsPayloadBoundToAnotherManifest()
    {
        var root = NewRoot();
        try
        {
            WritePayload(root, new string('e', 64), ProfileSha256, Xml, rules: 1);
            var source = new FileLockdownActivationPolicySource(root);

            await Assert.ThrowsAsync<InvalidDataException>(
                () => source.LoadAsync(ManifestSha256, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task RejectsMissingProfileDigestBinding()
    {
        var root = NewRoot();
        try
        {
            var path = Path.Combine(root, ManifestSha256 + ".json");
            await File.WriteAllTextAsync(path, JsonSerializer.Serialize(new
            {
                AssignedAccessProfileXml = Xml,
                KeyboardFilterRules = new[] { new { key = "Predefined:14", enabled = false } }
            }));
            var source = new FileLockdownActivationPolicySource(root);

            await Assert.ThrowsAsync<InvalidDataException>(
                () => source.LoadAsync(ManifestSha256, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    [Fact]
    public async Task RejectsInvalidProfileDigestBinding()
    {
        var root = NewRoot();
        try
        {
            WritePayload(root, ManifestSha256, new string('z', 64), Xml, rules: 1);
            var source = new FileLockdownActivationPolicySource(root);

            await Assert.ThrowsAsync<InvalidDataException>(
                () => source.LoadAsync(ManifestSha256, default));
        }
        finally
        {
            TryDelete(root);
        }
    }

    private static void WritePayload(string root, string manifestSha, string profileSha, string xml, int rules)
    {
        Directory.CreateDirectory(root);
        var payload = new
        {
            AssignedAccessProfileXml = xml,
            KeyboardFilterRules = Enumerable.Range(0, rules)
                .Select(index => new { key = "Predefined:" + (14 + index), enabled = index % 2 == 0 })
                .ToArray(),
            ProfileSha256 = profileSha,
            ManifestSha256 = manifestSha
        };
        File.WriteAllText(Path.Combine(root, manifestSha + ".json"), JsonSerializer.Serialize(payload));
    }

    private static string NewRoot()
    {
        var root = Path.Combine(Path.GetTempPath(), "eg-policy-source-test-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        return root;
    }

    private static void TryDelete(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, recursive: true); } catch { }
    }
}