using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationPreparationGuardTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 31, 8, 0, 0, TimeSpan.Zero);
    private const string StudentSid = "S-1-5-21-100-200-300-1001";
    private static readonly Uri ExamUrl = new("https://examguard.citymarketbusiness.online/student/exam/123");

    private static AssignedAccessProfileArtifact CreateArtifact()
    {
        var request = new AssignedAccessProfileRequest(
            Guid.Parse("EDB3036B-780D-487D-A375-69369D8A8F78"),
            @".\ExamGuardStudent",
            StudentSid,
            @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            ExamUrl,
            22631,
            0,
            "Education",
            159);
        return new AssignedAccessProfileArtifactFactory(new FakeIdentityResolver())
            .Create(request);
    }

    private static RecoveryLockdownActivationIntent CreateIntent(
        DateTimeOffset? authorizationDeadline = null,
        DateTimeOffset? leaseDeadline = null) =>
        new(
            1,
            "11111111-1111-4111-8111-111111111111",
            "22222222-2222-4222-8222-222222222222",
            "33333333-3333-4333-8333-333333333333",
            "44444444-4444-4444-8444-444444444444",
            "examguard-full-lockdown-v1",
            new string('a', 64),
            new string('b', 64),
            "platform-lockdown-key-1",
            new string('c', 64),
            Now.AddMinutes(-5),
            authorizationDeadline ?? Now.AddMinutes(10),
            leaseDeadline ?? Now.AddMinutes(15),
            Now.AddMinutes(-1));

    [Fact]
    public void AcceptsProfileWhenSidUrlAndImmutableIntentMatch()
    {
        var result = RecoveryLockdownActivationPreparationGuard.Validate(
            CreateArtifact(), StudentSid, ExamUrl, CreateIntent(), Now);

        Assert.Equal("11111111-1111-4111-8111-111111111111", result.TransactionId);
        Assert.Equal(StudentSid, result.StudentSid);
        Assert.Equal(ExamUrl.AbsoluteUri, result.ExamUrl);
        Assert.Equal(new string('b', 64), result.BaselineSha256);
    }

    [Fact]
    public void RejectsProfileBoundToDifferentStudentSid()
    {
        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownActivationPreparationGuard.Validate(
                CreateArtifact(), "S-1-5-21-100-200-300-1002", ExamUrl, CreateIntent(), Now));
    }

    [Fact]
    public void RejectsProfileForDifferentExamUrl()
    {
        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownActivationPreparationGuard.Validate(
                CreateArtifact(), StudentSid,
                new Uri("https://examguard.citymarketbusiness.online/student/exam/456"),
                CreateIntent(), Now));
    }

    [Fact]
    public void RejectsExpiredAuthorizationOrLease()
    {
        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownActivationPreparationGuard.Validate(
                CreateArtifact(), StudentSid, ExamUrl,
                CreateIntent(Now.AddSeconds(-1), Now.AddMinutes(1)), Now));
    }

    [Fact]
    public void RejectsProfileXmlTamperingBeforePreparation()
    {
        var artifact = CreateArtifact() with
        {
            ProfileXml = CreateArtifact().ProfileXml.Replace(
                "ExamGuardStudent", "OtherStudent", StringComparison.Ordinal)
        };

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownActivationPreparationGuard.Validate(
                artifact, StudentSid, ExamUrl, CreateIntent(), Now));
    }

    private sealed class FakeIdentityResolver : ILocalWindowsAccountIdentityResolver
    {
        public string ResolveLocalAccountSid(string accountName)
        {
            Assert.Equal(@".\ExamGuardStudent", accountName);
            return StudentSid;
        }
    }
}
