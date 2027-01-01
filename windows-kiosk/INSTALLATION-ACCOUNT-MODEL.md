# ExamGuard Windows installation account model

## Required installation identity

Run `ExamGuard_Setup.exe` from a Windows administrator account and approve UAC. The setup UI and the underlying `Install-ExamGuard-Kiosk.ps1` both enforce elevation before machine changes. Directly launching the PowerShell installer as a standard user fails before writing registry policy, Program Files, ProgramData, local accounts, or scheduled tasks.

The Recovery Service installer separately requires an elevated administrator session. It registers `ExamGuardProtectedRecovery` with the Windows Service Control Manager as `LocalSystem`, verifies that the configured student account is enabled and is not a member of Administrators, and applies protected ACLs.

## Student identity

The dedicated `ExamGuardStudent` local account is a standard user. Setup creates it without adding it to Administrators and rejects an existing account that is an administrator. The interactive ExamGuard Agent runs in that student's desktop session with a limited scheduled-task principal. The student does not need administrator privileges to take an exam.

Keep a separate, tested administrator recovery account. Do not use the student account for maintenance or service installation.

## Expected flow

1. School technician signs in as Administrator and runs the signed ExamGuard installer.
2. UAC elevation is approved; setup performs read-only readiness checks.
3. Technician enters the one-time enrollment token and sets the student account password if the account must be created.
4. Installer provisions the agent and machine-scoped state with restrictive ACLs.
5. Recovery Service is installed separately from its published package by an administrator and runs as LocalSystem.
6. Student signs in to Windows as `ExamGuardStudent` (standard user) and starts the ExamGuard workspace.

## Security and capability boundary

Administrator elevation is an installation requirement, not a student runtime requirement. A standard-user launch of the installer must fail before side effects. The current managed Edge-process profile is not system-wide Full Lockdown: it does not by itself block Windows shortcuts or all paths out of the browser. Native Assigned Access and Keyboard Filter remain separately gated by exact edition/build support and validated recovery tests. Windows Home and Pro must not be represented as having system-wide shortcut filtering. A green preflight is not production approval.
