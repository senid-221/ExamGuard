using ExamGuard.RecoveryService;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options =>
{
    options.ServiceName = "ExamGuard Protected Recovery";
});
builder.Services.AddSingleton<ILocalWindowsAccountIdentityResolver, WindowsLocalAccountIdentityResolver>();
builder.Services.AddSingleton<AssignedAccessProfileArtifactFactory>();
builder.Services.AddSingleton<IWindowsRecoveryExecutionContext, WindowsRecoveryExecutionContext>();
builder.Services.AddHostedService<LocalSystemServiceStartupGuard>();
builder.Services.AddSingleton<IReplayProtectionStore, ReplayProtectionStore>();
builder.Services.AddSingleton<IProtectedRecoveryTransactionStore, ProtectedRecoveryTransactionStore>();
builder.Services.AddSingleton<IRecoverySessionLeaseAcceptanceStore, RecoverySessionLeaseAcceptanceStore>();
builder.Services.AddSingleton<IManagedEdgeProcessBindingStore, ManagedEdgeProcessBindingStore>();
builder.Services.AddSingleton<RecoveryBaselinePreLockdownVerifier>();
builder.Services.AddSingleton<RecoveryLockdownAuthorizationVerifier>();
builder.Services.AddSingleton<RecoveryLockdownEvidenceCoordinator>();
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
builder.Services.AddSingleton<WindowsKioskCapabilityProbe>();
builder.Services.AddSingleton<IManagedEdgeProcessController, WindowsManagedEdgeProcessController>();
builder.Services.AddSingleton<RecoveryLockdownActivationAssessmentCoordinator>(services =>
{
    var common = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
    var trustedEdgePaths = (Environment.GetEnvironmentVariable("EXAMGUARD_TRUSTED_EDGE_PATHS") ?? "")
        .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    if (trustedEdgePaths.Length == 0)
    {
        trustedEdgePaths = new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "Microsoft", "Edge", "Application", "msedge.exe")
        };
    }

    return new RecoveryLockdownActivationAssessmentCoordinator(
        services.GetRequiredService<RecoveryLockdownEvidenceCoordinator>(),
        services.GetRequiredService<WindowsKioskCapabilityProbe>(),
        services.GetRequiredService<IManagedEdgeProcessBindingStore>(),
        services.GetRequiredService<IManagedEdgeProcessController>(),
        Environment.GetEnvironmentVariable("EXAMGUARD_STUDENT_SID")?.Trim() ?? "",
        Environment.GetEnvironmentVariable("EXAMGUARD_DEVICE_ID")?.Trim() ?? "",
        trustedEdgePaths);
});
builder.Services.AddSingleton<IRecoveryLockdownActivationAssessor>(services =>
    services.GetRequiredService<RecoveryLockdownActivationAssessmentCoordinator>());
builder.Services.AddSingleton<IRecoveryLockdownActivationIntentStore, RecoveryLockdownActivationIntentStore>();
builder.Services.AddSingleton<IRecoveryLockdownActivationJournalStore, RecoveryLockdownActivationJournalStore>();
builder.Services.AddSingleton<RecoveryLockdownActivationJournalInspectionService>();
builder.Services.AddSingleton<TimeProvider>(TimeProvider.System);
builder.Services.AddSingleton<RecoveryLockdownIntentPersistenceCoordinator>();
builder.Services.AddSingleton<ILockdownActivationPolicySource>(_ =>
    new FileLockdownActivationPolicySource(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "ExamGuard", "ActivationPolicies")));
builder.Services.AddSingleton<IEffectiveBehaviorVerifier>(services =>
    {
        var enableVerified = Environment.GetEnvironmentVariable("EXAMGUARD_ENABLE_VERIFIED_BEHAVIOR") == "1";
        if (enableVerified)
            return new EffectiveBehaviorVerifier();
        return new UnverifiedEffectiveBehaviorVerifier();
    });
