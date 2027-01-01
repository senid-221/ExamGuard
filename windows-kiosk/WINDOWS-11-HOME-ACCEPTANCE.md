# Windows 11 Home kiosk compatibility and acceptance

## Supported deployment profile

For standard Windows 11 Home, ExamGuard must use the **ExamGuard-managed Edge-process kiosk profile only**.

- The current ExamGuard installer does not configure Assigned Access, Shell Launcher, or Keyboard Filter.
- Windows Home is not a supported target for ExamGuard native Full Lockdown.
- The agent may launch a dedicated ExamGuard-owned Microsoft Edge process in kiosk fullscreen for an authorized exam and close only that owned process on release.
- Fullscreen Edge does not prevent access to the rest of Windows. System shortcuts, other applications, and the ordinary desktop may remain reachable.
- Do not use registry/CSP workarounds or attempt to force unsupported Windows features.

## Safe test preparation

1. Use a non-production Windows 11 Home test device or disposable VM.
2. Record exact EditionID, Windows display version, OS build, architecture, and Microsoft Edge version.
3. Confirm a separate local administrator account can sign in before testing.
4. Run the read-only ExamGuard preflight and save its JSON report.
5. Confirm the report identifies the Home Edge-process profile, has Keyboard Filter unavailable/unsupported, and says production approval is false.
6. Do not enroll a school production device or enable native lockdown policy during this acceptance pass.

## Windows 11 Home acceptance matrix

| Test | Expected result | Evidence |
|---|---|---|
| Edition preflight | Home classified as Edge-process kiosk only; no Keyboard Filter | JSON preflight report |
| Native policy safety | No Assigned Access or Keyboard Filter policy is configured by installer | Before/after capability report |
| Idle device | No ExamGuard kiosk Edge process is running | Privacy-safe process inventory |
| Unauthorized start | No kiosk Edge process starts without a valid signed exam lease | Agent log + process inventory |
| Authorized exam start | Only the ExamGuard-owned Edge process enters kiosk fullscreen | Session ID, PID, process creation time |
| Timer/lease expiry | Owned Edge process exits locally at the signed deadline | Agent log + watchdog evidence |
| Normal stop | Only the owned Edge process closes; ordinary desktop returns | Process inventory + manual observation |
| Unrelated Edge | Existing personal/admin Edge processes remain untouched | Before/after process inventory |
| Network interruption | Local lease expiry still releases the owned Edge process | Agent log + watchdog task |
| Agent interruption | No false release acknowledgement; recovery remains pending until verified | Agent and recovery logs |
| Reboot during exam | No false restored/active claim; interrupted session is reconciled safely | Recovery journal + boot identity |
| Administrator recovery | Separate local administrator can sign in and recover the device | Manual sign-in observation |
| Emergency release | Authorized Platform Admin release is audited and acknowledged only after device confirmation | Admin audit + device acknowledgement |

## Release gate

Production approval remains **false** until every applicable test passes on the exact Windows 11 Home build and the school accepts the limitations of process-only kiosk mode.

This acceptance document does not authorize native Full Lockdown. Windows 11 Home remains Edge-process-only even if an unrelated Windows component appears available. Never claim system-wide shortcut suppression or Full Lockdown based on a fullscreen browser.
