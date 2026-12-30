namespace ExamGuard.RecoveryService;

public sealed record RecoveryLockdownActivationAssessment(
    VerifiedLockdownActivationEvidence Evidence,
    WindowsKioskCapabilityReport Capabilities,
    RecoveryLockdownActivationPreflightResult Decision);

/// <summary>
/// Joins signed policy/session/baseline evidence with fresh Windows capabilities
/// and an independently re-read live Managed Edge process binding. Assessment
/// remains read-only and never applies policy or reboots the device.
/// </summary>
public sealed class RecoveryLockdownActivationAssessmentCoordinator : IRecoveryLockdownActivationAssessor
{
    private readonly RecoveryLockdownEvidenceCoordinator _evidenceCoordinator;
    private readonly WindowsKioskCapabilityProbe _capabilityProbe;
    private readonly IManagedEdgeProcessBindingStore _bindingStore;
    private readonly IManagedEdgeProcessController _processController;
    private readonly string _studentSid;
    private readonly string _deviceId;
    private readonly IReadOnlyCollection<string> _trustedEdgePaths;

    public RecoveryLockdownActivationAssessmentCoordinator(
        RecoveryLockdownEvidenceCoordinator evidenceCoordinator,
        WindowsKioskCapabilityProbe capabilityProbe,
        IManagedEdgeProcessBindingStore bindingStore,
        IManagedEdgeProcessController processController,
        string studentSid,
        string deviceId,
        IReadOnlyCollection<string> trustedEdgePaths)
    {
        _evidenceCoordinator = evidenceCoordinator
            ?? throw new ArgumentNullException(nameof(evidenceCoordinator));
        _capabilityProbe = capabilityProbe
            ?? throw new ArgumentNullException(nameof(capabilityProbe));
        _bindingStore = bindingStore
            ?? throw new ArgumentNullException(nameof(bindingStore));
        _processController = processController
            ?? throw new ArgumentNullException(nameof(processController));
        _studentSid = studentSid?.Trim() ?? "";
        _deviceId = deviceId?.Trim() ?? "";
        _trustedEdgePaths = trustedEdgePaths
            ?? throw new ArgumentNullException(nameof(trustedEdgePaths));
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

        var evidence = await _evidenceCoordinator.VerifyAsync(
            manifestBytes,
            locallyPinnedPolicyId,
            locallyPinnedPolicySha256,
            signedAuthorizationEnvelope,
            expectedDeviceId,
            expectedSessionId,
            nowUtc,
            cancellationToken);

        // Re-read the SYSTEM-protected binding and query the exact PID through
        // the privileged controller. A persisted binding without a matching live
        // process is not sufficient evidence for activation.
        var edgeBinding = await _bindingStore.ReadAsync(cancellationToken);
        var edgeProcessRecoveryVerified = false;
        if (edgeBinding is not null &&
            string.Equals(_deviceId, expectedDeviceId, StringComparison.Ordinal))
        {
            var liveProcess = await _processController.GetSnapshotAsync(
                edgeBinding.Binding.ProcessId, cancellationToken);
            edgeProcessRecoveryVerified = ManagedEdgeProcessBindingEvidenceVerifier.Verify(
                edgeBinding,
                evidence,
                liveProcess,
                _studentSid,
                _deviceId,
                _trustedEdgePaths,
                nowUtc);
        }

        var capabilities = await _capabilityProbe.ProbeAsync(
            baselineVerified: true,
            edgeProcessRecoveryVerified: edgeProcessRecoveryVerified,
            windows10SecurityUpdatesConfirmed: windows10SecurityUpdatesConfirmed,
            cancellationToken: cancellationToken);

        var decision = RecoveryLockdownActivationPreflight.Evaluate(
            evidence,
            capabilities.Facts,
            nowUtc);

        return new RecoveryLockdownActivationAssessment(evidence, capabilities, decision);
    }
}
