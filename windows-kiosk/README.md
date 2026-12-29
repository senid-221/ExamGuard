# ExamGuard Windows Kiosk Preflight

This is the read-only compatibility check for the ExamGuard Windows kiosk package.

## Protected Recovery Service preparation

A separate pilot installer is available at [Install-ExamGuard-RecoveryService.ps1](Install-ExamGuard-RecoveryService.ps1), with prerequisites and commands in [recovery-service/INSTALLATION.md](recovery-service/INSTALLATION.md). This installs the LocalSystem baseline-capture service only. It does not complete the API-to-Agent signed prepare/acknowledgement handshake, and it does not enable Windows lockdown. Keep the student exam-start API gate closed until that handshake is implemented and verified.

## What it checks
- Windows version, build, architecture, and edition ID
- Whether Microsoft Edge is installed and its version
- Whether the local PowerShell session exposes the Assigned Access cmdlet
- Whether Windows reports camera devices
- Whether the script is running with administrator rights
- Whether the Windows edition supports Assigned Access and Keyboard Filter

## Current installer boundary
The current installer creates a dedicated standard student account workflow and starts a separate ExamGuard-managed Microsoft Edge process. It does **not** configure Windows Assigned Access or Keyboard Filter.

On Windows 11 Pro, this means **Edge-process kiosk mode only**, not full operating-system lockdown. The browser is launched in kiosk fullscreen for the exam session and closed on release. Windows shortcuts and access outside that browser are not comprehensively blocked.

Windows 11 Pro supports Assigned Access, but the current installer does not configure it. Keyboard Filter is not a supported feature on standard Windows 11 Pro. Do not infer feature availability from a provider/CSP query or from the presence of a similarly named setting.

## Institution kiosk exit passcode

During an active managed Edge exam session, the Windows agent detects when the managed kiosk Edge process has exited and displays a native Windows passcode dialog. The six-digit passcode is verified by the API against the enrolled device's institution record. A successful verification authorizes release of that kiosk session and is audit logged. Invalid attempts are audit logged and limited to five per session in a rolling 15-minute window.

If the API is unavailable, the dialog cannot be displayed, or verification fails, the agent does not release the session and attempts to reopen the managed Edge exam. This is an exit/reopen safeguard; it does not by itself block Windows system shortcuts or guarantee that every OS-level exit path is intercepted. Full system-wide shortcut filtering still requires a separately deployed and tested supported Windows Keyboard Filter policy.

## What this preflight does not do
- It does not enable Assigned Access or Edge kiosk mode.
- It does not create or modify Windows accounts.
- It does not block keyboard shortcuts, app switching, minimize, maximize, or close.
- It does not enroll the device or contact the ExamGuard server.
- It does not upload the generated report.

## Run
Open PowerShell on the school-owned Windows PC and run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\ExamGuard-Kiosk-Preflight.ps1
```

The JSON report is saved to the current user's Desktop as `ExamGuard-Kiosk-Preflight.json`.
To choose another report path:

```powershell
.\ExamGuard-Kiosk-Preflight.ps1 -OutputPath C:\ExamGuard\preflight.json
```

## Windows 10 and Windows 11 support policy

The preflight detects Windows 10 versus Windows 11 from the OS build and evaluates the installed edition independently. The supported profile is selected from the actual edition, not from the institution's preferred Windows label.

- Windows 11 Pro and Windows 10 Pro: Edge-process kiosk only with the current installer; do not claim system-wide shortcut filtering.
- Education and Enterprise editions: Keyboard Filter may be available by edition, but it is not configured by the current installer. A separate policy deployment and recovery test is required before it can be used.
- Windows Home: supported for the limited ExamGuard-managed Edge-process kiosk profile only; Assigned Access and Keyboard Filter are not configured by the current installer, and system-wide shortcut filtering is not provided.
- Windows 10 standard 22H2 reached end of support on 2025-10-14. Devices must have a verified ESU entitlement or an applicable LTSC lifecycle before being considered for a pilot. Preflight cannot infer ESU entitlement.
- Windows 11 devices still require build-specific servicing verification.

A positive preflight result is not production approval. The report must be reviewed and the exact device must pass release and recovery tests.

## Windows 11 Pro pilot acceptance
1. Use a disposable Windows 11 Pro VM or non-production test PC; keep a separate local administrator account.
2. Run preflight and confirm `deploymentProfile=WindowsPro_ExamGuardEdgeProcessKiosk`, `keyboardFilterEditionSupported=false`, and `productionApproved=false`.
3. Install the agent only after verifying the student account is a standard user.
4. Start a short test exam. Confirm only the managed Edge process enters kiosk fullscreen.
5. End the exam by timer expiry and verify the Edge process closes and the student can access the ordinary Windows desktop.
6. Repeat with network loss and service/agent interruption. Confirm the local lease watchdog behavior and preserve admin recovery.
7. Test Platform Admin emergency release and verify it does not report success until the agent acknowledges release.
8. Record that Windows shortcuts outside Edge are not fully blocked on Pro. If full OS-level shortcut filtering is mandatory, use a supported Windows Education/Enterprise/IoT Enterprise edition and separately validate the Keyboard Filter workflow.

## Safety
Keep a separate administrator account and test the kiosk exit/recovery process before enabling any additional lockdown on a school device. The preflight is diagnostic only. It must not be used as evidence that a device is production-ready.
