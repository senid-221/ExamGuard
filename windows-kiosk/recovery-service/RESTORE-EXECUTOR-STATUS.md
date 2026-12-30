# Recovery release coordinator status

## Signed release and guarded restoration pipeline

The protected Named Pipe accepts only commands that pass the signed-envelope verifier and replay reservation. The dispatcher binds each command to the active immutable manifest and verified transaction journal.

For a transaction in `Locked`, a signed `ReleaseExam` or `EmergencyRelease` command appends a durable release intent. Retries are idempotent; conflicting normal/emergency intents are rejected. `GetStatus` remains read-only.

The protected Recovery Worker now consumes the durable `ReleaseRequested` / `EmergencyReleaseRequested` states. It:
1. revalidates the immutable baseline hash and the signed release-intent journal tail through `RecoveryReleaseReadinessCoordinator`;
2. refuses to proceed while the production Windows acceptance provider reports any blocker;
3. transitions an accepted transaction to `Restoring`;
4. invokes the idempotent `RecoveryTransactionRestoreExecutor`, which validates the exact baseline, validates durable adapter progress, preflights every pending adapter before mutation, restores in reverse order, and journals each restore/verification stage;
5. leaves the transaction in `Restoring` after provider-level restore verification until a later reboot/sign-in boundary and independent effective-state evidence are available;
6. marks the transaction terminal only through the existing exact-journal-tail post-reboot completion gate.

A restore failure is moved to `RecoveryRequired` for administrator review. Cancellation preserves durable progress so a subsequent service start can reconcile the interrupted operation. No automatic reboot is requested.

## Production remains fail-closed

The production acceptance provider is deliberately unverified and currently blocks all policy restoration. In addition, both concrete Windows adapters still use the interface's fail-closed default for exact lockdown-state preflight and independent effective-state evidence. Therefore the new orchestration wiring does **not** mean live Windows restoration is approved or production-ready.

The following evidence is still required on representative Windows 10/11 editions and devices:

- complete baseline capture and pre-lockdown readiness verification;
- adapter-specific recognition of the exact ExamGuard lockdown state and safe interrupted-restore state;
- idempotent restore behavior for Assigned Access and Keyboard Filter;
- required reboot/sign-in lifecycle behavior;
- independent effective Windows behavior evidence (not provider configuration read-back);
- crash/restart recovery from every durable coordinator stage;
- administrator emergency recovery path.

Normal exam expiry must still auto-submit and request kiosk release only through an authorized signed workflow. It must never create the one-hour account lockout reserved for a second teacher-confirmed integrity incident.

No claim of full Windows kiosk lockdown or live-device acceptance is made by this change.
