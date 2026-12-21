# ExamGuard Windows Kiosk Preflight

This is the first, read-only stage of the Windows kiosk deployment package.

## What it checks
- Windows version, build, architecture, and edition ID
- Whether Microsoft Edge is installed and its version
- Whether the local PowerShell session exposes the Assigned Access cmdlet
- Whether Windows reports camera devices
- Whether the script is running with administrator rights

## What it does not do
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

Run the script locally on each target device. Review the report before planning a kiosk configuration. Windows Home is treated as limited; Windows Pro, Education, and Enterprise still require confirmation against Microsoft's current Assigned Access requirements for the exact build.

## Safety
Keep a separate administrator account and test the kiosk exit/recovery process before enabling lockdown on any school device. Do not run kiosk configuration on a personal or production school PC until the recovery procedure has been validated on a test device.
