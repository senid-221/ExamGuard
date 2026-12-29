# Signed Windows lockdown authorization — verification boundary

This change adds a cryptographic verifier for a future server-issued lockdown authorization. It is deliberately not a policy executor.

## Claims bound by the signature

The RSA-PSS/SHA-256 signed payload binds:
- transaction, device, session, and exam-attempt UUIDs;
- the SHA-256 digest of the already captured recovery baseline;
- the exact locally approved policy ID and policy-manifest SHA-256 digest;
- issue and expiry timestamps (maximum authorization lifetime: ten minutes).

The verifier requires the caller to supply a baseline returned by
`RecoveryBaselinePreLockdownVerifier`, plus the locally approved policy ID and
digest. It rejects identity drift, baseline drift, policy-digest mismatch, malformed
or duplicate claims, unknown claims, invalid signatures, expired authorizations,
and oversized/non-canonical envelope segments.

## Safety boundary

- The verifier does not capture a baseline, advance the transaction journal, enable
  the Windows Keyboard Filter feature, add or remove key rules, configure Assigned
  Access, request a reboot, or report that any shortcut is blocked.
- Registration in dependency injection only makes the verifier available. No
  dispatcher or installer invokes it yet.
- No backend endpoint currently issues this new authorization envelope, and no
  production policy manifest is approved by this change.
- The authorization verifier must be integrated with durable accepted-session-lease
  checks and a fail-closed policy activation transaction before any Windows mutation
  can be considered.
- Administrator exemption and the five-press breakout key must remain preserved.
  Ctrl+Alt+Del must not be added to a blocked-key policy.
- Tests use an ephemeral in-memory RSA key and do not touch Windows policy.

This is a cryptographic building block only. It is not evidence of kiosk lockdown,
not a release-ready installer, and not approval to deploy to school-owned devices.
