using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownAppliedStateSnapshotStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(
        Path.GetTempPath(), "ExamGuardAppliedStateSnapshotTests", Guid.NewGuid().ToString("N"));

    [Fact]
    public async Task PersistsAndReadsBackImmutableTransactionBoundSnapshot()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var store = CreateStore();

        await store.CreateAsync(snapshot, CancellationToken.None);
        var read = await store.ReadAsync(intent.TransactionId, CancellationToken.None);

        Assert.NotNull(read);
        Assert.Equal(snapshot, read);
        Assert.Equal(snapshot.AppliedStateSha256,
            Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot.AppliedStateJson))).ToLowerInvariant());
    }

    [Fact]
    public void SnapshotJournalBindingRejectsPayloadChangedWithoutUpdatingDigest()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var tamperedPayload = snapshot.AppliedStateJson.Replace(
            intent.DeviceId, Guid.NewGuid().ToString(), StringComparison.Ordinal);
        var tampered = snapshot with { AppliedStateJson = tamperedPayload };

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotBinding.Validate(
                tampered, intent, snapshot.AppliedStateSha256));
    }

    [Fact]
    public void SnapshotJournalBindingRejectsPayloadWhoseDigestWasRecomputedForDifferentIdentity()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var differentDevice = Guid.NewGuid().ToString();
        var replacedPayload = snapshot.AppliedStateJson.Replace(
            intent.DeviceId, differentDevice, StringComparison.Ordinal);
        var replacedDigest = Convert.ToHexString(
            SHA256.HashData(Encoding.UTF8.GetBytes(replacedPayload))).ToLowerInvariant();
        var replaced = snapshot with
        {
            AppliedStateJson = replacedPayload,
            AppliedStateSha256 = replacedDigest
        };

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotBinding.Validate(
                replaced, intent, replacedDigest));
    }

    [Fact]
    public void SnapshotJournalBindingRejectsDuplicateIdentityPropertyEvenWhenDigestIsRecomputed()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var duplicatedPayload = snapshot.AppliedStateJson.Replace(
            "\"transactionId\":", "\"transactionId\": \"different-transaction\", \"transactionId\":",
            StringComparison.Ordinal);
        var duplicatedDigest = Convert.ToHexString(
            SHA256.HashData(Encoding.UTF8.GetBytes(duplicatedPayload))).ToLowerInvariant();
        var duplicated = snapshot with
        {
            AppliedStateJson = duplicatedPayload,
            AppliedStateSha256 = duplicatedDigest
        };

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotBinding.Validate(
                duplicated, intent, duplicatedDigest));
    }

    [Theory]
    [InlineData("duplicate-root-property")]
    [InlineData("unknown-root-property")]
    [InlineData("duplicate-nested-property")]
    public void SnapshotJournalBindingRejectsMalformedFullPayloadEvenWhenDigestIsRecomputed(string mutation)
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var payload = mutation switch
        {
            "duplicate-root-property" => snapshot.AppliedStateJson.Replace(
                "\\"schemaVersion\\": 1,", "\\"schemaVersion\\": 1, \\"schemaVersion\\": 1,", StringComparison.Ordinal),
            "unknown-root-property" => snapshot.AppliedStateJson.Replace(
                "\\"schemaVersion\\": 1,", "\\"schemaVersion\\": 1, \\"unexpected\\": true,", StringComparison.Ordinal),
            "duplicate-nested-property" => snapshot.AppliedStateJson.Replace(
                "\\"wasConfigured\\": false,", "\\"wasConfigured\\": false, \\"wasConfigured\\": true,", StringComparison.Ordinal),
            _ => throw new ArgumentOutOfRangeException(nameof(mutation))
        };
        var digest = Convert.ToHexString(
            SHA256.HashData(Encoding.UTF8.GetBytes(payload))).ToLowerInvariant();
        var malformed = snapshot with { AppliedStateJson = payload, AppliedStateSha256 = digest };

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotBinding.Validate(malformed, intent, digest));
    }

    [Fact]
    public void SnapshotJournalBindingAcceptsExactIntentAndAdapterDigest()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));

        RecoveryLockdownAppliedStateSnapshotBinding.Validate(
            snapshot, intent, snapshot.AppliedStateSha256);
    }

    [Theory]
    [InlineData("transaction")]
    [InlineData("device")]
    [InlineData("session")]
    [InlineData("attempt")]
    [InlineData("policy")]
    [InlineData("policy-hash")]
    [InlineData("baseline-hash")]
    [InlineData("adapter-digest")]
    public void SnapshotJournalBindingRejectsMismatchedIdentityOrDigest(string mismatch)
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var changed = mismatch switch
        {
            "transaction" => snapshot with { TransactionId = Guid.NewGuid().ToString() },
            "device" => snapshot with { DeviceId = Guid.NewGuid().ToString() },
            "session" => snapshot with { SessionId = Guid.NewGuid().ToString() },
            "attempt" => snapshot with { AttemptId = Guid.NewGuid().ToString() },
            "policy" => snapshot with { PolicyId = "different-policy" },
            "policy-hash" => snapshot with { PolicySha256 = new string('d', 64) },
            "baseline-hash" => snapshot with { BaselineSha256 = new string('e', 64) },
            _ => snapshot
        };
        var adapterDigest = mismatch == "adapter-digest"
            ? new string('f', 64)
            : snapshot.AppliedStateSha256;

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotBinding.Validate(changed, intent, adapterDigest));
    }

    [Fact]
    public async Task RejectsDuplicateSnapshotForSameTransaction()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var store = CreateStore();

        await store.CreateAsync(snapshot, CancellationToken.None);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.CreateAsync(snapshot, CancellationToken.None));
    }

    [Fact]
    public void RejectsAppliedStateBoundToDifferentDevice()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent, deviceId: Guid.NewGuid().ToString()));

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
                intent, state.RootElement, Now.AddSeconds(10)));
    }

    [Fact]
    public void RejectsAppliedStateWithMissingOrUnknownAdapter()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse($$"""
            {
              "schemaVersion": 1,
              "transactionId": "{{intent.TransactionId}}",
              "deviceId": "{{intent.DeviceId}}",
              "sessionId": "{{intent.SessionId}}",
              "attemptId": "{{intent.AttemptId}}",
              "policyId": "{{intent.PolicyId}}",
              "policySha256": "{{intent.PolicySha256}}",
              "baselineSha256": "{{intent.BaselineSha256}}",
              "adapters": [
                { "id": "AssignedAccess", "state": { "wasConfigured": false, "profileXml": null } }
              ]
            }
            """);

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
                intent, state.RootElement, Now.AddSeconds(10)));
    }

    [Fact]
    public void RejectsSnapshotRecordedAfterAuthorizationDeadline()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));

        Assert.Throws<InvalidDataException>(() =>
            RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
                intent, state.RootElement, Now.AddMinutes(6)));
    }

    [Fact]
    public async Task ReadRejectsPayloadChangedAfterSnapshotWasWritten()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var store = CreateStore();
        await store.CreateAsync(snapshot, CancellationToken.None);

        var path = Path.Combine(_root, intent.TransactionId + ".applied-state.json");
        var serialized = await File.ReadAllTextAsync(path);
        await File.WriteAllTextAsync(path, serialized.Replace(intent.PolicyId, "tampered-policy", StringComparison.Ordinal));

        await Assert.ThrowsAsync<InvalidDataException>(() =>
            store.ReadAsync(intent.TransactionId, CancellationToken.None));
    }


    [Fact]
    public async Task ReadRejectsSnapshotDirectoryWhoseAclIsNoLongerRestricted()
    {
        var intent = CreateIntent();
        using var state = JsonDocument.Parse(CreateAppliedState(intent));
        var snapshot = RecoveryLockdownAppliedStateSnapshotStore.FromObservedState(
            intent, state.RootElement, Now.AddSeconds(10));
        var store = CreateStore();
        await store.CreateAsync(snapshot, CancellationToken.None);

        var unprotected = new System.Security.AccessControl.DirectorySecurity();
        unprotected.SetAccessRuleProtection(isProtected: false, preserveInheritance: true);
        new DirectoryInfo(_root).SetAccessControl(unprotected);

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            store.ReadAsync(intent.TransactionId, CancellationToken.None));
    }

    private RecoveryLockdownAppliedStateSnapshotStore CreateStore() =>
        new(_root, "Local\\ExamGuardAppliedSnapshot-" + Guid.NewGuid().ToString("N"));

    private static string CreateAppliedState(RecoveryLockdownActivationIntent intent, string? deviceId = null) =>
        $$"""
        {
          "schemaVersion": 1,
          "transactionId": "{{intent.TransactionId}}",
          "deviceId": "{{deviceId ?? intent.DeviceId}}",
          "sessionId": "{{intent.SessionId}}",
          "attemptId": "{{intent.AttemptId}}",
          "policyId": "{{intent.PolicyId}}",
          "policySha256": "{{intent.PolicySha256}}",
          "baselineSha256": "{{intent.BaselineSha256}}",
          "adapters": [
            { "id": "AssignedAccess", "state": { "wasConfigured": false, "profileXml": null } },
            { "id": "KeyboardFilter", "state": { "featureEnabled": false, "rules": [] } }
          ]
        }
        """;

    private static RecoveryLockdownActivationIntent CreateIntent() =>
        new(1, Guid.NewGuid().ToString(), Guid.NewGuid().ToString(),
            Guid.NewGuid().ToString(), Guid.NewGuid().ToString(), "school-policy-v1",
            new string('a', 64), new string('b', 64), "test-key",
            new string('c', 64), Now.AddMinutes(-1), Now.AddMinutes(5),
            Now.AddMinutes(10), Now);

    private static readonly DateTimeOffset Now =
        new(2026, 12, 29, 12, 0, 0, TimeSpan.Zero);

    public void Dispose()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
    }
}
