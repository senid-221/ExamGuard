namespace ExamGuard.RecoveryService;

/// <summary>
/// Re-verifies a persisted Managed Edge binding against the current accepted
/// lockdown evidence and a fresh privileged process snapshot. A stored record
/// alone is never treated as proof that the process is still alive or unchanged.
/// </summary>
public static class ManagedEdgeProcessBindingEvidenceVerifier
{
    public static bool Verify(
        ManagedEdgeProcessBindingRecord? record,
        VerifiedLockdownActivationEvidence evidence,
        ManagedEdgeProcessSnapshot? liveProcess,
        string expectedStudentSid,
        string expectedDeviceId,
        IReadOnlyCollection<string> trustedEdgeExecutablePaths,
        DateTimeOffset nowUtc)
    {
        ArgumentNullException.ThrowIfNull(evidence);
        ArgumentNullException.ThrowIfNull(trustedEdgeExecutablePaths);

        if (record is null || liveProcess is null)
            return false;

        if (nowUtc.Offset != TimeSpan.Zero ||
            !string.Equals(record.TransactionId, evidence.AcceptedLease.TransactionId, StringComparison.Ordinal) ||
            !string.Equals(record.DeviceId, expectedDeviceId, StringComparison.Ordinal) ||
            !string.Equals(record.DeviceId, evidence.AcceptedLease.DeviceId, StringComparison.Ordinal) ||
            !string.Equals(record.SessionId, evidence.AcceptedLease.SessionId, StringComparison.Ordinal) ||
            !string.Equals(record.AttemptId, evidence.AcceptedLease.AttemptId, StringComparison.Ordinal) ||
            !string.Equals(record.BaselineSha256, evidence.AcceptedLease.BaselineSha256, StringComparison.Ordinal) ||
            evidence.AcceptedLease.DeadlineUtc <= nowUtc ||
            record.AcceptedAtUtc > nowUtc ||
            record.AcceptedAtUtc > evidence.AcceptedLease.DeadlineUtc ||
            !string.Equals(record.Binding.OwnerSid, expectedStudentSid, StringComparison.Ordinal))
            throw new InvalidDataException("Persisted Managed Edge binding does not match the current accepted exam transaction.");

        if (!ManagedEdgeProcessIdentityMatcher.Matches(record.Binding, liveProcess))
            throw new InvalidDataException("The live Edge process no longer matches its persisted PID, creation time, session, owner, executable, or isolated profile.");

        var executable = Path.GetFullPath(liveProcess.ExecutablePath);
        var trusted = trustedEdgeExecutablePaths.Any(path =>
        {
            try
            {
                return string.Equals(Path.GetFullPath(path), executable,
                    StringComparison.OrdinalIgnoreCase);
            }
            catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
            {
                return false;
            }
        });

        if (!trusted)
            throw new InvalidDataException("The live Edge executable is outside the approved Microsoft Edge installation paths.");

        return true;
    }
}
