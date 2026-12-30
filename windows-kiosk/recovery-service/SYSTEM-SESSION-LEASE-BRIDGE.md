# SYSTEM session-lease bridge — implementation contract

## Status

Design specification only. This document does not enable a service pipe, terminate processes, change Windows policy, or execute a release. The current Windows Agent remains responsible for the interactive Edge kiosk and its local lease timer. The Protected Recovery Service remains a read-only baseline/recovery observer; signed release intents are not executed.

## Current trust boundary

The API issues a device-bound lease with these claims: `v`, `sessionId`, `deviceId`, `attemptId`, `institutionId`, `examId`, `issuedAt`, and `deadline`. The payload is base64url JSON. Its HMAC-SHA-256 key is the UTF-8 bytes of the lowercase hexadecimal SHA-256 digest of the enrolled device token. The Agent verifies the HMAC before using the lease.

The Recovery Service runs as LocalSystem. The device token is stored by the Agent as DPAPI LocalMachine-protected data under the protected ProgramData directory. LocalSystem can access machine-scoped DPAPI data, but the service must not trust an unsigned deadline, a student-supplied timestamp, or an arbitrary process ID.

The existing recovery transaction manifest binds `transactionId`, `deviceId`, and `sessionId`; it does not currently persist `attemptId`. The baseline snapshot also omits `attemptId`. A service lease bridge must close this binding gap before it can accept an exam lease.

## Required design before implementation

1. **Manifest binding:** introduce a versioned manifest schema that stores the attempt ID and validates the exact transaction/device/session/attempt tuple. Keep existing schema v1 readable for diagnostics; do not silently reinterpret old manifests as v2.
2. **Credential handling:** define one service-owned DPAPI read path and file ACL. The SYSTEM service derives the same HMAC key from the enrolled device token. Never place the raw token or derived key in logs, pipe responses, command-line arguments, or student-readable files.
3. **Dedicated IPC:** add a new bounded, local-only named pipe for session-lease handoff. DACL permits only LocalSystem and the configured student SID; reject remote clients; verify the connected caller SID; limit frame size and I/O time. Keep the existing admin recovery pipe separate.
4. **Cryptographic validation:** independently verify the HMAC with constant-time comparison; strictly parse base64url and JSON; reject duplicate/unknown or malformed claims; require supported version, valid UUIDs, matching device/session/attempt/institution/exam bindings, sensible issuance time, and a future deadline. The manifest and lease must agree exactly.
5. **Durable acceptance:** persist the verified lease identity and deadline atomically before acknowledging receipt. On restart, revalidate the persisted record and fail closed if its signature, identity, clock assumptions, or transaction binding cannot be proven.
6. **Deadline execution design:** before any implementation, specify how the SYSTEM service identifies only the managed Edge process belonging to the expected Windows logon session and isolated profile. A PID alone is insufficient because of PID reuse. Do not terminate arbitrary Edge processes or another student's browser.
7. **Release acknowledgement:** record a durable local release outcome before attempting network acknowledgement. Retry server acknowledgement after connectivity returns. Do not claim that an exam was submitted locally; the API remains authoritative for auto-submit and reconciliation.
8. **Emergency path:** retain a separately authorized Platform Admin emergency release, with signed command verification, transaction/session binding, durable audit, and a clear manual recovery path if the service or device fails.

## Required tests

- HMAC valid/invalid, tampered payload, malformed base64url, wrong key, and constant-time signature comparison.
- Every identity mismatch (device, session, attempt, institution, exam, transaction) is rejected.
- Expired lease, future-issued lease beyond allowed clock skew, overflow/invalid deadline, and replayed command are rejected.
- Student SID accepted only for the lease-intake pipe; administrators cannot impersonate the configured student caller through the broker authorization check.
- Oversized, truncated, timed-out, remote, and malformed pipe frames fail closed.
- Crash between validation, durable write, Edge start, Edge close, and network acknowledgement recovers without duplicate or false completion.
- PID reuse, wrong Windows session, wrong Edge profile, and unrelated Edge processes are never terminated.
- Reboot and offline deadline tests run on disposable Windows 10/11 VMs before enabling the service path.

## Explicit non-goals

- This bridge does not enable Assigned Access, Keyboard Filter, Shell Launcher, or any other Windows lockdown policy.
- It does not enable `RecoveryTransactionRestoreExecutor` or change `RestoreExecutionEnabled: false`.
- It does not mark a recovery transaction `Restored` merely because Edge closed.
- It does not replace server-side exam auto-submit or the Platform Admin emergency release path.

## Safe implementation sequence

1. Version and test the transaction manifest binding.
2. Implement the pure lease verifier and cross-runtime fixtures.
3. Implement the SYSTEM pipe with authorization and framing tests.
4. Implement atomic durable lease acceptance and restart/replay tests.
5. Implement a narrowly scoped managed-process release design and Windows VM acceptance tests.
6. Only after independent review, connect the service to the live lease flow. Keep policy restoration separately gated until representative Windows acceptance evidence is approved.
