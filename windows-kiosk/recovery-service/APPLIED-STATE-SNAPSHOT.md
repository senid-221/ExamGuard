# Immutable applied-state snapshot

Status: **snapshot contract and protected store implemented; not connected to a policy applicator**.

## Purpose

A future lockdown applicator must capture the exact Assigned Access and Keyboard Filter provider state that ExamGuard actually applied. The recovery adapters must compare live state with this transaction-bound snapshot before restoring the original baseline. The original baseline alone cannot prove that the current state belongs to ExamGuard.

## Snapshot binding

The immutable snapshot binds:

- transaction, device, session, and attempt identifiers;
- the locally pinned policy identifier and SHA-256 digest;
- the original captured baseline SHA-256 digest;
- the UTC time at which the applied state was observed;
- exact provider state for both Assigned Access and Keyboard Filter;
- a SHA-256 digest of the exact serialized provider-state payload.

Both adapter payloads are checked with the strict baseline state validators. Unknown fields, duplicate adapter identifiers, missing adapters, malformed provider state, mismatched transaction metadata, and payload digest changes are rejected.

## Storage protections

- One immutable snapshot per transaction; duplicate creation is refused.
- Atomic write-through persistence followed by read-back validation.
- Reparse-point and size checks when reading.
- Directory and file ACLs restricted to LocalSystem and local Administrators.
- The payload digest is checked with a fixed-time comparison.

## Safety boundary

This store does not apply Assigned Access or Keyboard Filter, enable Windows features, advance the recovery journal, reboot, or authorize a school-device rollout. It is not yet registered in the production dependency-injection container and has no policy-applicator caller.

Before this snapshot can be trusted in a live transaction, a separately reviewed applicator must capture it directly from Windows after applying the pinned policy, verify provider read-back, and durably persist it before transitioning the transaction to `Locked`. If snapshot persistence or verification fails, the exam must not start and the transaction must remain in an explicit recovery path.

Provider read-back alone is not proof of effective keyboard or shell behavior. Representative disposable Windows 10/11 VM tests, post-reboot effective-state evidence, administrator exemption, emergency breakout, and tested rollback remain mandatory.
