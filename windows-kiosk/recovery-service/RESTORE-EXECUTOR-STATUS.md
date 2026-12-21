# Recovery transaction restore core

Status: **orchestration core implemented; Windows policy restoration is not enabled**.

## What this milestone provides

- Accepts a baseline snapshot as UTF-8 JSON and verifies its SHA-256 against the trusted transaction metadata supplied by the caller.
- Binds the snapshot to the exact transaction, device, and session IDs.
- Rejects unknown/duplicate JSON properties and unknown/duplicate adapter identifiers.
- Allows only the two planned adapter identifiers: `AssignedAccess` and `KeyboardFilter`.
- Restores in reverse snapshot order and requires each adapter to verify the effective restored state before proceeding.
- Stops immediately on missing adapters, cancellation, adapter failure, or failed postcondition verification. It never reports a successful restore in those cases.

## Deliberate safety boundary

There are currently **no concrete Windows policy adapters**. The service does not register or invoke this executor, and the named pipe continues to return `VerifiedNotExecuted`. This means no Registry, Local Security Policy, Assigned Access, Keyboard Filter, shell, or account settings are changed by this milestone.

The adapter interface contract requires idempotent restoration from the supplied original state only. A future adapter must have a narrowly allowlisted policy surface, inspect effective Windows state, and be tested on each supported Windows edition/build before it can be registered.

## Still required before real restore

1. A strict active-transaction and protected baseline file store with atomic journal updates and ACL verification.
2. Concrete, reviewed Assigned Access and Keyboard Filter adapters with exact supported setting allowlists.
3. A command dispatcher that accepts only a successfully verified signed command and binds it to the active transaction; Platform Admin emergency release must additionally be authorized and audited server-side.
4. Startup/expiry recovery, reverse-order rollback, interrupted-operation reconciliation, and verified state transitions.
5. Windows 10/11 VM and school-device testing, including reboot, service crash, offline expiry, and technician/admin recovery.

Do not advertise full-device kiosk lockdown or automatic Windows restoration/unlock as available until these gates pass.
