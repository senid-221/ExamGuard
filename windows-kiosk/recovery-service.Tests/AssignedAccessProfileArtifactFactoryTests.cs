using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class AssignedAccessProfileArtifactFactoryTests
{
    private const string ExpectedSid = "S-1-5-21-100-200-300-1001";

    private static AssignedAccessProfileRequest ValidRequest() => new(
        Guid.Parse("EDB3036B-780D-487D-A375-69369D8A8F78"),
        @".\ExamGuardStudent",
        ExpectedSid,
        @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        new Uri("https://examguard.citymarketbusiness.online/student/exam"),
        22631,
        0,
        "Education",
        159);

    [Fact]
    public void CreatesIntegrityProtectedArtifactBoundToResolvedLocalSid()
    {
        var factory = new AssignedAccessProfileArtifactFactory(
            new FakeIdentityResolver(ExpectedSid));

        var artifact = factory.Create(ValidRequest());

        Assert.Equal("ExamGuardStudent", artifact.AccountName);
        Assert.Equal(ExpectedSid, artifact.AccountSid);
        Assert.Contains("<Account>ExamGuardStudent</Account>", artifact.ProfileXml, StringComparison.Ordinal);
        Assert.True(AssignedAccessProfileArtifactFactory.VerifyIntegrity(artifact));
    }

    [Fact]
    public void RejectsAccountNameWhoseResolvedSidDiffersFromAuthorizedSid()
    {
        var factory = new AssignedAccessProfileArtifactFactory(
            new FakeIdentityResolver("S-1-5-21-100-200-300-1002"));

        Assert.Throws<InvalidDataException>(() => factory.Create(ValidRequest()));
    }

    [Fact]
    public void RejectsArtifactWhoseXmlWasChangedAfterGeneration()
    {
        var factory = new AssignedAccessProfileArtifactFactory(
            new FakeIdentityResolver(ExpectedSid));
        var artifact = factory.Create(ValidRequest());

        var tampered = artifact with { ProfileXml = artifact.ProfileXml + " " };

        Assert.False(AssignedAccessProfileArtifactFactory.VerifyIntegrity(tampered));
    }

    [Fact]
    public void RejectsMalformedArtifactDigest()
    {
        var factory = new AssignedAccessProfileArtifactFactory(
            new FakeIdentityResolver(ExpectedSid));
        var artifact = factory.Create(ValidRequest()) with { ProfileSha256 = new string('z', 64) };

        Assert.False(AssignedAccessProfileArtifactFactory.VerifyIntegrity(artifact));
    }

    [Theory]
    [InlineData("account")]
    [InlineData("sid")]
    [InlineData("edge")]
    [InlineData("url")]
    [InlineData("profile")]
    public void RejectsChangesToAnySecurityRelevantArtifactField(string field)
    {
        var factory = new AssignedAccessProfileArtifactFactory(new FakeIdentityResolver(ExpectedSid));
        var artifact = factory.Create(ValidRequest());
        var tampered = field switch
        {
            "account" => artifact with { AccountName = "OtherStudent" },
            "sid" => artifact with { AccountSid = "S-1-5-21-100-200-300-1002" },
            "edge" => artifact with { EdgeExecutablePath = @"C:\Windows\System32\not-edge.exe" },
            "url" => artifact with { ExamUrl = "https://attacker.invalid/exam" },
            "profile" => artifact with { ProfileId = Guid.NewGuid() },
            _ => throw new ArgumentOutOfRangeException(nameof(field))
        };

        Assert.False(AssignedAccessProfileArtifactFactory.VerifyIntegrity(tampered));
    }

    private sealed class FakeIdentityResolver(string sid) : ILocalWindowsAccountIdentityResolver
    {
        public string ResolveLocalAccountSid(string accountName)
        {
            Assert.Equal(@".\ExamGuardStudent", accountName);
            return sid;
        }
    }
}
