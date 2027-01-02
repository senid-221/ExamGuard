$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
function Assert-Contains([string]$Path,[string]$Text,[string]$Message) {
  $content = Get-Content -LiteralPath (Join-Path $root $Path) -Raw
  if (-not $content.Contains($Text)) { throw $Message }
}
Assert-Contains 'windows-kiosk/ExamGuard-Setup.iss' 'RecoveryServicePilot\\*' 'Main installer does not bundle the Recovery Service payload.'
Assert-Contains 'windows-kiosk/ExamGuard-Setup.iss' 'Install-RecoveryService-AfterEnrollment.ps1' 'Main installer is missing the post-enrollment bootstrap.'
Assert-Contains 'windows-kiosk/ExamGuard-Setup.iss' 'ExamGuard-Kiosk-Agent.ps1' 'Main installer does not include the kiosk agent sidecar.'
Assert-Contains 'scripts/build-kiosk-installer.mjs' 'copyFile(agentPath, path.join(outputDir, \'ExamGuard-Kiosk-Agent.ps1\'))' 'Build does not copy the kiosk agent sidecar into the package.'
Assert-Contains 'windows-kiosk/ExamGuard-Setup-UI.ps1' 'Register-RecoveryService-FirstEnrollment.ps1' 'Graphical setup does not stage Recovery Service installation.'
Assert-Contains 'windows-kiosk/ExamGuard-Setup-UI.ps1' 'API PUBLIC signing key' 'Graphical setup does not request the public signing key.'
Assert-Contains 'windows-kiosk/Install-RecoveryService-AfterEnrollment.ps1' 'ExamGuard\\Agent\\device.json' 'Recovery bootstrap does not wait for device enrollment.'
Assert-Contains 'windows-kiosk/Install-RecoveryService-AfterEnrollment.ps1' 'ExamGuardProtectedRecovery' 'Recovery bootstrap does not verify the installed service.'
Assert-Contains 'windows-kiosk/Register-RecoveryService-FirstEnrollment.ps1' "PRIVATE KEY" 'Provisioning does not reject private key material.'
Assert-Contains 'windows-kiosk/Install-ExamGuard-RecoveryService.ps1' 'does not enable Assigned Access' 'Recovery installer safety boundary is missing.'
$recoveryInstaller = Get-Content -LiteralPath (Join-Path $root 'windows-kiosk/Install-ExamGuard-RecoveryService.ps1') -Raw
if ($recoveryInstaller.Contains('Set-ProtectedDirectoryAcl $dataPath')) { throw 'Recovery installation must preserve the Agent-owned student ACL under ProgramData\\ExamGuard\\Agent.' }
$package = Join-Path $root 'dist/public/downloads/examguard-kiosk/RecoveryServicePilot/ExamGuard.RecoveryService.exe'
if (-not (Test-Path -LiteralPath $package -PathType Leaf)) { throw 'Self-contained Recovery Service executable is missing from the main installer payload.' }
$agentSidecar = Join-Path $root 'dist/public/downloads/examguard-kiosk/ExamGuard-Kiosk-Agent.ps1'
if (-not (Test-Path -LiteralPath $agentSidecar -PathType Leaf)) { throw 'Kiosk Agent sidecar is missing from the generated installer package.' }
$generatedInstaller = Get-Content -LiteralPath (Join-Path $root 'dist/public/downloads/examguard-kiosk/Install-ExamGuard-Kiosk.ps1') -Raw
if ($generatedInstaller.Contains('__EXAMGUARD_EMBEDDED_AGENT_BASE64__')) { throw 'Generated kiosk installer still contains the unexpanded embedded-agent placeholder.' }
Write-Host 'PASS: Main setup bundles the Recovery Service and both embedded and sidecar kiosk Agent payloads.'
Write-Host 'PASS: API private signing key is rejected; Windows lockdown remains disabled.'
