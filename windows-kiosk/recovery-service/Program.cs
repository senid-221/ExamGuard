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
builder.Services.AddSingleton<IRecoveryCommandVerifier, RecoveryCommandVerifier>();
builder.Services.AddSingleton<IRecoveryCommandDispatcher, RecoveryCommandDispatcher>();
builder.Services.AddHostedService<RecoveryWorker>();
builder.Services.AddHostedService<RecoveryCommandPipeServer>();

await builder.Build().RunAsync();
