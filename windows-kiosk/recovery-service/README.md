# ExamGuard Protected Recovery Service — first milestone

This is a Windows service scaffold for boot-time observation and protected transaction-state handling.

## Current behavior

- Runs under the Windows Service Control Manager when installed by an administrator.
- Uses the service identity (intended to be LocalSystem) to protect the recovery directory and manifest ACLs for SYSTEM and local Administrators.
- Inspects an unfinished transaction on startup and periodically while running.
- If an unresolved transaction has expired, it records `RecoveryRequired` and writes an audit journal entry.
- Does **not** apply or restore Assigned Access, Keyboard Filter, registry, shell, or account policies.
- Does **not** expose a browser-facing named pipe, HTTP endpoint, arbitrary command execution, or policy mutation API.

The service deliberately marks expired policy transactions as requiring technician recovery rather than falsely claiming that it restored Windows. The actual policy adapters and verified rollback must be implemented and tested before any policy is enabled.

## Build

On Windows with .NET 8 SDK:

```powershell
dotnet restore .\ExamGuard.RecoveryService.csproj
dotnet build .\ExamGuard.RecoveryService.csproj --configuration Release --no-restore
```

## Installation boundary

Do not install or distribute this service as a production security boundary yet. It has no trusted installer, code signature, authenticated command protocol, or tested service recovery configuration. A future installer must register it as LocalSystem, set automatic start and service recovery actions, and verify its binary signature and ACLs.

## Required next milestones

1. Unit and Windows VM tests for manifest parsing, ACL protection, atomic writes, startup recovery, and service restart.
2. Signed, device-bound, expiring command protocol over a narrowly ACL-scoped named pipe.
3. Transaction store integrated with the schema in `../kiosk-recovery-transaction.schema.json`.
4. Tested Assigned Access / Keyboard Filter adapters with exact baseline capture and verified restoration.
5. Signed installer and emergency technician recovery workflow.
