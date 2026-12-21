# Time-Bound ExamGuard Windows Kiosk Sessions

## Status

Design specification only. This document does not install, enable, or remotely control Windows kiosk mode. The existing PowerShell preflight remains read-only. A signed Windows endpoint agent and a tested Windows configuration workflow are required before any device can be reported as enrolled or locked down.

## Product requirement

A school computer must be in its ordinary state outside an examination. ExamGuard kiosk restrictions are activated only for an authorized student exam session and are released automatically when the server-authoritative exam deadline is reached and submission has been finalized. Platform Admin must also have an audited emergency release/revoke action.

## Session lifecycle

1. **Idle / ordinary desktop** — no ExamGuard exam kiosk session is active. A dedicated, non-administrator student Windows account is used for exam sessions; a separate administrator recovery account remains available to authorized school IT staff.
2. **Preflight** — the endpoint agent verifies device enrollment, signed policy, supported Windows edition/build, agent health, Edge availability, and the assigned exam account. Failure is fail-closed: do not claim kiosk protection and do not start a protected exam.
3. **Arm session** — the student authenticates to ExamGuard and the server authorizes a specific attempt. The API issues a short-lived, device-bound session authorization containing the attempt ID, device ID, server deadline, and nonce. It must be signed by the backend; no reusable shared secret is embedded in the installer.
4. **Kiosk active** — a least-privilege launcher starts the approved ExamGuard exam URL in Edge kiosk mode. The agent reports authenticated heartbeat and actual process/policy state. Browser fullscreen alone is never reported as OS-level kiosk enforcement.
5. **Deadline / submit** — the server remains authoritative for the deadline and attempt status. The web client submits answers and the API finalizes the attempt. The agent independently enforces the signed deadline using a monotonic clock, so loss of connectivity cannot extend the session indefinitely. The endpoint must not mark an exam submitted merely because the local timer elapsed.
6. **Release** — after receiving a verifiable finalized/expired session state, or reaching the locally cached signed deadline when offline, the agent closes the exam kiosk process and returns the device to the configured ordinary state. The release action is idempotent and logged. The UI must clearly distinguish submitted, expired_pending_sync, and released.
7. **Emergency release** — Platform Admin can issue an authenticated, audited release/revoke command. The agent validates the command, records the actor/reason/time, ends the kiosk session, and reports the result. Local school IT recovery remains possible if the device is offline or the agent fails.

## Important security and reliability rules

- The backend exam attempt deadline and status are authoritative for grading and submission. A local Windows timer is a kiosk-release safety control, not a substitute for server-side auto-submit.
- Never unlock the device early merely because the browser tab closed, a heartbeat was missed, or a student supplied a client-side event.
- Never keep a device locked indefinitely because the network, browser, API, or agent crashed. Use a bounded signed lease/deadline and a documented local recovery procedure.
- Do not run the student exam account as a local Administrator.
- Keep an independent administrator recovery account and test recovery before enabling kiosk on any production school PC.
- Device enrollment uses per-device credentials/certificates with rotation and revocation. Do not place platform-admin credentials, database credentials, or a shared fleet secret in the installer.
- All enrollment, start, stop, release, policy change, and emergency actions are tenant-scoped and audited. Platform-wide enrollment and emergency management are restricted to Platform Admin.
- Treat Windows Home and unsupported/old Windows builds as incompatible unless the exact kiosk configuration has been verified. Do not infer support from the presence of a PowerShell cmdlet.
- The agent must be code-signed, delivered through a versioned installer, securely updated, and protected against downgrade/tampering before production rollout.

## Components still required

- A signed Windows agent/service and least-privilege interactive launcher.
- A supported Windows kiosk configuration profile for each validated edition/build. The implementation must use Microsoft's documented Assigned Access / Edge kiosk deployment path; do not assume Set-AssignedAccess -AppName configures the desktop Edge executable.
- Device enrollment API, one-time enrollment codes, certificate issuance/rotation/revocation, and device-to-institution ownership.
- Attempt-session authorization and server-signed deadline/lease.
- Authenticated agent heartbeat and reported effective kiosk state.
- Idempotent release protocol and audited Platform Admin emergency release.
- Installer packaging, signing, update channel, uninstall/recovery workflow, and automated tests on disposable Windows 10/11 test VMs/devices.

## Acceptance tests before production

1. Outside an exam, the machine returns to the normal desktop and the student account cannot administer Windows.
2. Starting an authorized attempt activates the configured kiosk restrictions and reports verified policy state.
3. A normal server-side submission releases kiosk only after the attempt is finalized.
4. At the server deadline, the attempt is auto-submitted server-side; the endpoint releases kiosk even if the network is unavailable, then syncs the result when connectivity returns.
5. Browser crash, API outage, agent restart, device reboot, clock change, and power loss do not create an indefinite lock or extend the signed session deadline.
6. Platform Admin emergency release is authenticated, audited, and works when online; local recovery works when offline.
7. A non-enrolled or incompatible device is never displayed as protected.
8. Test the full workflow on each supported Windows edition/build with a separate recovery administrator before school-wide deployment.

## Current implementation boundary

The repository currently contains a Platform Admin Kiosk Management planning panel and a read-only PowerShell preflight script. Neither is a Windows kiosk installer, enrollment agent, policy applier, nor remote management service. The current student browser timer and server submission flow do not yet control Windows kiosk state. Keep these distinctions visible in the product until the endpoint components and acceptance tests are complete.