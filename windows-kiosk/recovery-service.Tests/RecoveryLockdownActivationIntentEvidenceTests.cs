using System.Security.Cryptography;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationIntentEvidenceTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 29, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void CreatesIntentWhenEveryEvidenceBindingMatches()
    {
        var evidence = CreateEvidence();
        var intent = RecoveryLockdownActivationIntentStore.FromVerifiedEvidence(evidence, "signed-envelope", Now);

        Assert.Equal(evidence.Authorization.TransactionId, intent.TransactionId);
        Assert.Equal(evidence.Policy.PolicyId, intent.PolicyId);
        Assert.Equal(evidence.Policy.Sha256, intent.PolicySha256);
        Assert.Equal(evidence.AcceptedLease.DeadlineUtc, intent.AcceptedLeaseDeadlineUtc);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes("signed-envelope"))).ToLowerInvariant(),
            intent.AuthorizationSha256);
    }

    [Theory]
    [InlineData("policy-id")]
    [InlineData("policy-digest")]
    [InlineData("lease-transaction")]
    [InlineData("lease-device")]
    [InlineData("lease-session")]
    [InlineData("lease-attempt")]
    [InlineData("lease-baseline")]
    [InlineData("baseline-transaction")]
    [InlineData("baseline-device")]
    [InlineData("baseline-session")]
    [InlineData("baseline-attempt")]
    [InlineData("baseline-digest")]
    public void RejectsEvidenceWithAnyMismatchedBinding(string mismatch)
    {
        var evidence = CreateEvidence();
        evidence = mismatch switch
        {
            "policy-id" => evidence with { Policy = evidence.Policy with { PolicyId = "other-policy" } },
            "policy-digest" => evidence with { Policy = evidence.Policy with { Sha256 = new string('d', 64) } },
            "lease-transaction" => evidence with { AcceptedLease = evidence.AcceptedLease with { TransactionId = Guid.NewGuid().ToString() } },
            "lease-device" => evidence with { AcceptedLease = evidence.AcceptedLease with { DeviceId = Guid.NewGuid().ToString() } },
            "lease-session" => evidence with { AcceptedLease = evidence.AcceptedLease with { SessionId = Guid.NewGuid().ToString() } },
            "lease-attempt" => evidence with { AcceptedLease = evidence.AcceptedLease with { AttemptId = Guid.NewGuid().ToString() } },
            "lease-baseline" => evidence with { AcceptedLease = evidence.AcceptedLease with { BaselineSha256 = new string('e', 64) } },
            "baseline-transaction" => evidence with { Baseline = evidence.Baseline with { TransactionId = Guid.NewGuid().ToString() } },
            "baseline-device" => evidence with { Baseline = evidence.Baseline with { DeviceId = Guid.NewGuid().ToString() } },
            "baseline-session" => evidence with { Baseline = evidence.Baseline with { SessionId = Guid.NewGuid().ToString() } },
            "baseline-attempt" => evidence with { Baseline = evidence.Baseline with { AttemptId = Guid.NewGuid().ToString() } },
            "baseline-digest" => evidence with { Baseline = evidence.Baseline with { BaselineSha256 = new string('f', 64) } },
            _ => throw new ArgumentOutOfRangeException(nameof(mismatch))
        };

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownActivationIntentStore.FromVerifiedEvidence(evidence, "signed-envelope", Now));
    }

    private static VerifiedLockdownActivationEvidence CreateEvidence()
    {
        var transactionId = Guid.NewGuid().ToString();
        var deviceId = Guid.NewGuid().ToString();
        var sessionId = Guid.NewGuid().ToString();
        var attemptId = Guid.NewGuid().ToString();
        var baselineSha = new string('a', 64);
        var policySha = new string('b', 64);
        using var document = JsonDocument.Parse("{}");

        var baseline = new VerifiedRecoveryBaseline(
            transactionId, deviceId, sessionId, Now.AddMinutes(-2),
            document.RootElement.Clone(), document.RootElement.Clone(), baselineSha, attemptId);
        var lease = new RecoverySessionLeaseAcceptanceRecord(
            1, transactionId, deviceId, sessionId, attemptId,
            "lease-key", "lease-id", baselineSha, new string('c', 64),
            Now.AddMinutes(-2), Now.AddMinutes(10), Now.AddMinutes(-1));
        var authorization = new VerifiedRecoveryLockdownAuthorization(
            "authorization-key", transactionId, deviceId, sessionId, attemptId,
            baselineSha, "ExamGuard.Policy.v1", policySha,
            Now.AddMinutes(-1), Now.AddMinutes(5));
        var policy = new VerifiedLockdownPolicyManifest(
            "ExamGuard.Policy.v1", "Reviewed policy", 19045, 26100,
            false, "None", false, Array.Empty<string>(), Array.Empty<string>(), policySha);

        return new VerifiedLockdownActivationEvidence(policy, authorization, lease, baseline);
    }
}
