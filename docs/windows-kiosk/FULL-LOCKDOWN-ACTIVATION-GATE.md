# Full Lockdown activation gate

## Current implementation boundary

The recovery service currently has read-only capability/evidence assessment, an immutable activation-intent store, a hash-chained activation journal, baseline restore adapters, and post-reboot effective-state verification. The activation plan intentionally returns `PlanOnly` and `ExecutionEnabled=false`. This is a safety boundary, not a temporary UI setting.

Do not change that boundary until every gate below is implemented and verified on disposable Windows VMs.

## Blocking implementation gaps

1. **Pinned Assigned Access payload** — the policy manifest currently describes only `enabled` and `mode`; it does not carry a complete, validated, device/user-bound Assigned Access configuration. The reference XML templates are explicitly not installer-authorized. Implement a typed profile model, strict XML generation/validation, user SID/account binding, trusted ExamGuard shell/Edge app identity, and exact provider read-back.
2. **Reviewed Keyboard Filter rules** — `ReviewedKeyIdentifiers` is deliberately empty, so the validator rejects all blocked-key identifiers. Build a Microsoft-supported key mapping catalogue, preserve recovery/breakout and administrator exemptions, and add tests for each mapping. Never block Ctrl+Alt+Del.
3. **Transactional activation executor** — implement a LocalSystem-only executor that revalidates authorization, lease, baseline, provider state, and process binding immediately before each mutation; journals before/after every step; is idempotent; and refuses unknown/intervening state.
4. **Feature enablement and reboot continuation** — implement a separately authorized, journaled Keyboard Filter optional-feature enablement path. After reboot, reacquire the service, verify boot identity and transaction binding, reprobe providers, and resume only from a legal journal state.
5. **Rollback correctness** — capture and hash the exact pre-activation state; on any failure restore only when the live state is provably transaction-owned. If state is ambiguous, stop and require administrator recovery rather than overwriting third-party policy.
6. **Effective behavior evidence** — prove the student session actually entered the intended Assigned Access shell and that Keyboard Filter rules are effective after reboot. Provider read-back alone is insufficient.
7. **Installer and operator recovery** — package the service, UI, signed policy, and diagnostics in the installer; provide a documented administrator recovery path and an offline/uninstall rollback path. Do not depend on a student running PowerShell.

## Required acceptance matrix

- Windows 11 Education and Enterprise: clean activation, reboot continuation, exam launch/exit, service crash, power interruption at every journal boundary, rollback.
- Windows 10: only builds with explicitly verified current servicing coverage; do not infer ESU/LTSC status.
- Windows Pro/Home and unsupported editions: must remain on the managed Edge-process profile; never claim native Full Lockdown.
- Missing provider, unsupported build, stale lease, mismatched SID/device/session/attempt, invalid signature, altered baseline, unknown journal transition, and partial provider mutation: fail closed with a clear diagnostic.
- Repeated activation/recovery requests: idempotent; no duplicate profile or rule creation.
- Recovery test: ensure administrator recovery remains possible and no test can strand a physical school device.

## Release rule

A release may report **Full Lockdown ready** only after all gates pass in automated tests and disposable-VM acceptance. Until then, expose the status as **Full Lockdown not yet activated / prerequisites incomplete** and retain the existing managed Edge-process kiosk path. Never silently enable Windows features or apply the reference XML templates.
