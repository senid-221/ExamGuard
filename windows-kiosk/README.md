# ExamGuard Windows Kiosk package

This folder contains two distinct tools. Read the boundaries before using either one.

## 1. Read-only device preflight

\`ExamGuard-Kiosk-Preflight.ps1\` checks Windows edition/build/architecture, Microsoft Edge, Assigned Access command availability, camera devices, and administrator context. It writes a local JSON report and does not change Windows settings or contact the API.

Run:

\`\`\`powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\ExamGuard-Kiosk-Preflight.ps1
\`\`\`

## 2. Interactive ExamGuard Agent bootstrap

- \`ExamGuard-Kiosk-Agent.ps1\` enrolls the device, exposes a loopback-only signed device proof, receives server-signed exam leases, launches a dedicated Edge profile in fullscreen kiosk mode, and releases it at the server deadline or a release command.
- \`Install-ExamGuard-Kiosk.ps1\` installs the program under Program Files, protects agent program files from the student account, creates a DPAPI-protected enrollment token in ProgramData, registers the interactive agent task for the dedicated standard \`ExamGuardStudent\` account, and creates a desktop shortcut.

Read [AGENT-README.md](./AGENT-README.md) and [the session lifecycle specification](../docs/windows-kiosk-session-lifecycle.md) before installation.

Apply database migrations 021 and 022 and deploy the matching API/web branch before creating an enrollment token. Use only a school-owned test PC and a separate administrator recovery account.

## Important limitations

The current agent manages an Edge process/profile. It is not a signed MSI/MSIX, Windows service, or full Windows Assigned Access policy. It does not guarantee blocking Alt+Tab, Ctrl+Alt+Del, power controls, the Windows shell, or another administrator. PowerShell scripts are not code-signed. Do not roll out to school devices until the complete Windows acceptance and recovery tests pass.
