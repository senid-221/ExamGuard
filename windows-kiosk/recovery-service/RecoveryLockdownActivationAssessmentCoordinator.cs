namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationAssessment(
    VerifiedLockdownActivationEvidence Evidence,
    WindowsKioskCapabilityReport Capabilities,
    RecoveryLockdownActivationPreflightResult Decision);

/// <summary>
/// Joins the cryptographically verified session/policy/baseline evidence with
/// a fresh read-only Windows capability probe. This is an assessment endpoint
/// only: it never invokes policy adapters, advances the recovery journal,
/// enables optional features, or reboots the device.
/// </summary>
public sealed class RecoveryLockdownActivationAssessmentCoordinator : IRecoveryLockdownActivationAssessor
{
    private readonly RecoveryLockdownEvidenceCoordinator _evidenceCoordinator;
    private readonly WindowsKioskCapabilityProbe _capabilityProbe;

    public RecoveryLockdownActivationAssessmentCoordinator(
        RecoveryLockdownEvidenceCoordinator evidenceCoordinator,
        WindowsKioskCapabilityProbe capabilityProbe)
    {
        _evidenceCoordinator = evidenceCoordinator
            ?? throw new ArgumentNullException(nameof(evidenceCoordinator));
        _capabilityProbe = capabilityProbe
            ?? throw new ArgumentNullException(nameof(capabilityProbe));
    }

    public async Task<RecoveryLockdownActivationAssessment> AssessAsync(
        ReadOnlyMemory<byte> manifestBytes,
        string locallyPinnedPolicyId,
        string locallyPinnedPolicySha256,
        string signedAuthorizationEnvelope,
        string expectedDeviceId,
        string expectedSessionId,
        DateTimeOffset nowUtc,
        bool? windows10SecurityUpdatesConfirmed = null,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();

        // The capability probe is told that the baseline is verified only after
        // the coordinator has independently re-read and verified the protected
        // Captured journal record, snapshot hash, device, session and attempt.
        var evidence = await _evidenceCoordinator.VerifyAsync(
            manifestBytes,
            locallyPinnedPolicyId,
            locallyPinnedPolicySha256,
            signedAuthorizationEnvelope,
            expectedDeviceId,
            expectedSessionId,
            nowUtc,
            cancellationToken);

        var capabilities = await _capabilityProbe.ProbeAsync(
            baselineVerified: true,
            edgeProcessRecoveryVerified: false,
            windows10SecurityUpdatesConfirmed: windows10SecurityUpdatesConfirmed,
            cancellationToken: cancellationToken);

        var decision = RecoveryLockdownActivationPreflight.Evaluate(
            evidence,
            capabilities.Facts,
            nowUtc);

        return new RecoveryLockdownActivationAssessment(evidence, capabilities, decision);
    }
}
