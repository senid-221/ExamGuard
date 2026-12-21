using Microsoft.Extensions.Hosting;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Protected boot-time observer. For Restoring transactions it performs read-only
/// post-reboot effective-state verification. It never restores policy or advances
/// the transaction journal; a separate reviewed workflow must handle state changes.
/// </summary>
public sealed class RecoveryWorker : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);
    private readonly ILogger<RecoveryWorker> _logger;
    private readonly IProtectedRecoveryTransactionStore _transactionStore;
    private readonly IWindowsBootTimeProvider _bootTimeProvider;
    private readonly RecoveryEffectiveStateVerifier _effectiveStateVerifier;

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore,
        IWindowsBootTimeProvider bootTimeProvider,
        RecoveryEffectiveStateVerifier effectiveStateVerifier)
    {
        _logger = logger;
        _transactionStore = transactionStore;
        _bootTimeProvider = bootTimeProvider;
        _effectiveStateVerifier = effectiveStateVerifier;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("ExamGuard Protected Recovery runs only on Windows.");

        _logger.LogInformation("ExamGuard Protected Recovery journal observer started.");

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
}
