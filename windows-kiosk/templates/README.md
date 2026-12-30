# ExamGuard Windows kiosk templates

These files are reference templates only. They are not part of the current installer execution path and do not claim that Windows is locked down.

## Included
- `assigned-access/windows10-edge-kiosk.xml`: single-app Edge Assigned Access example for a Windows 10 lab device.
- `assigned-access/windows11-edge-kiosk.xml`: corresponding Windows 11 example.
- `profile-matrix.json`: machine-readable edition boundaries and rollout rules.

The XML examples share the Assigned Access configuration format. Verify the exact OS build and Edge AppUserModelId on the target device; do not assume the package identity exists on customized or older images.

## Before using an XML example
1. Use a disposable test device or VM and retain a separate local administrator recovery account.
2. Verify the exact Windows edition/build and Assigned Access support. Home is not a supported Assigned Access target.
3. Verify the Edge AppUserModelId exists on the target image.
4. Generate a new profile GUID if creating another profile.
5. Back up current Assigned Access configuration and document a tested rollback path.
6. Validate against the Microsoft schema for the target Windows release.
7. Test sign-in, Edge startup, exam navigation, timed release, admin exemption, reboot, network loss, and rollback.

## Security boundary
- These examples are not consumed by `Install-ExamGuard-Kiosk.ps1` and are not applied by ExamGuard.
- A single-app Edge kiosk profile is not equivalent to the ExamGuard Managed Edge process plus Recovery Service.
- Do not promise that Ctrl+Alt+Delete or every Windows system surface is blocked.
- Shell Launcher is a separate option for supported Enterprise/Education/IoT Enterprise deployments. Do not combine it with Assigned Access on one device. Shell Launcher alone does not block access to other desktop apps or system components.
- Keep Windows Pro explicitly labelled as Edge-process kiosk only until native policy activation, rollback, and physical-device acceptance are implemented.

Official references:
- https://learn.microsoft.com/windows/configuration/assigned-access/
- https://learn.microsoft.com/windows/configuration/assigned-access/examples
- https://learn.microsoft.com/windows/configuration/shell-launcher/
- ../WINDOWS-COMPATIBILITY.md
