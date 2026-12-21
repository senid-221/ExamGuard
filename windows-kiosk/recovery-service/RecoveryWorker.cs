using Microsoft.Extensions.Hosting;

namespace ExamGuard.RecoveryService;

/// <summary>
/// Protected boot-time observer for the journal-backed kiosk transaction store.
/// It validates and reports durable state only; it never mutates Windows policy
/// or invents state transitions when lease metadata is unavailable.
/// </summary>
public sealed class RecoveryWorker : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);
    private readonly ILogger<RecoveryWorker> _logger;
    private readonly IProtectedRecoveryTransactionStore _transactionStore;

    public RecoveryWorker(
        ILogger<RecoveryWorker> logger,
        IProtectedRecoveryTransactionStore transactionStore)
    {
        _logger = logger;
        _transactionStore = transactionStore;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsWindows())
            throw new PlatformNotSupportedException("ExamGuard Protected Recovery runs only on Windows.");

        _logger.LogInformation("ExamGuard Protected Recovery journal observer started.");

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await InspectPendingTransactionAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                // Corrupt or unavailable journal is a hard failure. Never infer a
                // safe state or edit transaction files outside the protected store.
                _logger.LogCritical(ex, "Recovery journal inspection failed closed; no policy mutation was attempted.");
            }

            try
            {
                await Task.Delay(PollInterval, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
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
        _logger.LogWarning(
            "Unresolved kiosk recovery transaction observed. TransactionId={TransactionId}; DeviceId={DeviceId}; SessionId={SessionId}; State={State}; JournalSequence={Sequence}. No Windows policy changes were made.",
            manifest.TransactionId,
            manifest.DeviceId,
            manifest.SessionId,
            latest.State,
            latest.Sequence);
    }
}
