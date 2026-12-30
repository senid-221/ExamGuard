using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class ManagedEdgeProcessBindingEvidenceVerifierTests
{
    private const string Sid = "S-1-5-21-100-200-300-1001";
    private const string Device = "11111111-1111-4111-8111-111111111111";
    private const string Session = "22222222-2222-4222-8222-222222222222";
    private const string Attempt = "33333333-3333-4333-8333-333333333333";
    private const string Transaction = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    private const string Edge = @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
    private static readonly DateTimeOffset Now = new(2026, 12, 30, 10, 0, 0, TimeSpan.Zero);
    private readonly string _root = Path.Combine(Path.GetTempPath(), "ExamGuard-Edge-Evidence-" + Guid.NewGuid().ToString("N"));

    private VerifiedLockdownActivationEvidence Evidence()
    {
        using var json = System.Text.Json.JsonDocument.Parse("{}");
        var baseline = new VerifiedRecoveryBaseline(Transaction, Device, Session,
            Now.AddMinutes(-2), json.RootElement.Clone(), json.RootElement.Clone(),
            new string('a', 64), Attempt);
        var lease = new RecoverySessionLeaseAcceptanceRecord(1, Transaction, Device, Session, Attempt,
            "lease-key", "lease-id", new string('a', 64), new string('b', 64),
            Now.AddMinutes(-2), Now.AddMinutes(20), Now.AddMinutes(-1));
        var auth = new VerifiedRecoveryLockdownAuthorization("auth-key", Transaction, Device, Session,
            Attempt, new string('a', 64), "policy", new string('c', 64),
            Now.AddMinutes(-1), Now.AddMinutes(10));
        var policy = new VerifiedLockdownPolicyManifest("policy", "test", 19045, 26100,
            true, "SingleApp", true, new[] { "Enterprise" }, Array.Empty<string>(), new string('c', 64));
        return new(policy, auth, lease, baseline);
    }

    private (ManagedEdgeProcessBindingRecord Record, ManagedEdgeProcessSnapshot Snapshot) Pair()
    {
        var created = Now.AddSeconds(-10);
        var profile = Path.Combine(_root, Session);
        var snapshot = new ManagedEdgeProcessSnapshot(4820, created, 4, Edge,
            $"\\"{Edge}\\" --user-data-dir=\\"{profile}\\" --kiosk https://examguard.example")
            { OwnerSid = Sid };
        var binding = new ManagedEdgeProcessBinding(4820, created, 4, Edge, profile) { OwnerSid = Sid };
        return (new(1, Transaction, Device, Session, Attempt, new string('a', 64), binding, Now.AddSeconds(-5)), snapshot);
    }

    [Fact]
    public void AcceptsFreshLiveProcessBoundToCurrentAcceptedExam()
    {
        var pair = Pair();
        Assert.True(ManagedEdgeProcessBindingEvidenceVerifier.Verify(pair.Record, Evidence(), pair.Snapshot,
            Sid, Device, new[] { Edge }, Now));
    }

    [Fact]
    public void RejectsReusedPidOrChangedProcessCreationTime()
    {
        var pair = Pair();
        var changed = pair.Snapshot with { ProcessCreatedAtUtc = pair.Snapshot.ProcessCreatedAtUtc.AddSeconds(1) };
        Assert.Throws<InvalidDataException>(() => ManagedEdgeProcessBindingEvidenceVerifier.Verify(
            pair.Record, Evidence(), changed, Sid, Device, new[] { Edge }, Now));
    }

    [Fact]
    public void RejectsBindingForDifferentExamAttempt()
    {
        var pair = Pair();
        var changed = pair.Record with { AttemptId = "99999999-9999-4999-8999-999999999999" };
        Assert.Throws<InvalidDataException>(() => ManagedEdgeProcessBindingEvidenceVerifier.Verify(
            changed, Evidence(), pair.Snapshot, Sid, Device, new[] { Edge }, Now));
    }

    [Fact]
    public void MissingBindingIsNotVerified()
    {
        Assert.False(ManagedEdgeProcessBindingEvidenceVerifier.Verify(null, Evidence(), null,
            Sid, Device, new[] { Edge }, Now));
    }
}
