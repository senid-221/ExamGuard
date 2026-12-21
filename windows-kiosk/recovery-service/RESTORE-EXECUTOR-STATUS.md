# Recovery release coordinator status

## Durable signed release intent

The protected Named Pipe accepts only commands that have passed the signed-envelope verifier and replay reservation. The dispatcher binds each command to the active immutable manifest and verified transaction journal.

For a transaction in `Locked`, a signed `ReleaseExam` or `EmergencyRelease` command now appends the durable `ReleaseRequested` state. A retry while already in `ReleaseRequested` is idempotent and does not append another transition. `GetStatus` remains read-only.

Commands received while `RecoveryRequired` or `Restoring` do not advance the journal. They return a fail-closed status requiring administrator review or indicating that recovery is already in progress.

## Deliberately not enabled

Recording release intent is **not** a Windows release. The dispatcher does not invoke restore adapters, does not change Assigned Access or Keyboard Filter policy, does not request a reboot, and does not mark a transaction `Restored` or `EmergencyReleased`.

The next execution gate remains blocked until all of the following have been validated on representative Windows 10/11 editions and devices:

- complete baseline capture and pre-lockdown readiness verification;
- idempotent restore behavior for both concrete Windows adapters;
- required reboot/sign-in lifecycle behavior;
- independent effective Windows behavior evidence (not provider configuration read-back);
- crash/restart recovery from each durable coordinator stage;
- administrator emergency recovery path.

Normal exam expiry must still auto-submit and request kiosk release only through an authorized signed workflow. It must never create the one-hour account lockout reserved for a second teacher-confirmed integrity incident.

No claim of full Windows kiosk lockdown, automatic restoration, or live-device acceptance is made by this change.
