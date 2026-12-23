#define MyAppName "ExamGuard Windows Kiosk"
#define MyAppVersion "1.0.0"
#define PackageDir "..\dist\public\downloads\examguard-kiosk"

[Setup]
AppId={{A40D0A78-5E91-4A38-9A6A-3B1D6F84BCE1}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=ExamGuard
DefaultDirName={autopf}\ExamGuard\Installer
DisableProgramGroupPage=yes
PrivilegesRequired=admin
OutputDir=..\dist\installer
OutputBaseFilename=ExamGuard_Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64
Uninstallable=yes
CloseApplications=no

[Files]
Source: "{#PackageDir}\Install-ExamGuard-Kiosk.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PackageDir}\README.md"; DestDir: "{app}"; Flags: ignoreversion

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\Install-ExamGuard-Kiosk.ps1"""; StatusMsg: "Configuring ExamGuard kiosk agent. PowerShell will ask for the existing enrollment details..."; Flags: runascurrentuser waituntilterminated

[UninstallDelete]
Type: filesandordirs; Name: "{app}"
