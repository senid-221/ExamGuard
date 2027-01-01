# Full Lockdown live-evidence and transaction contract

Status: design contract for the next implementation slice. This document does not enable Windows policy or change the current PlanOnly release gate.

## Purpose

The prepared profile binding is necessary but not sufficient for activation. A future LocalSystem executor must prove that the student, Windows session, managed Edge process, device, exam attempt, signed authorization, lease, and baseline are still the same immediately before every provider mutation.

## Trust boundaries

- The privileged recovery service is the sole authority for process metadata, Windows token/SID, session ID, boot identity, and provider observations.
- The unprivileged agent may request an operation and report a candidate PID. Its claims are hints, never authoritative evidence.
- Signed policy and signed authorization are verified against locally pinned trust material. A hash alone proves integrity only relative to a trusted digest; it does not establish authorization.
- Student-session IPC may request status or submit a candidate process identifier. It may not invoke policy mutation, rollback, feature enablement, or arbitrary provider operations.
- All provider operations are fixed and typed. No caller-supplied PowerShell, registry path, WMI class, arbitrary XML, or command line is accepted.

## Live evidence contract

A future immutable assessment input should bind, at minimum:

- transaction ID, device ID, session ID, attempt ID, and boot identity;
- student account SID resolved from the live Windows access token;
- Windows session ID obtained by the privileged service;
- Edge PID, process creation timestamp, executable canonical path, signer identity, owner SID, Windows session ID, and isolated profile path;
- accepted server lease identity, expiry, and authorization digest;
- current provider capability and exact normalized before-state digest;
- prepared Assigned Access profile ID and SHA-256 digest.

The service must independently reacquire each live field. It must reject PID reuse (creation-time mismatch), a changed process path/signer, changed owner/session, profile path outside the protected ExamGuard root, SID drift, device/session/attempt mismatch, expired lease, changed boot identity where disallowed, and any mismatch with immutable intent.

## Reassessment and mutation ordering

For each fixed provider operation:

1. Acquire the transaction lock and load immutable intent, journal, prepared artifact, and baseline.
2. Re-verify signed authorization and the accepted lease using trusted local/server evidence.
3. Reacquire live student SID, session, process identity, device identity, boot identity, and provider state.
4. Compare every value to the immutable binding and the immediately preceding accepted state. Any drift aborts before mutation.
5. Persist and verify the exact before-state snapshot. It must be transaction-bound, immutable, size-limited, digest-checked, and protected by SYSTEM/Administrators-only ACLs.
6. Append and durably flush a legal journal intent stage.
7. Invoke exactly one typed provider operation.
8. Independently read back normalized provider state and verify exact transaction ownership.
9. Persist the after-state snapshot and append the verified journal stage.
10. Reassess before the next mutation; never reuse a prior live-evidence result.

Journal-before-mutation is mandatory. A missing or corrupt journal, failed durable write, unknown state, timeout, cancellation, or failed read-back prevents the next operation.

## Snapshot requirements

Before-state and after-state snapshots must include schema version, transaction/device/session/attempt IDs, policy ID and digest, baseline digest, provider identifier, observed timestamp in UTC, normalized exact state, and SHA-256 digest over canonical serialization. Reject unknown schema versions, duplicate snapshots, reparse points, path traversal, ACL drift, oversized content, malformed state, digest mismatch, and transaction mismatch.

A before-state snapshot is immutable. A later observation must be stored as a distinct stage, not overwrite the baseline. Rollback may restore only if the current provider state still matches the exact after-state owned by this transaction. If state is different or ownership cannot be proven, stop and require administrator recovery; never overwrite a third-party administrator policy.

## Reboot continuation

Keyboard Filter feature enablement is a separate privileged transaction with its own explicit authorization and journal stages. Before requesting reboot, persist a continuation record bound to transaction, boot identity, policy digest, baseline digest, and lease/authorization deadlines. On service start after reboot, reacquire boot identity and all evidence, revalidate authorization and lease, inspect exact provider state, and resume only from an explicitly legal journal transition. Unknown or partially applied state goes to RecoveryRequired. Do not automatically reboot-loop.

## Edition and capability policy

- Windows 11 Education/Enterprise and explicitly validated Windows 10 Education/Enterprise/LTSC builds are candidates for native policy acceptance only after disposable-VM tests.
- Windows Home/Pro and unsupported builds remain on the accurately labelled managed Edge-process fallback. Do not enable Keyboard Filter or claim OS-wide lockdown there.
- Preserve Ctrl+Alt+Del, the Windows breakout key, and administrator/recovery access.

## Required test groups

1. Evidence drift: SID, session, PID reuse, process creation time, signer/path, profile root, lease, authorization, boot identity, baseline, device/session/attempt.
2. Ordering: snapshot durable before journal intent; journal intent durable before provider mutation; after-state verified before success stage.
3. Failure injection: crash, cancellation, service restart, disk-full, ACL failure, journal corruption, provider timeout, read-back mismatch, reboot at every stage.
4. Ownership: rollback succeeds only for exact transaction-owned state and refuses externally changed state.
5. IPC: student caller cannot invoke privileged operations; only LocalSystem executor can mutate.
6. VM acceptance: actual student shell behavior, keyboard behavior, recovery, emergency admin access, and uninstall on each supported edition.

## Release gate

Keep the executor unregistered and keep `PlanOnly` / `ExecutionEnabled=false` until the typed adapters, transaction coordinator, reboot continuation, ownership-checked rollback, and disposable-VM acceptance evidence are complete. A green CI run is necessary but not sufficient for Full Lockdown readiness.
