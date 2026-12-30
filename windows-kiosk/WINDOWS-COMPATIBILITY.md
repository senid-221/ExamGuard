# ExamGuard Windows compatibility and acceptance matrix

## Release target

Use one ExamGuard installer package with an edition-aware preflight. The installer must never silently claim full Windows lockdown when it only launches a managed Edge process.

| OS / edition | Current safe deployment profile | Full OS lockdown |
|---|---|---|
| Windows 11 Pro | Managed Edge process kiosk | Not supported by the current installer; Keyboard Filter is not available on standard Pro |
| Windows 11 Education | Managed Edge process kiosk until policy activation is implemented and accepted | Candidate only; requires Keyboard Filter + Assigned Access deployment and recovery tests |
| Windows 11 Enterprise / IoT Enterprise | Managed Edge process kiosk until policy activation is implemented and accepted | Candidate only; requires policy deployment and recovery tests |
| Windows 10 Pro | Managed Edge process kiosk | Not supported by the current installer |
| Windows 10 Education | Managed Edge process kiosk until policy activation is implemented and accepted | Candidate only; requires policy deployment and recovery tests |
| Windows 10 Enterprise / IoT Enterprise | Managed Edge process kiosk until policy activation is implemented and accepted | Candidate only; requires policy deployment and recovery tests |
| Windows Home | Managed Edge process kiosk only | Not supported |

“Candidate” is not an enablement claim. Assigned Access and Keyboard Filter are not configured by the current installer. Full lockdown must remain unavailable until a LocalSystem activation transaction, durable rollback/recovery, and on-device acceptance are complete.

## OS lifecycle gate

- Windows 10 standard 22H2 is out of support since 2025-10-14. Require verified ESU entitlement or an applicable LTSC lifecycle before a pilot.
- Windows 10 LTSC and IoT LTSC devices must be checked against the exact release lifecycle; do not infer support from the Windows 10 label.
- Windows 11 devices require build-specific servicing verification.
- Unknown Windows editions, Server editions, ARM64, and unrecognized builds require manual review unless a tested profile is explicitly added.

## Required preflight evidence

For every device, record OS caption, version, build, architecture, EditionID, Edge version, Assigned Access command availability, Keyboard Filter edition support and optional-feature state, administrator status, and the selected deployment profile. A capability query is not proof that a policy is configured or functioning.

## Acceptance gates by target

### Windows 11 Pro (first pilot target)

1. Use a disposable VM or non-production school PC and retain a separate local administrator recovery account.
2. Verify preflight selects the Pro Edge-process profile and reports Keyboard Filter unsupported and production approval false.
3. Verify the student account is a standard user and the agent starts in that account's interactive session.
4. Start a short exam and verify only the managed Edge process enters kiosk fullscreen.
5. Verify timer expiry and authorized release close the managed Edge process and return to the ordinary desktop.
6. Repeat with API/network loss, agent interruption, service restart, and reboot; verify the documented recovery behavior.
7. Verify exit-passcode validation is server-side, institution-scoped, rate-limited, and audit logged.
8. Explicitly record that Windows shortcuts and other OS surfaces are not comprehensively blocked on Pro.

### Windows 11 Education / Enterprise (next tier)

Repeat the Pro tests, then separately validate the exact Assigned Access profile and Keyboard Filter policy, administrator exemption, policy activation, rollback, interrupted activation, reboot recovery, and removal. Do not enable Full Lockdown until all tests pass on each supported edition/build.

### Windows 10

Use the same edition-specific tests, but block standard Windows 10 22H2 pilot approval unless ESU or applicable LTSC entitlement and servicing status are verified. Test the exact Windows 10 build separately; Windows 11 results do not establish Windows 10 compatibility.

## Release rule

A successful preflight means only “eligible for a controlled pilot.” It is never production approval. Do not change the student exam-start gate or advertise Full Lockdown until the corresponding acceptance evidence is attached to the release.
