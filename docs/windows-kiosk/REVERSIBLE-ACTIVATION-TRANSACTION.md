# Reversible Windows kiosk activation transaction

## Status

**Design contract only — not an implementation or permission to activate Windows policy.**

The production release-acceptance provider remains fail-closed. The current restore adapters can restore captured baselines only when their safety preconditions are satisfied; they do not yet have a transaction-bound record of the exact ExamGuard lockdown state to distinguish that state from an administrator's later changes. Do not enable Full Lockdown or run policy-changing commands on school devices based on this document.

## Supported deployment profiles

- Windows 11 Pro and Windows 10 Pro: Managed Edge process only. Do not label this Full OS Lockdown.
- Windows Education / Enterprise: Full Lockdown remains unavailable until the activation transaction, recovery path, and real-device acceptance matrix below pass.
- Windows Home: limited support; no Full Lockdown.

## Required transaction model

Activation must be a LocalSystem-owned, single-device, single-session transaction. Every transaction is bound to:

- transaction ID, device ID, institution ID, session ID and exam attempt ID;
- supported Windows edition, build, architecture and servicing state;
- signed, unexpired exam authorization and accepted lease;
- the exact pre-activation baseline snapshot and SHA-256 digest;
- the exact intended ExamGuard-applied Assigned Access configuration and Keyboard Filter rule inventory;
- a monotonic, hash-chained journal.

The baseline and intended lockdown state are different immutable records. Never infer the intended lockdown state from the baseline or from a policy template at restore time.

## Activation state machine

1. `Prepared`: preflight is read-only; both providers and recovery prerequisites are available.
2. `BaselineCaptured`: capture and verify both original provider states; persist the immutable baseline and digest.
3. `ActivationIntentRecorded`: persist the exact intended state and transaction binding before any Windows mutation.
4. `AssignedAccessApplying` / `AssignedAccessApplied`: apply one adapter and verify exact provider read-back.
5. `KeyboardFilterApplying` / `KeyboardFilterApplied`: apply the second adapter and verify exact provider read-back.
6. `ActivationApplied`: both provider states match the transaction's intended state. This is not yet proof of effective user-session behavior.
7. `AwaitingEffectiveVerification`: wait for the required reboot/sign-in boundary where Windows requires it.
8. `Active`: enter only after independent evidence confirms both effective policies and the managed Edge binding for the intended user/session.
9. `RollbackRequested`: entered on any activation failure, expiry, cancellation, or failed post-boot verification.
10. `Restoring`: restore the captured baseline using idempotent, transaction-bound adapters.
11. `BaselineRestored`: both providers match the exact original baseline.
12. `AwaitingRestoreVerification`: wait for any required reboot/sign-in boundary.
13. `Completed`: only after independent post-boundary evidence proves the baseline is effective.

Any unknown, conflicting, tampered, or unprovable state transitions to `RecoveryRequired`; it must not be guessed or overwritten.

## Journal and crash-recovery rules

- Write and fsync each intent before its corresponding OS mutation.
- Record adapter start, completion, verification, failure, and rollback stages separately.
- A crash after an intent may resume only if the adapter can prove the live state is either the exact transaction-intended state or the exact captured baseline. Any third state blocks automated changes.
- A crash after provider write but before journal completion must be reconciled by read-only inspection before retry.
- Never mark an adapter verified from command exit code alone.
- Never mark the transaction complete from provider read-back alone when a reboot/sign-in boundary is required.
- Journal entries must bind transaction, device, session, attempt, adapter, sequence, timestamp and previous-entry hash. Protect the journal from ordinary-user writes and rollback/tampering.
- Do not retry terminal failure states automatically. Require an administrator recovery workflow with clear diagnostics.

## Adapter contract

Each adapter must implement:

- `CaptureBaselineAsync`: read-only and bounded capture of the exact prior state.
- `BuildIntendedState`: deterministic, validated state derived from a pinned policy; no shell interpolation from untrusted input.
- `CanApplyAsync`: read-only capability and conflict check.
- `ApplyIntendedStateAsync`: LocalSystem-only, transaction-bound and idempotent.
- `VerifyIntendedProviderStateAsync`: exact provider read-back.
- `VerifyEffectiveStateWithEvidenceAsync`: independent evidence after the required OS boundary; provider read-back is explicitly insufficient.
- `CanRestoreAsync`: permit restoration only when current state is the exact transaction-applied state or a provably safe interrupted-restore state.
- `RestoreBaselineAsync`: restore only the immutable captured baseline.
- `VerifyBaselineAsync`: exact provider read-back after restore.

The Assigned Access adapter must account for provider configuration application timing. The Keyboard Filter adapter must distinguish feature installation/reboot state from individual rule inventory; it must not silently claim the feature is active merely because rules were written.

## Rollback and recovery behavior

- If the first adapter fails, do not attempt the second adapter; restore the first only if its exact state is provable.
- If the second adapter fails, restore both adapters in reverse activation order, verifying each.
- If rollback is interrupted, resume from the durable journal only after read-only reconciliation.
- If Windows feature enablement requires a reboot, record the pending reboot explicitly and keep the device in a recoverable maintenance state; do not claim lockdown active.
- Recovery must remain available to LocalSystem and an authorized local administrator even if the student shell is restricted.
- Platform Admin emergency release must be signed, institution/device/session scoped, replay-protected, auditable, and must not bypass the local rollback safety checks.
- Never remove or weaken a pre-existing administrator configuration that is not proven to have been applied by this transaction.

## Required automated tests

- Reject unsupported editions/builds/architectures before baseline capture or mutation.
- Reject expired, replayed, wrong-device, wrong-institution, wrong-session and wrong-attempt authorizations.
- Reject missing providers, unavailable recovery service, invalid baseline, or untrusted policy.
- Verify every crash point: before mutation, after intent, after OS mutation, after provider verification, and during rollback.
- Verify rollback ordering and idempotency for both adapters.
- Verify administrator edits and unknown live states block automatic restore.
- Verify journal truncation, reordering, duplicate sequence, hash tampering and illegal transitions block execution.
- Verify cancellation and service restart never lose the durable recovery intent.
- Verify no state is marked Active or Completed from provider read-back alone.
- Verify the exact Managed Edge PID + creation-time + session binding is released only for the matching transaction.

## Required Windows acceptance matrix

Run on isolated, disposable test devices or VMs with a documented recovery path:

- Windows 11 Education and Enterprise, supported builds;
- Windows 10 Education and Enterprise, only where still serviced and explicitly supported;
- Windows 11 Pro and Windows 10 Pro negative tests proving Full Lockdown is rejected and Managed Edge remains the only kiosk profile;
- feature absent, feature enabled, provider unavailable, reboot pending, policy conflict, and interrupted rollback scenarios.

For each accepted configuration, record OS edition/build, feature/provider state, user/session identity, reboot/sign-in boundary, independent effective behavior evidence, rollback result, and recovery operator steps. No production rollout until all required cases pass and are reviewed.

## Explicit non-goals

This design does not promise to block Ctrl+Alt+Del, firmware/boot paths, power controls, remote administration, or every Windows shell surface. Those guarantees require separate threat modelling and Windows edition/device policy validation. Do not describe Managed Edge as Full OS Lockdown.
