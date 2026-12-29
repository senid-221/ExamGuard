# Windows kiosk policy activation gates

Status: **planning and CI safety contract only; no policy activation is enabled**.

## Current verified boundary

The student installer provisions the ExamGuard agent and managed Edge process. It does not apply Assigned Access or Keyboard Filter policy. The recovery service contains restore adapters and a durable recovery journal, but release execution is deliberately not enabled. Provider read-back is not evidence that Windows has applied a policy or completed a post-reboot transition.

## Required implementation sequence

1. **Capture and validate the original state** — record Assigned Access configuration, Keyboard Filter optional-feature state, all supported Keyboard Filter rule classes, Windows edition/build, target account SID, and administrator recovery identity. Reject unknown or partially readable state.
2. **Prepare a signed, device-bound transaction** — bind the baseline hash, device ID, exam/session ID, policy profile, expiry, and recovery plan. Persist the transaction before any Windows policy mutation.
3. **Apply only an edition-supported profile** — use documented Windows management interfaces. Keep administrator recovery exempt and never suppress Ctrl+Alt+Delete or remove the independent administrator path. Windows Pro must not be represented as having Keyboard Filter.
4. **Verify configured state** — read back the exact Assigned Access and Keyboard Filter configuration and compare it to the intended policy. A successful command alone is not a pass.
5. **Verify effective behavior** — test the exact Windows edition/build in a disposable VM, including the required sign-in/reboot boundary, approved key behavior, exam end, service interruption, and normal desktop return.
6. **Prove rollback** — restore the exact captured baseline, verify provider state, cross any required reboot/sign-in boundary, and independently verify normal authorized desktop access. Any mismatch remains RecoveryRequired.
7. **Enable release execution last** — only after automated tests and documented Windows 10/11 edition/build acceptance pass. Never enable it based solely on CI compilation or WMI provider read-back.

## CI contract

Test-KioskPolicyActivationSafetyContract.ps1 prevents accidental activation while the implementation is still in the readiness phase. It asserts that the installer does not mutate Assigned Access or Keyboard Filter, the release provider remains unverified, restore execution remains disabled, and preflight never approves production.

This test is intentionally a temporary safety boundary. It must be revised alongside a separately reviewed implementation when policy activation is ready; it must not be weakened simply to make a build pass.

## Deployment restriction

Do not run policy activation against school-owned devices during development. All destructive or potentially lockout-causing policy tests must use disposable Windows VMs first. A school pilot requires explicit authorization, a known-good local administrator recovery credential, a tested rollback route, and a device-specific acceptance record.