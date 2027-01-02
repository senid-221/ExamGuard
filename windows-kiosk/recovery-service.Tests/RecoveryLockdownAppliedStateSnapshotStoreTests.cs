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
