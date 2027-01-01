# Full Lockdown activation gate

## Current implementation boundary

The recovery service currently has read-only capability/evidence assessment, an immutable activation-intent store, a hash-chained activation journal, baseline restore adapters, and post-reboot effective-state verification. The activation plan intentionally returns `PlanOnly` and `ExecutionEnabled=false`. This is a safety boundary, not a temporary UI setting.

Do not change that boundary until every gate below is implemented and verified on disposable Windows VMs.

## Blocking implementation gaps

1. **Pinned Assigned Access payload** — typed XML generation, local account-to-SID resolution, SHA-256 artifact integrity, and a read-only preparation guard exist. The guard verifies the exact authorized student SID, exam URL, Edge executable, profile ID, immutable transaction intent, baseline digest, and authorization/lease deadlines. The profile is not yet durably bound to signed policy authorization and is not applied. Still required: durable artifact persistence, signed digest binding, trusted ExamGuard shell/Edge app identity, and exact provider read-back.
2. **Reviewed Keyboard Filter identifiers** — `ReviewedKeyIdentifiers` now contains a limited catalogue of Microsoft-documented `WEKF_PredefinedKey.Id` values: `Alt+F4`, `Ctrl+F4`, `Alt+Space`, `Ctrl+Esc`, `Alt+Tab`, `Shift+Ctrl+Esc`, `Win+E`, `Win+R`, `Win+Tab`, `Win+D`, and `Win+M`. This is input validation only; it does not enable Keyboard Filter, prove each rule's behavior, or authorize applying rules. Preserve Ctrl+Alt+Del, the Windows breakout key, and administrator/recovery access. Each candidate requires disposable-VM behavior and rollback tests.
3. **Transactional activation executor** — not implemented or registered in `Program.cs`. Implement a LocalSystem-only executor that consumes the prepared profile binding, revalidates signed authorization, lease, baseline, provider state, student SID/session, and managed Edge process binding immediately before each mutation; journals before/after every step; is idempotent; and refuses unknown/intervening state. The current preparation guard is read-only and must not be treated as activation.
4. **Feature enablement and reboot continuation** — implement a separately authorized, journaled Keyboard Filter optional-feature enablement path. After reboot, reacquire the service, verify boot identity and transaction binding, revalidate authorization/lease, reprobe providers, and resume only from a legal journal state.
5. **Rollback correctness** — capture and hash the exact pre-activation state; on any failure restore only when the live state is provably transaction-owned. If state is ambiguous, stop and require administrator recovery rather than overwriting third-party policy.
6. **Effective behavior evidence** — prove the student session actually entered the intended Assigned Access shell and that Keyboard Filter rules are effective after reboot. Provider read-back alone is insufficient.
7. **Installer and operator recovery** — package the service, UI, signed policy, and diagnostics in the installer; provide a documented administrator recovery path and an offline/uninstall rollback path. Do not depend on a student running PowerShell.

## Completed preparation safeguards

- `AssignedAccessProfileArtifactFactory` resolves the local account to its Windows SID and refuses an authorization SID mismatch.
- Profile XML is integrity-protected with SHA-256 and re-parsed by `RecoveryLockdownActivationPreparationGuard` before any future executor may consume it.
- The guard rejects SID mismatch, exam URL mismatch, malformed/tampered XML, mismatched profile/account/Edge path, and expired authorization or lease.
- The Keyboard Filter identifier catalogue rejects unknown identifiers; this is not a policy application capability.
- These safeguards do not write Windows policy, enable Keyboard Filter, or reboot.

## Required acceptance matrix

- Windows 11 Education and Enterprise: clean activation, reboot continuation, exam launch/exit, service crash, power interruption at every journal boundary, rollback.
- Windows 10: only builds with explicitly verified current servicing coverage; do not infer ESU/LTSC status.
- Windows Pro/Home and unsupported editions: must remain on the managed Edge-process profile; never claim native Full Lockdown.
- Missing provider, unsupported build, stale lease, mismatched SID/device/session/attempt, invalid signature, altered baseline, unknown journal transition, and partial provider mutation: fail closed with a clear diagnostic.
- Repeated activation/recovery requests: idempotent; no duplicate profile or rule creation.
- Recovery test: ensure administrator recovery remains possible and no test can strand a physical school device.
- Installer lifecycle: install, upgrade, repair, service interruption, emergency administrator recovery, and uninstall/rollback.

## Release rule

A release may report **Full Lockdown ready** only after all gates pass in automated tests and disposable-VM acceptance, with retained evidence for each supported Windows edition/build. Until then, expose the status as **Full Lockdown not yet activated / prerequisites incomplete** and retain the existing managed Edge-process kiosk path. Never silently enable Windows features or apply the reference XML templates.
