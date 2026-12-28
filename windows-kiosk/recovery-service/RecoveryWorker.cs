using Microsoft.Extensions.Hosting;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Protected boot-time observer. It observes durable kiosk lease deadlines and,
/// for Restoring transactions, performs read-only post-reboot effective-state
/// verification. It never closes Edge or mutates Windows policy.
/// </summary>
public sealed class RecoveryWorker : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);
    private readonly ILogger<RecoveryWorker> _logger;
    private readonly IProtectedRecoveryTransactionStore _transactionStore;
    private readonly IWindowsBootTimeProvider _bootTimeProvider;
    private readonly RecoveryEffectiveStateVerifier _effectiveStateVerifier;
    private readonly IRecoverySessionLeaseAcceptanceStore? _leaseAcceptanceStore;
    private readonly IManagedEdgeProcessBindingStore? _edgeBindingStore;
    private readonly ManagedEdgeProcessReleaseCoordinator? _edgeReleaseCoordinator;

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier)
        : this(logger, transactionStore, bootTimeProvider, effectiveStateVerifier, null)
    {
    }

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier,
        IRecoverySessionLeaseAcceptanceStore? leaseAcceptanceStore)
        : this(logger, transactionStore, bootTimeProvider, effectiveStateVerifier,
            leaseAcceptanceStore, null, null)
    {
    }

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier,
        IRecoverySessionLeaseAcceptanceStore? leaseAcceptanceStore,
        IManagedEdgeProcessBindingStore? edgeBindingStore,
        ManagedEdgeProcessReleaseCoordinator? edgeReleaseCoordinator)
    {
        _logger = logger;
        _transactionStore = transactionStore;
        _bootTimeProvider = bootTimeProvider;
        _effectiveStateVerifier = effectiveStateVerifier;
        _leaseAcceptanceStore = leaseAcceptanceStore;
        _edgeBindingStore = edgeBindingStore;
        _edgeReleaseCoordinator = edgeReleaseCoordinator;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("ExamGuard Protected Recovery runs only on Windows.");

        _logger.LogInformation("ExamGuard Protected Recovery journal and offline lease-deadline observer started.");

        while (!stoppingToken.IsCancellationRequested)
        {
            try { await InspectPendingTransactionAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                _logger.LogCritical(ex, "Recovery inspection failed closed; no policy mutation was attempted.");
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

        await InspectAcceptedLeaseDeadlineAsync(manifest, cancellationToken);
        await TryReleaseManagedEdgeAsync(manifest, cancellationToken);

        var journal = await _transactionStore.ReadJournalAsync(manifest.TransactionId, cancellationToken);
        if (journal.Count == 0)
            throw new InvalidDataException("Active recovery transaction has no verified journal history.");

        var latest = journal[^1];
        if (string.Equals(latest.State, "Restoring", StringComparison.Ordinal))
        {
            var bootTime = await _bootTimeProvider.GetBootTimeUtcAsync(cancellationToken);
            var result = await _effectiveStateVerifier.VerifyAsync(manifest, journal, bootTime, cancellationToken);
            if (result.Status == "Verified")
            {
                var completed = await _transactionStore.CompleteVerifiedRestorationAsync(
                    manifest.TransactionId, latest.Sequence, latest.EntrySha256, cancellationToken);
                _logger.LogInformation(
                    "Post-reboot effective Windows state verified and transaction completed. TransactionId={TransactionId}; Adapters={Adapters}; JournalSequence={Sequence}.",
                    manifest.TransactionId, string.Join(",", result.VerifiedAdapters), completed.Sequence);
            }
            else
            {
                _logger.LogCritical(
                    "Post-reboot recovery remains unresolved. TransactionId={TransactionId}; Status={Status}; Reasons={Reasons}.",
                    manifest.TransactionId, result.Status, string.Join(" | ", result.BlockingReasons));
            }
            return;
        }

        _logger.LogWarning(
            "Unresolved kiosk recovery transaction observed. TransactionId={TransactionId}; DeviceId={DeviceId}; SessionId={SessionId}; State={State}; JournalSequence={Sequence}. No Windows policy changes were made.",
            manifest.TransactionId, manifest.DeviceId, manifest.SessionId, latest.State, latest.Sequence);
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
