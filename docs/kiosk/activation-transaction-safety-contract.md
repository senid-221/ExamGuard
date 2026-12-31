# ExamGuard Windows Lockdown Activation Transaction Contract

> Status: implementation contract only. This document does not enable lockdown or authorize Windows policy changes.

## Existing components to reuse

The recovery service already contains:
- RecoveryLockdownActivationAssessmentCoordinator for signed evidence, live Managed Edge binding, and read-only Windows capability assessment.
- RecoveryLockdownIntentPersistenceCoordinator for immutable intent persistence and the initial journal event.
- RecoveryLockdownActivationJournalStore for protected, durable, hash-chained journal storage.
- RecoveryLockdownActivationJournalDispositionEvaluator for classifying activation and rollback states.
- RecoveryTransactionRestoreExecutor and RecoveryWorker for the existing recovery/restore path.

Do not create parallel stores or duplicate these responsibilities.

## Missing implementation boundary

The missing piece is a transaction coordinator that consumes a persisted intent and orchestrates explicitly allow-listed Windows policy adapters. The coordinator must not accept arbitrary PowerShell, shell commands, registry paths, WMI queries, or policy payloads from the student session or remote API.

Each adapter must expose a fixed operation set for one provider (Assigned Access or Keyboard Filter), report the observed state, and support restoring only a state whose ownership can be proven. Unsupported or ambiguous state must stop the transaction and require administrator recovery.

## Required transaction rules

1. Require LocalSystem execution and independently authorize the IPC caller. Student-session IPC may request only a constrained, signed exam operation; it must never submit arbitrary privileged commands.
2. Revalidate the immutable intent, signed authorization, accepted lease deadline, device/session/student SID, baseline digest, Windows edition/build, provider state, and exact live Managed Edge process binding immediately before every policy mutation.
3. Capture the exact pre-activation provider state and its digest before the first mutation. Reject reparse points, unexpected provider state, unknown schema versions, and baseline drift.
4. Append and durably flush the corresponding ApplyStarted journal event before each mutation. Apply only the adapter operation bound to the signed policy and persisted intent.
5. Read back provider configuration and effective behavior after each operation. Append completion evidence only after independent read-back verification.
6. Treat process interruption at any stage as an incomplete transaction. On restart, reconcile observed Windows state against the journal and intent; never infer success from a Started event.
7. Feature enablement and reboot are a separately authorized phase. Before resuming after reboot, verify transaction/attempt identity, boot identity, lease and authorization deadlines, baseline, providers, SID, and live Edge binding. Expired or mismatched evidence must not resume.
8. Roll back only changes whose ownership and before-state are cryptographically/structurally bound to this transaction. If ownership is uncertain, stop and request administrator recovery rather than overwriting external configuration.
9. Preserve Ctrl+Alt+Del and administrator/recovery access. Do not claim shortcut suppression beyond documented, edition-supported Keyboard Filter behavior verified on target Windows builds.
10. Keep RecoveryLockdownActivationPlan at PlanOnly and ExecutionEnabled=false until unit tests, supported-edition disposable-VM tests, interruption/reboot/rollback tests, installer CI, and clean-uninstall tests all pass.

## Minimum test matrix

- Replay and idempotency at every journal stage.
- Authorization tampering, lease expiry during capability probing, device/session/SID mismatch, and Edge PID/process-creation-time/session mismatch.
- Baseline drift and provider drift immediately before mutation.
- Journal write interruption, duplicate append, malformed/tampered journal, and service restart after every Started event.
- Feature enablement, reboot continuation, changed boot identity, and expiry while rebooting.
- Rollback of owned changes and refusal to restore ambiguous or externally modified state.
- Windows 11 Education/Enterprise (supported target), Windows 10 only where servicing and required provider capabilities are verified, and explicit unsupported-edition behavior including Home/Pro.
- Student shell behavior, exam start/exit, service crash/power interruption, administrator recovery, and clean uninstall.

## Release gate

A successful build or unit-test run alone is not sufficient to enable Full Lockdown. Activation remains disabled until the full disposable-VM acceptance evidence is reviewed. No production school device should be used as the first activation test.