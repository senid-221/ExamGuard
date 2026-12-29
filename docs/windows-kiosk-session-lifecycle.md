# Time-Bound ExamGuard Windows Kiosk Sessions

## Current implementation stage

The current Windows pilot includes:

- institution-scoped one-time enrollment tokens and device registration;
- local device proof from the loopback agent before a student attempt is bound to a PC;
- server-calculated attempt deadline and a per-device HMAC-signed lease;
- heartbeat start/release commands and audited emergency release;
- a PowerShell agent that verifies the lease, launches the dedicated Edge profile in fullscreen kiosk mode, and closes only the exact managed Edge process at release;
- a local monotonic deadline plus a Task Scheduler release watchdog;
- clearing the dedicated Edge profile after release so the next student must sign in again;
- a protected LocalSystem recovery service with a read-only baseline capture path, signed release-intent journal, durable adapter progress, and a guarded restore orchestration worker.

This is a Windows pilot implementation, not yet a production Windows lockdown product. A successful build or installer smoke test does not prove that Windows system-wide lockdown or recovery works on a school's devices.

## Protected recovery: implemented boundary and outstanding work

The recovery service can capture and validate the original Assigned Access and Keyboard Filter provider state and persist it as a device/session-bound transaction. The recovery worker is wired to consume signed normal or emergency release intents, evaluate the independent release-readiness gate, and invoke the restore executor only after that gate approves.

Production restoration is deliberately still blocked. The registered production acceptance provider returns blockers until representative Windows 10/11 acceptance is completed. In addition:

- The current kiosk session path does not yet apply an ExamGuard Assigned Access or Keyboard Filter lockdown policy.
- No immutable, transaction-bound snapshot of the exact ExamGuard-applied lockdown state is currently captured.
- The concrete restore adapters do not yet implement the required read-only preflight that distinguishes the exact ExamGuard lockdown state from the captured original baseline or an administrator-modified third state. The adapter interface default therefore rejects restoration.
- The concrete adapters do not yet provide independent post-reboot effective-Windows-behavior evidence. Provider read-back alone is not sufficient.
- No automatic reboot is requested by the recovery worker.

Do not remove these gates or mark a transaction restored by bypassing them. Before system-wide policy can be enabled, the implementation needs a separately reviewed policy-application path that records the exact applied state, proves it is active, and makes recovery idempotent and safe after crashes/restarts. A preflight cannot safely identify an ExamGuard lockdown state that the system never recorded.

### Required future sequence

1. The API authorizes the student attempt and verifies enrolled-device proof.
2. A privileged, authenticated LocalSystem recovery broker receives a short-lived, device/session-bound prepare request. The ordinary kiosk user must not receive SYSTEM or administrator pipe access.
3. The broker captures and validates the original Windows baseline and durably creates a `Captured` transaction bound to the exact device and session.
4. A separately reviewed policy applicator selects only the controls supported by the detected Windows edition, applies the ExamGuard lockdown, and records a cryptographically bound exact applied-state snapshot before the transaction may become `Locked`.
5. If any policy application or verification step fails, the exam must not start; the broker must restore the baseline or enter an explicit administrator-recovery state.
6. On release, the worker validates the signed intent, verifies the live state against the exact applied-state snapshot (or a known interrupted-restore state), restores the original baseline, and records each adapter result durably.
7. After a required reboot/sign-in boundary, independent effective-state evidence must confirm that the original Windows behavior is active before the transaction can be completed.

## Session lifecycle

1. **Idle / ordinary desktop** — a dedicated non-administrator `ExamGuardStudent` account runs the agent. The student opens the ExamGuard desktop shortcut; the browser uses a dedicated profile.
2. **Identity approval** — after teacher approval, the browser calls the loopback agent. The agent returns the device ID and a fresh HMAC challenge proof. The API checks that proof against the enrolled device credential and verifies that the device belongs to the student's institution.
3. **Arm session** — the API verifies the attempt and approved identity, calculates `started_at + duration_minutes`, creates a device-bound kiosk session, and signs a lease using the per-device credential hash.
4. **Kiosk active (current pilot)** — the agent receives the lease over authenticated heartbeat, verifies the signature and device ID, closes its normal Edge process, and starts the same profile at the exact exam route using Edge fullscreen kiosk mode. The browser verifies the active local session before unlocking questions. This is browser-process kiosk behavior, not system-wide Windows lockdown.
5. **Deadline / submit** — the server remains authoritative. The student workspace auto-submits at the deadline; heartbeat also finalizes an expired attempt. A normal time expiry does not block the student's account; the one-hour block is reserved for the configured second suspicious-behavior event. The agent uses a monotonic Stopwatch so a network outage cannot extend the local kiosk window.
6. **Release (current pilot)** — server release, normal submission, expiry, or Platform Admin emergency release closes only the exact managed Edge profile. The profile is cleared, the local desktop is exposed, and the agent acknowledges release. This does not yet mean Assigned Access or Keyboard Filter policies have been restored.
7. **Emergency release** — Platform Admin requests an audited release. The command is delivered on the next authenticated heartbeat. If the reason is emergency release, the server voids the in-progress attempt and records an audit event. Windows policy restoration remains separately gated as described above.

