# Recovery transaction restore core

Status: **strict baseline validation and concrete Windows adapters implemented; release-command execution is deliberately not enabled**.

## Implemented components

- The restore executor validates the baseline snapshot SHA-256, transaction/device/session binding, UTC capture time, exact adapter allowlist, and strict adapter-state schemas.
- The executor restores in reverse snapshot order and resumes from protected per-adapter progress after a service/process crash: an interrupted `RestoreStarted` step is retried through the idempotent adapter contract, `RestoreCompleted` resumes at verification, and `VerificationPassed` steps are skipped. Terminal failure stages require administrator review. Progress is written before and after each operation: `RestoreStarted`, `RestoreCompleted`, then `VerificationPassed` or `VerificationFailed`. A failed restore is recorded as `RestoreFailed`. Its immediate `VerifyBaselineAsync` call is provider/configuration read-back only; it is not proof of effective Windows behavior. It stops on missing adapters, cancellation, journal failure, adapter failure, or failed provider read-back.
- Concrete `WindowsAssignedAccessRestoreAdapter` and `WindowsKeyboardFilterRestoreAdapter` implementations exist and are registered in the Recovery Service host.
- Both adapters require LocalSystem execution and use the bounded PowerShell runner.
- The service captures a read-only baseline candidate, validates it, and persists a protected transaction manifest/journal.
- For a transaction already in `Restoring`, the worker waits for a later boot and calls the separate `VerifyEffectiveStateAsync` adapter contract. The default implementation returns `false`; neither concrete Windows adapter currently implements proven effective-behavior verification. Therefore the worker must remain `RecoveryRequired` and cannot mark a real device `Restored` until dedicated, live-validated implementations exist. The protected store additionally requires durable `VerificationPassed` progress for both adapters.

## Deliberate safety boundary

**The signed release commands are not yet wired to the restore executor. The store now also rejects any new direct `EmergencyReleased` transition: an emergency command must use the same `Restoring` → post-reboot effective verification → `Restored` path as normal expiry.** The named-pipe dispatcher returns `VerifiedNotExecuted` with `ReleaseExecutionNotEnabled` for `ReleaseExam` and `EmergencyRelease`. The registered adapters and executor are not proof that a release request will initiate restoration. The worker only verifies a transaction that is already in the `Restoring` state; it does not initiate the restore operation or change policy.

The kiosk bootstrap currently shipped from the Admin dashboard is a user-context Edge agent bootstrap, not a signed production installer for the protected Recovery Service. Do not advertise full Windows kiosk lockdown or automatic release as production-ready.

## Remaining work before production

1. Follow [EFFECTIVE-STATE-VERIFICATION.md](./EFFECTIVE-STATE-VERIFICATION.md): implement and live-validate dedicated `VerifyEffectiveStateAsync` evidence for Assigned Access and Keyboard Filter, including the correct Windows reboot/sign-in boundary. Provider read-back is insufficient.
2. Wire a verified, authorized, audited release command into a protected restore coordinator that persists the `Restoring` transition before policy mutation and safely handles reboot-required operations. Do not create a separate emergency terminal shortcut.
3. Validate the exact Assigned Access clear/unconfigured operation and Keyboard Filter provider calls against Microsoft-supported APIs on representative Windows editions.
4. Build and sign the Recovery Service installer, provision the public verification key securely, and preserve an independent local administrator recovery path.
5. Run failure-injection tests on disposable Windows 10/11 VMs: interrupted restore, service crash, reboot, expired lease, network loss, missing provider, and technician/admin emergency recovery.
6. Pilot on school-owned devices only after the VM matrix passes; confirm normal Windows use is restored after expiry and emergency release.

## CI scope

GitHub Actions builds the web/API and .NET service, runs automated tests, verifies that kiosk pilot download assets are assembled, and parses top-level PowerShell scripts. These checks do not prove live WMI/CSP behavior, effective keyboard filtering, kiosk shell containment, or physical device recovery.
