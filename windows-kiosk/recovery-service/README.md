# ExamGuard Windows Kiosk Recovery Service

## Implemented recovery pipeline

- Runs as a Windows Service and enforces LocalSystem identity at startup and before restore adapters execute.
- Uses a protected transaction manifest and hash-chained journal, strict signed-command verification, replay protection, and the `ExamGuard.Recovery.v1` named pipe.
- Captures and validates read-only Assigned Access and Keyboard Filter baseline candidates before lockdown can be considered.
- Signs successful baseline-capture acknowledgements with a per-device RSA-PSS key whose private PEM is ACL-restricted to LocalSystem and local Administrators; the student-facing broker only relays the signature.
- Signed release requests persist a durable intent. The protected Recovery Worker now evaluates the independent readiness gate, transitions approved intents to `Restoring`, and invokes the idempotent restore executor.
- The restore executor validates the immutable baseline, preflights all pending adapters before any mutation, restores in reverse order, and records adapter progress for crash/restart reconciliation.
- A restoration may be marked complete only after the post-reboot verifier confirms both adapters using independent effective-state evidence; journal completion checks the exact current journal tail.

## Critical deployment limitations

The production Windows acceptance provider remains deliberately fail-closed. It reports that representative Windows 10/11 live-device acceptance is not complete. The concrete adapters also do not yet implement adapter-specific exact-lockdown preflight or independent post-reboot effective-behavior evidence; their interface defaults refuse those operations. Consequently, the new worker wiring does not enable live Windows policy restoration yet.

No automatic reboot is requested. After a future accepted restore, the device must pass the required reboot/sign-in boundary and independent effective-state checks before the transaction can be marked complete.

This is not yet a production-ready, signed Windows kiosk installer or proof of effective Windows lockdown. A pilot Recovery Service installation script and instructions exist in [INSTALLATION.md](INSTALLATION.md). They install the published service and provision a device-bound public key, but they are not a signed MSI/MSIX and have not been acceptance-tested on Windows hardware. The student-session Edge agent remains a user-context process and is not a replacement for a protected shell or a system-wide kiosk policy.

CI cannot prove the real Windows CSP/WMI provider behavior, reboot behavior, or keyboard/input behavior on every school device. In particular, Assigned Access clear/unconfigured operation and exact Keyboard Filter restore behavior must be validated on representative Windows 10/11 editions before use.

**Do not deploy system-wide lockdown to production PCs until the full recovery service is installed and signed, baseline capture succeeds, policy application and restore are tested on disposable Windows VMs, post-reboot effective state is verified, and independent administrator recovery is demonstrated.**

## Installation

See [INSTALLATION.md](INSTALLATION.md). The API-to-Agent-to-broker baseline preparation and signed acknowledgement verification handshake is implemented in source. It must be configured with the device public key, trusted API signing key, dedicated student SID, and enrolled Agent. This preparation handshake does not apply Windows policy or execute restoration.

## Build and test

On Windows with .NET 8 SDK:

```powershell
dotnet restore .\ExamGuard.RecoveryService.csproj
dotnet build .\ExamGuard.RecoveryService.csproj --configuration Release --no-restore
dotnet test ..\recovery-service.Tests\ExamGuard.RecoveryService.Tests.csproj --configuration Release
```

The GitHub Actions workflow parses the top-level kiosk PowerShell scripts for syntax. That is a syntax check only, not a live device test.
