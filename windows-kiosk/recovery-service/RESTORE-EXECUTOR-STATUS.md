# Recovery transaction restore core

Status: **orchestration core and strict baseline validation implemented; Windows policy restoration is not enabled**.

## What this milestone provides

- Accepts a baseline snapshot as UTF-8 JSON and verifies its SHA-256 against the trusted transaction metadata supplied by the caller.
- Binds the snapshot to the exact transaction, device, and session IDs.
- Rejects unknown/duplicate JSON properties and unknown/duplicate adapter identifiers.
- Requires UTC capture timestamps and validates the exact data-only baseline shape for Assigned Access (`wasConfigured` + original profile XML) and Keyboard Filter (`featureEnabled` + bounded structured rules) before any adapter can be called.
- Rejects malformed, incomplete, or oversized adapter baseline data before the first restore operation.
- Allows only the two planned adapter identifiers: `AssignedAccess` and `KeyboardFilter`.
- Restores in reverse snapshot order and requires each adapter to verify the effective restored state before proceeding.
- Stops immediately on missing adapters, cancellation, adapter failure, or failed postcondition verification. It never reports a successful restore in those cases.

## Deliberate safety boundary

There are currently **no concrete Windows policy adapters**. The new validator is only a schema and safety gate; it does not capture live Windows settings, and its accepted snapshot fields must still be populated by a separately reviewed read-only capture implementation. The service does not register or invoke this executor, and the named pipe continues to return `VerifiedNotExecuted`. This means no Registry, Local Security Policy, Assigned Access, Keyboard Filter, shell, or account settings are changed by this milestone.

The adapter interface contract requires idempotent restoration from the supplied original state only. A future adapter must have a narrowly allowlisted policy surface, inspect effective Windows state, and be tested on each supported Windows edition/build before it can be registered.

## Still required before real restore

1. A strict active-transaction and protected baseline file store with atomic journal updates and ACL verification.
2. Read-only Windows baseline capture for the exact Assigned Access profile and Keyboard Filter feature/rules, followed by concrete, reviewed restore adapters with exact supported setting allowlists.
3. A command dispatcher that accepts only a successfully verified signed command and binds it to the active transaction; Platform Admin emergency release must additionally be authorized and audited server-side.
4. Startup/expiry recovery, reverse-order rollback, interrupted-operation reconciliation, and verified state transitions.
5. Windows 10/11 VM and school-device testing, including reboot, service crash, offline expiry, and technician/admin recovery.

Do not advertise full-device kiosk lockdown or automatic Windows restoration/unlock as available until these gates pass.


## Verified post-reboot completion

The Recovery Worker may append the terminal `Restored` state only after both Assigned Access and Keyboard Filter effective-state adapters verify the captured baseline after the post-reboot gate. The protected store conditionally completes only when the exact `Restoring` journal sequence and entry hash that were verified are still current. Generic transition calls cannot write `Restored`. This does not enable release dispatch or initiate policy restoration. Provider behavior still requires live validation on supported Windows 10/11 editions and physical school devices.
