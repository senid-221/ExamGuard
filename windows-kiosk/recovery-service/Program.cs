using ExamGuard.RecoveryService;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options =>
{
    options.ServiceName = "ExamGuard Protected Recovery";
});
builder.Services.AddSingleton<IWindowsRecoveryExecutionContext, WindowsRecoveryExecutionContext>();
builder.Services.AddHostedService<LocalSystemServiceStartupGuard>();
builder.Services.AddSingleton<IReplayProtectionStore, ReplayProtectionStore>();
builder.Services.AddSingleton<IProtectedRecoveryTransactionStore, ProtectedRecoveryTransactionStore>();
builder.Services.AddSingleton<IRecoverySessionLeaseAcceptanceStore, RecoverySessionLeaseAcceptanceStore>();
builder.Services.AddSingleton<IManagedEdgeProcessBindingStore, ManagedEdgeProcessBindingStore>();
builder.Services.AddSingleton<RecoveryBaselinePreLockdownVerifier>();
builder.Services.AddSingleton<ITrustedLeasePublicKeyStore>(_ =>
    new TrustedLeasePublicKeyStore(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "ExamGuard", "Keys")));
builder.Services.AddSingleton<RecoverySessionLeaseAcceptanceService>(services =>
    new RecoverySessionLeaseAcceptanceService(
        services.GetRequiredService<IProtectedRecoveryTransactionStore>(),
        services.GetRequiredService<RecoveryBaselinePreLockdownVerifier>(),
        services.GetRequiredService<ITrustedLeasePublicKeyStore>(),
        services.GetRequiredService<IRecoverySessionLeaseAcceptanceStore>(),
        Environment.GetEnvironmentVariable("EXAMGUARD_DEVICE_ID")?.Trim() ?? ""));
builder.Services.AddSingleton<IWindowsReadOnlyRecoveryBaselineCapture, WindowsReadOnlyRecoveryBaselineCapture>();
builder.Services.AddSingleton<RecoveryBaselineTransactionFactory>();
builder.Services.AddSingleton<IRecoveryCommandVerifier, RecoveryCommandVerifier>();
builder.Services.AddSingleton<RecoveryPrepareAcknowledgementSigner>();
builder.Services.AddSingleton<IRecoveryReleaseAcceptanceProvider, UnverifiedWindowsReleaseAcceptanceProvider>();
builder.Services.AddSingleton<RecoveryReleaseReadinessCoordinator>();
builder.Services.AddSingleton<RecoveryReleaseOrchestrationCoordinator>();
builder.Services.AddSingleton<RecoveryStatusDiagnosticCoordinator>();
builder.Services.AddSingleton<IRecoveryCommandDispatcher, RecoveryCommandDispatcher>();
builder.Services.AddSingleton<IReadOnlyCommandRunner, WindowsPowerShellCommandRunner>();
builder.Services.AddSingleton<IManagedEdgeReleaseGate, DenyAllManagedEdgeReleaseGate>();
builder.Services.AddSingleton<IManagedEdgeProcessController, WindowsManagedEdgeProcessController>();
builder.Services.AddSingleton<ManagedEdgeProcessReleaseCoordinator>();
builder.Services.AddSingleton<IWindowsBootTimeProvider, WindowsBootTimeProvider>();
builder.Services.AddSingleton<IRecoveryPolicyRestoreAdapter, WindowsAssignedAccessRestoreAdapter>();
builder.Services.AddSingleton<IRecoveryPolicyRestoreAdapter, WindowsKeyboardFilterRestoreAdapter>();
builder.Services.AddSingleton<RecoveryTransactionRestoreExecutor>();
builder.Services.AddSingleton<RecoveryEffectiveStateVerifier>();
builder.Services.AddHostedService<RecoveryWorker>();
builder.Services.AddHostedService<RecoveryCommandPipeServer>();
builder.Services.AddHostedService<RecoveryPrepareBrokerPipeServer>();
builder.Services.AddHostedService<RecoverySessionLeasePipeServer>();

await builder.Build().RunAsync();