## Windows edition and support profile

The installer/preflight supports recognized Windows client editions for the limited Edge-process kiosk pilot. Support for installing the pilot must not be confused with support for system-wide lockdown.

- Windows Home: limited Edge-process kiosk only; no system-wide Keyboard Filter.
- Windows Pro: limited Edge-process kiosk only; no system-wide Keyboard Filter.
- Windows Education, Enterprise, and supported IoT Enterprise editions: may expose additional Windows kiosk controls, but ExamGuard must detect and validate the actual edition, feature availability, build, and policy state before enabling any such control.
- Unknown editions or indeterminate feature state must fail closed and require manual compatibility review.
- Windows 10 support status must be assessed per device. Standard Windows 10 22H2 support ended on October 14, 2025; the preflight cannot assume that a device has ESU entitlement. Applicable LTSC lifecycle must be checked separately.

## Database and deployment

Apply the migrations required by the deployed API release in the documented migration order. Do not assume a Windows recovery feature is production-ready solely because its database migration or web/API build succeeded. Platform Admin must choose an active institution when creating an enrollment token.

## Windows installation

Prerequisites for the limited pilot:

- A recognized Windows client edition accepted by the current preflight.
- Microsoft Edge installed.
- An enabled local `ExamGuardStudent` account that is not an administrator.
- A separate administrator recovery account.
- Administrator PowerShell for the installer.

Keep `ExamGuard-Kiosk-Agent.ps1` and `Install-ExamGuard-Kiosk.ps1` together. Run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Install-ExamGuard-Kiosk.ps1 -ApiBaseUrl "https://YOUR-EXAMGUARD-DOMAIN" -WebOrigin "https://YOUR-EXAMGUARD-DOMAIN" -EnrollmentToken "ONE-TIME-TOKEN" -KioskUserName "ExamGuardStudent"
```

The installer protects the device credential with Windows DPAPI LocalMachine, restricts the ProgramData ACL to SYSTEM, Administrators, and the dedicated kiosk account, reserves the loopback status URL, and registers an interactive logon task. On the next sign-in as `ExamGuardStudent`, open the ExamGuard desktop shortcut and log in.

## Important boundaries still outstanding

- The PowerShell scripts are not code-signed and are not packaged as a signed MSI/MSIX. Do not roll them out to all school devices yet.
- This stage manages a dedicated Edge process/profile. It does not configure Windows Assigned Access, Shell Launcher, or Keyboard Filter. It cannot guarantee blocking Alt+Tab, Ctrl+Alt+Del, Windows shell access, power controls, or another local administrator.
- The Task Scheduler watchdog is secondary. The monotonic timer in the running agent is the primary offline release. If both the agent and Task Scheduler are disabled, or the PC is forcibly powered off, software cannot promise an exact-time release.
- Browser access to loopback may require local-network permission depending on Edge policy; test the actual managed browser.
- Server auto-submit occurs on the normal submit request or the next authenticated heartbeat after an offline expiry. The local deadline releases the kiosk; it does not itself grade or submit answers.
- GitHub Actions currently validates builds, service tests, package generation, and a disposable Windows-runner smoke test. Those checks do not replace representative Windows 10 and Windows 11 device tests, including recovery after interruption and reboot.
- Before production, test edition-specific capability detection, Edge behavior, dedicated-account permissions, policy application, exact-state preflight, baseline restoration, emergency recovery, reboot, clock changes, offline deadline, and repeated exam sessions on disposable devices.

## Recovery

The current agent does not replace the Windows shell or change the sign-in account. A technician with a separate administrator account can stop the scheduled task and recover the PC. Never make `ExamGuardStudent` an administrator. Do not enable system-wide policy changes until the recovery path has passed the acceptance gates above.
