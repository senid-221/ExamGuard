# Protected Recovery Service installation (pilot preparation only)

This installer deploys the existing .NET Recovery Service as a LocalSystem Windows service and provisions the device's trusted **public** signing key. It does not enable Assigned Access, Keyboard Filter, Edge kiosk mode, or Windows lockdown.

## Prerequisites

- A disposable Windows 10/11 test PC or VM. Do not start on production school PCs.
- An elevated PowerShell session.
- The dedicated, enabled `ExamGuardStudent` local account. It must remain a standard user; retain a separate administrator recovery account.
- The .NET 8 runtime (the current project publish is framework-dependent).
- A published `win-x64` Recovery Service folder.
- The enrolled device UUID, available in `%ProgramData%\ExamGuard\Agent\device.json` after the existing agent enrollment has completed.
- A PEM **public** key whose `KeyId` exactly matches the API signing key ID. The API private key must remain server-side and must never be copied to Windows.

## Publish

From the repository root on a Windows machine with the .NET 8 SDK:

```powershell
dotnet publish .\windows-kiosk\recovery-service\ExamGuard.RecoveryService.csproj --configuration Release --runtime win-x64 --self-contained false --output C:\ExamGuard\RecoveryPublish
```

## Install

Run from an elevated PowerShell session. Replace the device UUID, key ID, and public-key path with the values provisioned for this device:

```powershell
.\windows-kiosk\Install-ExamGuard-RecoveryService.ps1 `
  -PublishDirectory 'C:\ExamGuard\RecoveryPublish' `
  -DeviceId '00000000-0000-0000-0000-000000000000' `
  -StudentUserName 'ExamGuardStudent' `
  -KeyId 'examguard-recovery-2026' `
  -PublicKeyPath 'C:\ExamGuard\Keys\examguard-recovery-2026.pem'
```

The installer:
- verifies the local student account is enabled and is not in the local Administrators group;
- creates a per-device RSA acknowledgement key pair under `%ProgramData%\ExamGuard\DeviceIdentity`; the private key is ACL-restricted to SYSTEM/Administrators and the public key is readable by the configured student account;
- verifies that the public PEM key is RSA and at least 2048 bits, and rejects private-key PEM material;
- copies the published service files under Program Files with SYSTEM/Administrators-only ACLs;
- protects the key and transaction directories for SYSTEM/Administrators;
- configures the service to run as LocalSystem and writes `EXAMGUARD_DEVICE_ID`, `EXAMGUARD_STUDENT_SID`, and `EXAMGUARD_DEVICE_ACK_PRIVATE_KEY_PATH` as service-specific environment variables;
- configures service restart recovery and starts the service.

Re-running with the same key ID is allowed only when the public key is identical. Key rotation must use a new key ID; do not overwrite trusted key material in place.

## Current integration boundary

This is only the local service installation step. The API does not yet issue a signed `PrepareSession` envelope from the student exam-start route, the interactive Agent does not yet relay that envelope through `ExamGuard.PrepareSession.v1`, and the API does not yet verify a cryptographically authenticated baseline acknowledgement. Therefore:

- `POST /api/kiosk/sessions/start` must remain fail-closed with HTTP 503;
- installing or starting this service does not make a kiosk session recovery-protected;
- no Windows policy is changed by baseline capture;
- do not enable production lockdown or remove the API gate.

The service signs a successful `BaselineCaptured` pipe response using the protected per-device private key. The public half is stored at `%ProgramData%\ExamGuard\DeviceIdentity\ack-public.pem`. The next API/Agent integration step must register this public key to the enrolled device and verify the signature. Until that work is complete, the student exam-start route must remain fail-closed.

The service installation script has PowerShell syntax validation in CI, but has not been acceptance-tested on a real Windows device in this change. Validate service startup identity, broker SID authorization, trusted-key loading, baseline capture, restart behavior, ACLs, and administrator recovery on a disposable VM before any school deployment.
