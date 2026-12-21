# ExamGuard Windows Kiosk Agent — session lease stage

## What this stage implements

- Platform Admin issues a one-time enrollment token scoped to one active institution.
- The Windows installer registers the agent to run in the dedicated, standard \`ExamGuardStudent\` interactive account.
- The agent enrolls the device and stores its device credential using Windows DPAPI LocalMachine protection; the ProgramData folder ACL is limited to SYSTEM, local Administrators, and the kiosk account.
- The agent exposes a loopback-only status endpoint on \`127.0.0.1:17831\`. The student browser obtains a fresh HMAC proof from this endpoint; the API verifies that proof against the enrolled device credential before binding an attempt.
- After identity approval, the student workspace asks the API to bind the attempt to that institution's online device.
- The API calculates the authoritative deadline from \`exam_attempts.started_at + examinations.duration_minutes\`, signs a device-bound lease, and sends it to the agent on heartbeat.
- The agent verifies the HMAC lease before launching the managed Edge profile in fullscreen kiosk mode at the exact exam route.
- The agent uses a .NET monotonic Stopwatch for the local lease and also registers a one-time Task Scheduler release watchdog. At expiry or a server release command it closes only Edge processes using its dedicated profile, clears that profile so the next student must sign in again, and acknowledges release.
- Server heartbeat finalizes an expired in-progress attempt as \`auto_submitted\`, applies the configured one-hour account block, and queues release. A network outage does not prevent the local timer/watchdog from closing the managed Edge kiosk.

## Install on a school-owned Windows PC

Prerequisites:
- Windows Pro, Education, or Enterprise (Home is rejected by this bootstrap). This is only the Edge-agent prerequisite; full Keyboard Filter support requires Education or Enterprise editions, and exact feature availability must be checked per build.
- Microsoft Edge installed.
- A dedicated local \`ExamGuardStudent\` account that is enabled and is **not** a member of Administrators.
- The current signed-in technician has Administrator rights.
- The API and web app have been deployed with the matching kiosk changes and database migrations 021 and 022 have been applied.

1. In Platform Admin → Kiosk Command Center, choose the institution and create a one-time enrollment token.
2. Copy the token immediately. It is shown once and expires after 20 minutes.
3. Put \`ExamGuard-Kiosk-Agent.ps1\` and \`Install-ExamGuard-Kiosk.ps1\` together in a local folder on the test PC.
4. Open PowerShell **as Administrator** and run (replace the token; do not share screenshots containing it):

\`\`\`powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\Install-ExamGuard-Kiosk.ps1 -ApiBaseUrl "https://YOUR-EXAMGUARD-DOMAIN" -WebOrigin "https://YOUR-EXAMGUARD-DOMAIN" -EnrollmentToken "ONE-TIME-TOKEN" -KioskUserName "ExamGuardStudent"
\`\`\`

5. Sign in to Windows as \`ExamGuardStudent\`. The scheduled task starts the agent in that interactive desktop. Use the \`ExamGuard\` desktop shortcut to open the student workspace and sign in.
6. When a teacher approves the student's identity, the browser proves the local device identity and requests a server-signed kiosk lease. The agent switches the managed Edge profile into fullscreen kiosk mode for the exam.
7. At server finalization, the local lease deadline, or Platform Admin emergency release, the agent closes the managed Edge process and clears the student browser profile. The PC returns to the normal desktop; the next student signs in again.

## Important security and deployment boundaries

- This is a **self-contained PowerShell bootstrap / interactive Edge process agent**, not a signed production MSI/MSIX or Windows service. The deployment build embeds the agent script into the downloadable installer. It must be code-signed and packaged before broad school rollout.
- It manages a dedicated Edge profile only. It does not yet apply Windows Assigned Access, Shell Launcher, or Keyboard Filter policy. Therefore it does not guarantee blocking Alt+Tab, Ctrl+Alt+Del, Windows shell access, power controls, or another local administrator. Do not describe it as full OS lockdown.
- The Task Scheduler watchdog is a secondary local release path; the running agent's monotonic timer is the primary offline deadline. The watchdog currently runs in the dedicated student's interactive logon context; it is not a protected SYSTEM service and must not be treated as tamper-proof. If both the agent and Windows Task Scheduler are disabled or the machine is forcibly powered off, software cannot guarantee an on-time release.
- The server is authoritative for attempt submission. The local agent can release the desktop at deadline while offline; server auto-submit is reconciled at the next authenticated heartbeat.
- The local status endpoint is loopback-only and accepts the configured web origin. Browser local-network permission/CORS behavior varies by browser policy and must be tested on the managed Edge version.
- The browser profile is cleared after release to remove the previous student's saved login. The student must sign in again for the next exam.
- Do not deploy to production devices until the CI build, database migrations, Windows script behavior, recovery path, and all target Windows editions have been tested.

## Manual recovery

The agent does not change Windows shell policy or replace the normal Windows account. A school technician with a separate administrator account can sign in, stop the \`ExamGuard Windows Kiosk Agent\` scheduled task, and remove the managed Edge process. Never use the student kiosk account as the administrator recovery account.
