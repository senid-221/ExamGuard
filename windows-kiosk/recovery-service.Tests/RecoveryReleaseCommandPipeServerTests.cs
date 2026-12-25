using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryReleaseCommandPipeServerTests
{
    private const string StudentSid = "S-1-5-21-100-200-300-1001";
    private const string OtherSid = "S-1-5-21-100-200-300-1002";

    [Fact]
    public void AuthorizesOnlyTheConfiguredStudentSid()
    {
        Assert.True(RecoveryReleaseCommandPipeServer.IsAuthorizedStudentSid(StudentSid, StudentSid));
        Assert.False(RecoveryReleaseCommandPipeServer.IsAuthorizedStudentSid(OtherSid, StudentSid));
        Assert.False(RecoveryReleaseCommandPipeServer.IsAuthorizedStudentSid("S-1-5-18", StudentSid));
        Assert.False(RecoveryReleaseCommandPipeServer.IsAuthorizedStudentSid(StudentSid, ""));
        Assert.False(RecoveryReleaseCommandPipeServer.IsAuthorizedStudentSid(StudentSid, "not-a-sid"));
        Assert.False(RecoveryReleaseCommandPipeServer.IsAuthorizedStudentSid(null, StudentSid));
    }

    [Theory]
    [InlineData("ReleaseExam", true)]
    [InlineData("EmergencyRelease", true)]
    [InlineData("PrepareSession", false)]
    [InlineData("GetStatus", false)]
    [InlineData("releaseexam", false)]
    [InlineData("ReleaseAll", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void AllowsOnlySignedReleaseCommandTypes(string? command, bool expected)
    {
        Assert.Equal(expected, RecoveryReleaseCommandPipeServer.IsReleaseCommand(command));
    }
}
