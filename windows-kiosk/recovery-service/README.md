# ExamGuard Protected Recovery Service — command verification milestone

This Windows service includes a protected recovery observer plus a command-verification foundation. It does not yet expose a command endpoint or change Windows kiosk policy.

## Current behavior

- Runs under the Windows Service Control Manager when installed by an administrator (the intended service identity is LocalSystem; the production installer is not yet supplied).
- Protects recovery state and trusted public-key material for SYSTEM and local Administrators.
- Inspects unfinished transactions on startup and periodically; expired unresolved transactions are marked `RecoveryRequired`.
- Registers a verifier that checks RSA-PSS/SHA-256 signatures, strict JSON fields, duplicate-property rejection, device binding, UTC expiry, and active transaction/session binding.
- Uses a durable replay ledger with a named mutex; duplicate command IDs or nonces are rejected. Ledger corruption or capacity exhaustion fails closed.
- Does **not** expose a named pipe, dispatch commands, or apply/restore Assigned Access, Keyboard Filter, registry, shell, or account policies.

## Provisioning prerequisites

Before any future command ingress is enabled:

1. Install the service using a trusted, code-signed installer configured to run as LocalSystem.
2. Set machine-level `EXAMGUARD_DEVICE_ID` to the immutable enrolled device identifier.
3. Install each trusted **public** RSA PEM key at `%ProgramData%\ExamGuard\Keys\<keyId>.pem`.
4. Keep the matching private signing key only in the server-side protected key store/HSM. Never package it with the agent or installer.
5. Ensure the active transaction manifest is written only by the protected service and follows `kiosk-recovery-transaction.schema.json`.

The service resets trusted key directory/file ACLs to SYSTEM and local Administrators when a key is read. Provision keys through a signed installer; ACL hardening does not establish authenticity if an incorrect key was provisioned.

## Verification behavior

- Maximum envelope size: 16 KiB.
- Maximum command validity: five minutes; accepted clock skew: 30 seconds.
- Allowed command names: `ReleaseExam`, `EmergencyRelease`, and `GetStatus`.
- Command ID and nonce are durably reserved before the verifier returns an accepted command.
- Replay entries are retained for at least 90 days after command expiry.
- Canonical payload serialization uses the fixed, explicitly ordered payload model. It must be tested against RFC 8785 server-side signing test vectors before production.

## Important limitations

- The verifier is registered in dependency injection but is not yet called by a named pipe or other transport.
- No command is dispatched. A verified release is **not** a Windows unlock or restore.
- There is no server signing implementation or public-key rotation/revocation workflow yet.
- The service/installer is not yet code-signed or validated through Windows VM failure-injection tests.

Do not enable kiosk policy mutation or distribute this component as a production security boundary until those gates pass.

## Build

On Windows with .NET 8 SDK:

```powershell
dotnet restore .\ExamGuard.RecoveryService.csproj
dotnet build .\ExamGuard.RecoveryService.csproj --configuration Release --no-restore
```
