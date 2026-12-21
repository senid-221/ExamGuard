# Protected transaction manifest and journal store

Status: **durable store implementation added; not wired into kiosk policy execution**.

## Guarantees
- Stores one active transaction pointer and an immutable baseline manifest under
  `%ProgramData%\\ExamGuard\\Recovery\\Transactions`.
- Protects the store directory and files with explicit SYSTEM and local Administrators
  Full Control ACLs; inherited permissions are removed.
- Validates the baseline SHA-256 before accepting a manifest and again when reading it.
- Uses a named mutex to serialize store operations.
- Writes manifest and active-pointer files through flushed temporary files followed by
  atomic rename.
- Appends state transitions to a per-transaction JSONL journal. Each entry includes a
  sequence number and SHA-256 link to the preceding entry; a malformed or altered final
  entry fails closed.
- Allows only the finite state vocabulary in the implementation. Only `Restored` and
  `EmergencyReleased` clear the active pointer.

## Integration boundary
This store is not yet called by the named-pipe command handler or recovery worker. The
named pipe continues to answer `VerifiedNotExecuted`; no Windows policy is changed.
The manifest's creator must still be a trusted capture component, and future integration
must bind it to the verified device identity and active exam session. Journal verification
of the complete history, legal state-transition graph enforcement, crash reconciliation,
and rollback are required before production use.

No claim is made that kiosk lockdown or automatic Windows restore/unlock is ready.
