using Microsoft.Extensions.Hosting;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Protected recovery orchestrator. It consumes only signed, durably recorded release
/// intents, applies the independent acceptance gate, resumes idempotent adapter restore
/// progress, and completes a transaction only after a later-boot effective-state check.
/// </summary>
public sealed class RecoveryWorker : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);
    private static readonly string[] RequiredAdapters = ["AssignedAccess", "KeyboardFilter"];
    private readonly ILogger<RecoveryWorker> _logger;
    private readonly IProtectedRecoveryTransactionStore _transactionStore;
    private readonly IWindowsBootTimeProvider _bootTimeProvider;
    private readonly RecoveryEffectiveStateVerifier _effectiveStateVerifier;
    private readonly RecoveryReleaseReadinessCoordinator? _readinessCoordinator;
    private readonly RecoveryTransactionRestoreExecutor? _restoreExecutor;
    private readonly IRecoverySessionLeaseAcceptanceStore? _leaseAcceptanceStore;
    private readonly IManagedEdgeProcessBindingStore? _edgeBindingStore;
    private readonly ManagedEdgeProcessReleaseCoordinator? _edgeReleaseCoordinator;
    private readonly RecoveryLockdownActivationJournalInspectionService? _activationJournalInspectionService;

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier)
        : this(logger, transactionStore, bootTimeProvider, effectiveStateVerifier,
            null, null, null, null, null, null)
    {
    }

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier,
        IRecoverySessionLeaseAcceptanceStore? leaseAcceptanceStore)
        : this(logger, transactionStore, bootTimeProvider, effectiveStateVerifier,
            null, null, leaseAcceptanceStore, null, null, null)
    {
    }

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier,
        IRecoverySessionLeaseAcceptanceStore? leaseAcceptanceStore,
        IManagedEdgeProcessBindingStore? edgeBindingStore,
        ManagedEdgeProcessReleaseCoordinator? edgeReleaseCoordinator,
        RecoveryLockdownActivationJournalInspectionService? activationJournalInspectionService = null)
        : this(logger, transactionStore, bootTimeProvider, effectiveStateVerifier,
            null, null, leaseAcceptanceStore, edgeBindingStore, edgeReleaseCoordinator, activationJournalInspectionService)
    {
    }

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier,
        RecoveryReleaseReadinessCoordinator? readinessCoordinator,
        RecoveryTransactionRestoreExecutor? restoreExecutor,
        IRecoverySessionLeaseAcceptanceStore? leaseAcceptanceStore,
        IManagedEdgeProcessBindingStore? edgeBindingStore,
        ManagedEdgeProcessReleaseCoordinator? edgeReleaseCoordinator,
        RecoveryLockdownActivationJournalInspectionService? activationJournalInspectionService = null)
    {
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
        _transactionStore = transactionStore ?? throw new ArgumentNullException(nameof(transactionStore));
        _bootTimeProvider = bootTimeProvider ?? throw new ArgumentNullException(nameof(bootTimeProvider));
        _effectiveStateVerifier = effectiveStateVerifier ?? throw new ArgumentNullException(nameof(effectiveStateVerifier));
        _readinessCoordinator = readinessCoordinator;
        _restoreExecutor = restoreExecutor;
        _leaseAcceptanceStore = leaseAcceptanceStore;
        _edgeBindingStore = edgeBindingStore;
        _edgeReleaseCoordinator = edgeReleaseCoordinator;
        _activationJournalInspectionService = activationJournalInspectionService;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("ExamGuard Protected Recovery runs only on Windows.");

        _logger.LogInformation("ExamGuard Protected Recovery orchestration worker started.");

        while (!stoppingToken.IsCancellationRequested)
        {
            try { await InspectPendingTransactionAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                _logger.LogCritical(ex, "Recovery inspection failed closed; no unverified release was declared.");
            }

            try { await Task.Delay(PollInterval, stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }

    private async Task InspectPendingTransactionAsync(CancellationToken cancellationToken)
    {
        var manifest = await _transactionStore.ReadActiveAsync(cancellationToken);
        if (manifest is null)
        {
            _logger.LogDebug("No active kiosk recovery transaction exists.");
            return;
        }

        await InspectActivationJournalAsync(manifest, cancellationToken);
        await InspectAcceptedLeaseDeadlineAsync(manifest, cancellationToken);
        await TryReleaseManagedEdgeAsync(manifest, cancellationToken);

        // Reconcile activation evidence after service restart. This path is deliberately
        // read-only: it detects an interrupted lockdown attempt but never resumes policy
        // activation or changes Assigned Access / Keyboard Filter configuration.
        if (_activationJournalInspectionService is not null)
        {
            var activationEntries = await _activationJournalInspectionService.InspectAsync(
                manifest.TransactionId, manifest.DeviceId, manifest.SessionId,
                manifest.AttemptId, cancellationToken);
            if (activationEntries.Count > 0)
            {
                var activationLatest = activationEntries[^1];
                var terminal = activationLatest.Stage is "ActivationCompleted" or
                    "ActivationFailed" or "RollbackCompleted";
                if (!terminal)
                {
                    _logger.LogCritical(
                        "An incomplete Windows lockdown activation journal was found after recovery service inspection. No activation was resumed and no Windows policy was changed. TransactionId={TransactionId}; Stage={Stage}; Sequence={Sequence}.",
                        manifest.TransactionId, activationLatest.Stage, activationLatest.Sequence);
                }
                else
                {
                    _logger.LogInformation(
                        "A terminal Windows lockdown activation journal was inspected and identity-verified. TransactionId={TransactionId}; Stage={Stage}; Sequence={Sequence}.",
                        manifest.TransactionId, activationLatest.Stage, activationLatest.Sequence);
                }
            }
        }

        var journal = await _transactionStore.ReadJournalAsync(manifest.TransactionId, cancellationToken);
        if (journal.Count == 0)
            throw new InvalidDataException("Active recovery transaction has no verified journal history.");

        var latest = journal[^1];
        if (latest.State is "ReleaseRequested" or "EmergencyReleaseRequested")
        {
            if (_readinessCoordinator is null || _restoreExecutor is null)
            {
                _logger.LogCritical(
                    "Signed release intent is recorded but the recovery execution pipeline is not configured. TransactionId={TransactionId}.",
                    manifest.TransactionId);
                return;
            }

            var readiness = await _readinessCoordinator.AssessAsync(manifest, journal, cancellationToken);
            if (!readiness.IsReady)
            {
                _logger.LogWarning(
                    "Release restoration remains blocked by independent acceptance gates. TransactionId={TransactionId}; Reasons={Reasons}.",
                    manifest.TransactionId, string.Join(" | ", readiness.BlockingReasons));
                return;
            }

            var restoring = await _transactionStore.TransitionAsync(
                manifest.TransactionId, "Restoring", cancellationToken);
            journal = await _transactionStore.ReadJournalAsync(manifest.TransactionId, cancellationToken);
            latest = restoring;
            _logger.LogInformation(
                "Signed release intent passed readiness and entered durable restoration. TransactionId={TransactionId}; JournalSequence={Sequence}.",
                manifest.TransactionId, latest.Sequence);
        }

        if (latest.State == "Restoring")
        {
            if (_restoreExecutor is null)
            {
                _logger.LogCritical(
                    "Transaction is Restoring but the restore executor is unavailable. TransactionId={TransactionId}.",
                    manifest.TransactionId);
                return;
            }

            var progress = await _transactionStore.ReadAdapterProgressAsync(manifest.TransactionId, cancellationToken);
            var verified = progress
                .Where(entry => entry.Stage == "VerificationPassed")
                .Select(entry => entry.AdapterId)
                .ToHashSet(StringComparer.Ordinal);

            if (RequiredAdapters.Any(adapter => !verified.Contains(adapter)))
            {
                try
                {
                    var result = await _restoreExecutor.RestoreAsync(
                        new RecoveryRestoreRequest(
                            manifest.TransactionId,
                            manifest.DeviceId,
                            manifest.SessionId,
                            manifest.BaselineSnapshotJson,
                            manifest.BaselineSha256,
                            manifest.AttemptId),
                        cancellationToken);
                    if (!result.RestoredAndVerified ||
                        RequiredAdapters.Any(adapter => !result.RestoredAdapters.Contains(adapter, StringComparer.Ordinal)))
                        throw new InvalidOperationException("Restore executor did not verify every required adapter.");

                    _logger.LogInformation(
                        "Captured Windows baseline was restored and provider-verified. A reboot/sign-in boundary is still required before effective-state verification. TransactionId={TransactionId}; Adapters={Adapters}.",
                        manifest.TransactionId, string.Join(",", result.RestoredAdapters));
                }
                catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
                {
                    // Keep the durable RestoreStarted progress so the idempotent executor
                    // can safely reconcile it after the service restarts.
                    throw;
                }
                catch (Exception ex)
                {
                    _logger.LogCritical(ex,
                        "Windows baseline restoration failed; transaction is being moved to administrator review. TransactionId={TransactionId}.",
                        manifest.TransactionId);
                    await _transactionStore.TransitionAsync(
                        manifest.TransactionId, "RecoveryRequired", CancellationToken.None);
                }
                return;
            }

            // The adapters have only confirmed provider-level state. Completion is
            // forbidden until a subsequent boot and independent behavior evidence.
            var bootTime = await _bootTimeProvider.GetBootTimeUtcAsync(cancellationToken);
            var effective = await _effectiveStateVerifier.VerifyAsync(manifest, journal, bootTime, cancellationToken);
            if (effective.Status == "Verified")
            {
                var completed = await _transactionStore.CompleteVerifiedRestorationAsync(
                    manifest.TransactionId, latest.Sequence, latest.EntrySha256, cancellationToken);
                _logger.LogInformation(
                    "Post-reboot effective Windows state verified and transaction completed. TransactionId={TransactionId}; Adapters={Adapters}; JournalSequence={Sequence}.",
                    manifest.TransactionId, string.Join(",", effective.VerifiedAdapters), completed.Sequence);
            }
            else
            {
                _logger.LogWarning(
                    "Recovery remains active until independent post-reboot evidence is available. TransactionId={TransactionId}; Reasons={Reasons}.",
                    manifest.TransactionId, string.Join(" | ", effective.BlockingReasons));
            }
            return;
        }

        _logger.LogWarning(
            "Unresolved kiosk recovery transaction observed. TransactionId={TransactionId}; DeviceId={DeviceId}; SessionId={SessionId}; State={State}; JournalSequence={Sequence}. No terminal release was declared.",
            manifest.TransactionId, manifest.DeviceId, manifest.SessionId, latest.State, latest.Sequence);
    }


    private async Task InspectActivationJournalAsync(
        RecoveryTransactionManifest manifest, CancellationToken cancellationToken)
    {
        if (_activationJournalInspectionService is null)
            return;

        var entries = await _activationJournalInspectionService.InspectAsync(
            manifest.TransactionId, manifest.DeviceId, manifest.SessionId,
            manifest.AttemptId, cancellationToken);
        if (entries.Count == 0)
            return;

        var disposition = RecoveryLockdownActivationJournalDispositionEvaluator.Evaluate(entries[^1].Stage);
        switch (disposition)
        {
            case RecoveryLockdownActivationJournalDisposition.ActivationVerified:
                _logger.LogInformation(
                    "Windows lockdown activation journal records verified effective behavior. TransactionId={TransactionId}; Stage={Stage}.",
                    manifest.TransactionId, entries[^1].Stage);
                break;
            case RecoveryLockdownActivationJournalDisposition.RollbackVerified:
                _logger.LogInformation(
                    "Windows lockdown activation journal records a completed rollback. TransactionId={TransactionId}.",
                    manifest.TransactionId);
                break;
            case RecoveryLockdownActivationJournalDisposition.RollbackRequired:
            case RecoveryLockdownActivationJournalDisposition.RollbackInProgress:
            case RecoveryLockdownActivationJournalDisposition.RollbackFailed:
            case RecoveryLockdownActivationJournalDisposition.ActivationFailedNeedsReview:
            case RecoveryLockdownActivationJournalDisposition.ActivationInProgress:
                _logger.LogCritical(
                    "Windows lockdown activation is not proven safe and requires recovery review. TransactionId={TransactionId}; Stage={Stage}; Disposition={Disposition}. No Windows policy mutation was attempted by journal inspection.",
                    manifest.TransactionId, entries[^1].Stage, disposition);
                break;
            default:
                throw new InvalidDataException("Unknown activation journal disposition.");
        }
    }

    private async Task TryReleaseManagedEdgeAsync(
        RecoveryTransactionManifest manifest, CancellationToken cancellationToken)
    {
        if (_edgeBindingStore is null || _edgeReleaseCoordinator is null)
            return;

        var record = await _edgeBindingStore.ReadAsync(cancellationToken);
        if (record is null)
            return;

        if (record.TransactionId != manifest.TransactionId ||
            record.DeviceId != manifest.DeviceId ||
            record.SessionId != manifest.SessionId ||
            record.AttemptId != manifest.AttemptId ||
            record.BaselineSha256 != manifest.BaselineSha256)
        {
            _logger.LogCritical(
                "Managed Edge binding does not match the active recovery transaction; release was refused. TransactionId={TransactionId}; BindingTransactionId={BindingTransactionId}.",
                manifest.TransactionId, record.TransactionId);
            return;
        }

        var result = await _edgeReleaseCoordinator.CloseAsync(record.Binding, cancellationToken);
        switch (result.Status)
        {
            case ManagedEdgeProcessReleaseStatus.Terminated:
                _logger.LogInformation(
                    "The exact ExamGuard-managed Edge process was closed after verified release authorization. TransactionId={TransactionId}; ProcessId={ProcessId}.",
                    manifest.TransactionId, record.Binding.ProcessId);
                break;
            case ManagedEdgeProcessReleaseStatus.ProcessNotFound:
                _logger.LogInformation(
                    "The previously bound ExamGuard Edge process is already absent. TransactionId={TransactionId}; ProcessId={ProcessId}.",
                    manifest.TransactionId, record.Binding.ProcessId);
                break;
            case ManagedEdgeProcessReleaseStatus.ReleaseNotAuthorized:
                _logger.LogDebug(
                    "Managed Edge remains active because no signed release intent or expired accepted lease is present. TransactionId={TransactionId}.",
                    manifest.TransactionId);
                break;
            default:
                _logger.LogWarning(
                    "Managed Edge release was refused or failed closed. TransactionId={TransactionId}; Status={Status}; Reason={Reason}.",
                    manifest.TransactionId, result.Status, result.Reason);
                break;
        }
    }

    private async Task InspectAcceptedLeaseDeadlineAsync(
        RecoveryTransactionManifest manifest, CancellationToken cancellationToken)
    {
        if (_leaseAcceptanceStore is null) return;
        var accepted = await _leaseAcceptanceStore.ReadAsync(cancellationToken);
        if (accepted is null) return;

        if (!string.Equals(accepted.TransactionId, manifest.TransactionId, StringComparison.Ordinal) ||
            !string.Equals(accepted.DeviceId, manifest.DeviceId, StringComparison.Ordinal) ||
            !string.Equals(accepted.SessionId, manifest.SessionId, StringComparison.Ordinal) ||
            !string.Equals(accepted.AttemptId, manifest.AttemptId, StringComparison.Ordinal) ||
            !string.Equals(accepted.BaselineSha256, manifest.BaselineSha256, StringComparison.Ordinal))
        {
            _logger.LogCritical(
                "A durable lease acceptance record does not match the active recovery transaction and is ignored. TransactionId={TransactionId}; LeaseTransactionId={LeaseTransactionId}.",
                manifest.TransactionId, accepted.TransactionId);
            return;
        }

        var remaining = accepted.DeadlineUtc - DateTimeOffset.UtcNow;
        if (remaining <= TimeSpan.Zero)
        {
            _logger.LogWarning(
                "Accepted kiosk session deadline has elapsed. The managed Edge release coordinator will close only the exact process binding if all transaction evidence matches. Windows policy restoration remains separately gated. TransactionId={TransactionId}; SessionId={SessionId}; AttemptId={AttemptId}.",
                manifest.TransactionId, manifest.SessionId, manifest.AttemptId);
        }
        else
        {
            _logger.LogDebug(
                "Durable kiosk lease deadline is being observed offline. TransactionId={TransactionId}; RemainingSeconds={RemainingSeconds}.",
                manifest.TransactionId, Math.Ceiling(remaining.TotalSeconds));
        }
    }
}