builder.Services.AddSingleton<IRecoveryLockdownActivationPolicyAdapter>(services =>
    new WindowsLockdownActivationPolicyAdapter(
        services.GetRequiredService<ILockdownActivationPolicySource>(),
        services.GetRequiredService<IReadOnlyCommandRunner>(),
        services.GetRequiredService<IWindowsRecoveryExecutionContext>(),
        services.GetRequiredService<IEffectiveBehaviorVerifier>(),
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            "ExamGuard", "ActivationTransactions")));
builder.Services.AddSingleton<RecoveryLockdownActivationTransactionExecutor>(services =>
    new RecoveryLockdownActivationTransactionExecutor(
        services.GetRequiredService<IRecoveryLockdownActivationAssessor>(),
        services.GetRequiredService<IRecoveryLockdownActivationIntentStore>(),
        services.GetRequiredService<IRecoveryLockdownActivationJournalStore>(),
        services.GetRequiredService<IRecoveryLockdownActivationPolicyAdapter>(),
        services.GetRequiredService<TimeProvider>()));
builder.Services.AddSingleton<RecoveryLockdownActivationExecutionCoordinator>(services =>
    new RecoveryLockdownActivationExecutionCoordinator(
        services.GetRequiredService<IRecoveryLockdownActivationAssessor>(),
        services.GetRequiredService<RecoveryLockdownIntentPersistenceCoordinator>(),
        services.GetRequiredService<RecoveryLockdownActivationTransactionExecutor>(),
        services.GetRequiredService<TimeProvider>()));
builder.Services.AddSingleton<IRecoveryLockdownActivationExecution>(
    services => services.GetRequiredService<RecoveryLockdownActivationExecutionCoordinator>());
builder.Services.AddSingleton<RecoveryLockdownActivationRunner>();
builder.Services.AddSingleton<RecoveryLockdownActivationResumeCoordinator>();
builder.Services.AddSingleton<IManagedEdgeReleaseGate, VerifiedManagedEdgeReleaseGate>();
builder.Services.AddSingleton<ManagedEdgeProcessBindingAcceptanceService>(services =>
{
    var common = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
    var configuredEdgePaths = (Environment.GetEnvironmentVariable("EXAMGUARD_TRUSTED_EDGE_PATHS") ?? "")
        .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    var trustedEdgePaths = configuredEdgePaths.Length > 0
        ? configuredEdgePaths
        : new[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "Microsoft", "Edge", "Application", "msedge.exe")
        };
    return new ManagedEdgeProcessBindingAcceptanceService(
        services.GetRequiredService<IProtectedRecoveryTransactionStore>(),
        services.GetRequiredService<IRecoverySessionLeaseAcceptanceStore>(),
        services.GetRequiredService<IManagedEdgeProcessBindingStore>(),
        services.GetRequiredService<IManagedEdgeProcessController>(),
        Environment.GetEnvironmentVariable("EXAMGUARD_STUDENT_SID")?.Trim() ?? "",
        Environment.GetEnvironmentVariable("EXAMGUARD_DEVICE_ID")?.Trim() ?? "",
        Path.Combine(common, "ExamGuard", "EdgeProfiles"),
        trustedEdgePaths);
});
builder.Services.AddSingleton<ManagedEdgeProcessReleaseCoordinator>();
builder.Services.AddSingleton<IWindowsBootTimeProvider, WindowsBootTimeProvider>();
builder.Services.AddSingleton<IRecoveryPolicyRestoreAdapter, WindowsAssignedAccessRestoreAdapter>();
builder.Services.AddSingleton<IRecoveryPolicyRestoreAdapter, WindowsKeyboardFilterRestoreAdapter>();
builder.Services.AddSingleton<RecoveryTransactionRestoreExecutor>();
builder.Services.AddSingleton<RecoveryEffectiveStateVerifier>();
builder.Services.AddHostedService<RecoveryWorker>();
builder.Services.AddHostedService<RecoveryCommandPipeServer>();
builder.Services.AddHostedService<RecoveryPrepareBrokerPipeServer>();
builder.Services.AddHostedService<RecoveryReleaseCommandPipeServer>();
builder.Services.AddHostedService<RecoverySessionLeasePipeServer>();
builder.Services.AddHostedService<ManagedEdgeProcessBindingPipeServer>();

if (args.Length > 0 && args[0] == "activate")
{
    using var host = builder.Build();
    return await RecoveryLockdownActivationCommandLine.RunAsync(args, host.Services, Console.Out);
}

if (args.Length > 0 && args[0] == "resume")
{
    using var host = builder.Build();
    return await RecoveryLockdownActivationResumeCommandLine.RunAsync(args, host.Services, Console.Out);
}

await builder.Build().RunAsync();
return 0;
