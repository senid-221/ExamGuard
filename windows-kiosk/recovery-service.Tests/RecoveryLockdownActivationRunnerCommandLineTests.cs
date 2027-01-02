using System.Text.Json;
using ExamGuard.RecoveryService;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownActivationRunnerCommandLineTests
{
    private static readonly string TransactionId = Guid.NewGuid().ToString();
    private static readonly string DeviceId = Guid.NewGuid().ToString();
    private static readonly string SessionId = Guid.NewGuid().ToString();
    private static readonly string AttemptId = Guid.NewGuid().ToString();
    private static readonly string ProfileId = "EDB3036B-780D-487D-A375-69369D8A8F78";
    private static readonly string ProfileSha256 = new string('a', 64);
    private static readonly string BaselineSha256 = new string('b', 64);
    private const string AccountSid = "S-1-5-21-100-200-300-1001";
    private const string ProfileXml = "<AssignedAccess></AssignedAccess>";

    [Fact]
    public async Task RunnerForwardsPreparedBindingAndRequiresLocalSystem()
    {
        var execution = new FakeExecution();
        var context = new FakeExecutionContext { allow = true };
        var runner = new RecoveryLockdownActivationRunner(execution, context);
        var manifest = new byte[] { 1, 2, 3 };
        var binding = CreateBinding();

        var result = await runner.RunAsync(
            manifest, "policy", new string('c', 64), "envelope", DeviceId, SessionId, binding);

        Assert.Equal(RecoveryLockdownActivationJournalDisposition.ActivationVerified, result.Disposition);
        Assert.Same(binding, execution.Binding);
        Assert.Equal(manifest, execution.ManifestBytes);
        Assert.Equal("policy", execution.PolicyId);
    }

    [Fact]
    public async Task RunnerRefusesNonLocalSystemBeforeExecuting()
    {
        var execution = new FakeExecution();
        var runner = new RecoveryLockdownActivationRunner(execution, new FakeExecutionContext { allow = false });

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => runner.RunAsync(
            Array.Empty<byte>(), "policy", new string('c', 64), "envelope", DeviceId, SessionId, CreateBinding()));

        Assert.Null(execution.Binding);
    }

    [Fact]
    public async Task CommandLineExecutesPreparedRequestAndReturnsTheDisposition()
    {
        var execution = new FakeExecution();
        var services = new ServiceCollection();
        services.AddSingleton<IRecoveryLockdownActivationExecution>(execution);
        services.AddSingleton<IWindowsRecoveryExecutionContext>(new FakeExecutionContext { allow = true });
        services.AddSingleton<RecoveryLockdownActivationRunner>(sp => new RecoveryLockdownActivationRunner(
            sp.GetRequiredService<IRecoveryLockdownActivationExecution>(),
            sp.GetRequiredService<IWindowsRecoveryExecutionContext>()));
        using var provider = services.BuildServiceProvider();

        var requestPath = Path.Combine(Path.GetTempPath(), "eg-activation-request-" + Guid.NewGuid().ToString("N") + ".json");
        var manifestPath = Path.Combine(Path.GetTempPath(), "eg-activation-manifest-" + Guid.NewGuid().ToString("N") + ".json");
        await File.WriteAllTextAsync(manifestPath, "{}");
        var request = new
        {
            ManifestPath = manifestPath,
            PinnedPolicyId = "ExamGuard.KeyboardFilter.v1",
            PinnedPolicySha256 = new string('c', 64),
            AuthorizationEnvelope = "test-key.payload.signature",
            DeviceId,
            SessionId,
            TransactionId,
            AttemptId,
            ProfileId,
            AccountSid,
            AccountName = @".\ExamGuardStudent",
            EdgeExecutablePath = @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            ExamUrl = "https://examguard.citymarketbusiness.online/student/exam/123",
            ProfileSha256,
            BaselineSha256,
            ProfileXml,
        };
        await File.WriteAllTextAsync(requestPath, JsonSerializer.Serialize(request));

        try
        {
            var output = new StringWriter();
            var exit = await RecoveryLockdownActivationCommandLine.RunAsync(
                new[] { "activate", "--request", requestPath }, provider, output);

            Assert.Equal(0, exit);
            Assert.Contains("ActivationVerified", output.ToString());
            Assert.NotNull(execution.Binding);
            Assert.Equal(ProfileXml, execution.Binding!.ProfileXml);
            Assert.Equal(AccountSid, execution.Binding.StudentSid);
            Assert.Equal(TransactionId, execution.Binding.TransactionId);
        }
        finally
        {
            TryDelete(requestPath);
            TryDelete(manifestPath);
        }
    }

    [Fact]
    public async Task CommandLineRejectsMalformedJsonWithoutExecuting()
    {
        var execution = new FakeExecution();
        var services = new ServiceCollection();
        services.AddSingleton<IRecoveryLockdownActivationExecution>(execution);
        services.AddSingleton<IWindowsRecoveryExecutionContext>(new FakeExecutionContext { allow = true });
        services.AddSingleton<RecoveryLockdownActivationRunner>(sp => new RecoveryLockdownActivationRunner(
            sp.GetRequiredService<IRecoveryLockdownActivationExecution>(),
            sp.GetRequiredService<IWindowsRecoveryExecutionContext>()));
        using var provider = services.BuildServiceProvider();

        var requestPath = Path.Combine(Path.GetTempPath(), "eg-activation-request-" + Guid.NewGuid().ToString("N") + ".json");
        await File.WriteAllTextAsync(requestPath, "{ not json");
        try
        {
            var output = new StringWriter();
            var exit = await RecoveryLockdownActivationCommandLine.RunAsync(
                new[] { "activate", "--request", requestPath }, provider, output);

            Assert.Equal(2, exit);
            Assert.Contains("Invalid activation request", output.ToString());
            Assert.Null(execution.Binding);
        }
        finally
        {
            TryDelete(requestPath);
        }
    }

    private static RecoveryLockdownPreparedProfileBinding CreateBinding() => new(
        TransactionId,
        DeviceId,
        SessionId,
        AttemptId,
        Guid.Parse(ProfileId),
        AccountSid,
        @".\ExamGuardStudent",
        @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        "https://examguard.citymarketbusiness.online/student/exam/123",
        ProfileSha256,
        BaselineSha256,
        ProfileXml);

    private static void TryDelete(string path)
    {
        try { File.Delete(path); } catch { }
    }

    private sealed class FakeExecution : IRecoveryLockdownActivationExecution
    {
        public byte[]? ManifestBytes { get; private set; }
        public string? PolicyId { get; private set; }
        public RecoveryLockdownPreparedProfileBinding? Binding { get; private set; }

        public Task<RecoveryLockdownActivationExecutionResult> ExecuteAsync(
            ReadOnlyMemory<byte> manifestBytes,
            string locallyPinnedPolicyId,
            string locallyPinnedPolicySha256,
            string signedAuthorizationEnvelope,
            string expectedDeviceId,
            string expectedSessionId,
            bool? windows10SecurityUpdatesConfirmed = null,
            CancellationToken cancellationToken = default,
            RecoveryLockdownPreparedProfileBinding? preparedProfileBinding = null)
        {
            ManifestBytes = manifestBytes.ToArray();
            PolicyId = locallyPinnedPolicyId;
            Binding = preparedProfileBinding;
            return Task.FromResult(new RecoveryLockdownActivationExecutionResult(
                RecoveryLockdownActivationJournalDisposition.ActivationVerified, true, null));
        }
    }

    private sealed class FakeExecutionContext : IWindowsRecoveryExecutionContext
    {
        public bool allow;
        public void EnsureLocalSystem()
        {
            if (!allow) throw new UnauthorizedAccessException("not LocalSystem");
        }
    }
}