using System.Xml.Linq;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class AssignedAccessProfileGeneratorTests
{
    private static AssignedAccessProfileRequest ValidRequest() => new(
        Guid.Parse("EDB3036B-780D-487D-A375-69369D8A8F78"),
        @".\ExamGuardStudent",
        "S-1-5-21-100-200-300-1001",
        @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        new Uri("https://examguard.citymarketbusiness.online/student/exam"),
        22631,
        0,
        "Education",
        159);

    [Fact]
    public void GeneratesSingleAppEdgeProfileBoundToSpecifiedAccount()
    {
        var xml = AssignedAccessProfileGenerator.Generate(ValidRequest());
        XNamespace aa = "http://schemas.microsoft.com/AssignedAccess/2017/config";
        XNamespace v4 = "http://schemas.microsoft.com/AssignedAccess/2021/config";
        var document = XDocument.Parse(xml);

        Assert.Equal("ExamGuardStudent", document.Descendants(aa + "Account").Single().Value);
        var kiosk = document.Descendants(aa + "KioskModeApp").Single();
        Assert.Equal(ValidRequest().EdgeExecutablePath, (string?)kiosk.Attribute(v4 + "ClassicAppPath"));
        Assert.Contains("--kiosk https://examguard.citymarketbusiness.online/student/exam",
            (string?)kiosk.Attribute(v4 + "ClassicAppArguments"));
        Assert.DoesNotContain("BreakoutSequence", xml, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(18363, "Enterprise", 159)]
    [InlineData(19045, "Core", 159)]
    [InlineData(22631, "WindowsServer", 159)]
    [InlineData(22631, "Education", 89)]
    public void RejectsUnsupportedBuildsEditionsOrEdgeVersions(int build, string edition, int edgeMajor)
    {
        var request = ValidRequest() with
        {
            WindowsBuild = build,
            EditionId = edition,
            EdgeMajorVersion = edgeMajor
        };
        Assert.ThrowsAny<PlatformNotSupportedException>(
            () => AssignedAccessProfileGenerator.Generate(request));
    }

    [Theory]
    [InlineData(19045, "Professional")]
    [InlineData(19045, "Pro")]
    [InlineData(22631, "Enterprise")]
    [InlineData(22631, "Education")]
    [InlineData(22631, "IoTEnterprise")]
    public void AcceptsDocumentedWindowsEditions(int build, string edition)
    {
        var request = ValidRequest() with { WindowsBuild = build, WindowsBuildRevision = 1000, EditionId = edition };
        Assert.NotEmpty(AssignedAccessProfileGenerator.Generate(request));
    }

    [Fact]
    public void RejectsUnservicedWindows10Build()
    {
        var request = ValidRequest() with { WindowsBuild = 19045, WindowsBuildRevision = 866 };
        Assert.Throws<PlatformNotSupportedException>(() => AssignedAccessProfileGenerator.Generate(request));
    }

    [Fact]
    public void RejectsNonHttpsExamUrl()
    {
        var request = ValidRequest() with { ExamUri = new Uri("http://example.com/exam") };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(request));
    }

    [Fact]
    public void RejectsInvalidSidAndUnsafeEdgePath()
    {
        var invalidSid = ValidRequest() with { AccountSid = "S-1-5-18" };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(invalidSid));

        var invalidPath = ValidRequest() with { EdgeExecutablePath = @"C:\Temp\not-edge.exe" };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(invalidPath));
    }

    [Fact]
    public void RejectsAccountNamesWithPathOrCommandCharacters()
    {
        var request = ValidRequest() with { AccountName = @".\..\attacker" };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(request));
    }

    [Theory]
    [InlineData(".")]
    [InlineData("..")]
    [InlineData("ExamGuardStudent.")]
    [InlineData(@".\.")]
    [InlineData(@".\..")]
    [InlineData(@".\ExamGuardStudent.")]
    public void RejectsDotSegmentsAndTrailingDotAccountNames(string accountName)
    {
        var request = ValidRequest() with { AccountName = accountName };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(request));
    }

    [Theory]
    [InlineData("ExamGuardStudent")]
    [InlineData(@".\ExamGuardStudent")]
    public void AcceptsSafeLocalAccountNameForms(string accountName)
    {
        var request = ValidRequest() with { AccountName = accountName };
        var xml = AssignedAccessProfileGenerator.Generate(request);
        Assert.Contains("<Account>ExamGuardStudent</Account>", xml, StringComparison.Ordinal);
    }
}
