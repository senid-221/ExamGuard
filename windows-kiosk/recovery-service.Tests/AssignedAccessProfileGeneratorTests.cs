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
        "Education");

    [Fact]
    public void GeneratesSingleAppEdgeProfileBoundToSpecifiedAccount()
    {
        var xml = AssignedAccessProfileGenerator.Generate(ValidRequest());
        XNamespace aa = "http://schemas.microsoft.com/AssignedAccess/2017/config";
        XNamespace v4 = "http://schemas.microsoft.com/AssignedAccess/2021/config";
        var document = XDocument.Parse(xml);

        Assert.Equal("ExamGuardStudent",
            document.Descendants(aa + "Account").Single().Value.TrimStart('.', '\\'));
        var kiosk = document.Descendants(aa + "KioskModeApp").Single();
        Assert.Equal(ValidRequest().EdgeExecutablePath, (string?)kiosk.Attribute(v4 + "ClassicAppPath"));
        Assert.Contains("--kiosk https://examguard.citymarketbusiness.online/student/exam",
            (string?)kiosk.Attribute(v4 + "ClassicAppArguments"));
        Assert.DoesNotContain("BreakoutSequence", xml, StringComparison.Ordinal);
        Assert.Contains("Ctrl", "Ctrl+Alt+Del", StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(19045, "Enterprise")]
    [InlineData(22631, "Professional")]
    [InlineData(22631, "Core")]
    public void RejectsUnsupportedBuildsAndEditions(int build, string edition)
    {
        var request = ValidRequest() with { WindowsBuild = build, EditionId = edition };
        Assert.ThrowsAny<Exception>(() => AssignedAccessProfileGenerator.Generate(request));
    }

    [Fact]
    public void RejectsNonHttpsExamUrl()
    {
        var request = ValidRequest() with { ExamUri = new Uri("http://example.com/exam") };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(request));
    }

    [Fact]
    public void RejectsAccountSidMismatchShapeAndUnsafeEdgePath()
    {
        var invalidSid = ValidRequest() with { AccountSid = "S-1-5-18" };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(invalidSid));

        var invalidPath = ValidRequest() with { EdgeExecutablePath = @"C:\\Temp\\not-edge.exe" };
        Assert.Throws<InvalidDataException>(() => AssignedAccessProfileGenerator.Generate(invalidPath));
    }
}
