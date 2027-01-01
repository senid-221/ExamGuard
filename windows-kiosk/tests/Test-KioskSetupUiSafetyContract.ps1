$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$uiPath = Join-Path $root 'ExamGuard-Setup-UI.ps1'
$installerPath = Join-Path $root 'Install-ExamGuard-Kiosk.ps1'
$ui = Get-Content -LiteralPath $uiPath -Raw
$installer = Get-Content -LiteralPath $installerPath -Raw

function Assert-Contains([string]$Text, [string]$Pattern, [string]$Message) {
  if ($Text -notmatch $Pattern) { throw $Message }
}
function Assert-NotContains([string]$Text, [string]$Pattern, [string]$Message) {
  if ($Text -match $Pattern) { throw $Message }
}

# Installation must be elevated before any machine-wide change; student runtime remains standard.
Assert-Contains $ui 'WindowsIdentity\]::GetCurrent' 'Setup UI must inspect the current Windows identity before proceeding.'
Assert-Contains $ui 'WindowsBuiltInRole\]::Administrator' 'Setup UI must require an Administrator token.'
Assert-Contains $ui 'Run as administrator' 'Setup UI must explain how to relaunch with elevation.'
Assert-Contains $installer 'Administrator privileges are required to install ExamGuard' 'Underlying installer must fail fast without elevation.'
Assert-Contains $installer 'Get-LocalGroupMember -Group ''Administrators''' 'Installer must inspect the local Administrators group.'
Assert-Contains $installer 'Kiosk account must remain a standard user' 'Installer must reject a student account that is an administrator.'
Assert-Contains $ui 'EXAMGUARD_ENROLLMENT_TOKEN' 'Setup UI must pass the one-time enrollment token to the installer.'
Assert-Contains $ui 'EXAMGUARD_KIOSK_PASSWORD_CONFIRM' 'Setup UI must pass a separate password confirmation.'
Assert-Contains $ui 'Confirm Windows account password' 'Setup UI must present a visible password confirmation field.'
Assert-Contains $ui '\[string\]::Equals\(\$passwordBox\.Text,\$confirmPasswordBox\.Text,\[StringComparison\]::Ordinal\)' 'Setup UI must reject mismatched password confirmation.'
Assert-Contains $ui 'ExamGuard-Kiosk-Preflight\.ps1' 'Setup UI must run the real kiosk preflight.'
Assert-Contains $ui 'https://examguard\.citymarketbusiness\.online/api/health' 'Setup UI must test the built-in ExamGuard service endpoint.'
Assert-Contains $ui '\$health\.status -ne ''ok''' 'Setup UI must validate the actual ExamGuard API health payload.'
Assert-Contains $ui 'systemWideShortcutFilteringConfigured -ne \$true' 'Setup UI must warn when Windows-wide shortcut filtering is not configured.'
Assert-Contains $ui 'Windows-wide shortcuts are not blocked' 'Setup UI must disclose the current Edge-only security boundary.'
Assert-Contains $ui 'Remove-Item Env:EXAMGUARD_ENROLLMENT_TOKEN' 'Setup UI must clear the one-time token from its process environment.'
Assert-Contains $ui 'Remove-Item Env:EXAMGUARD_KIOSK_PASSWORD_CONFIRM' 'Setup UI must clear password confirmation from its process environment.'
Assert-NotContains $ui 'Read-Host' 'Graphical setup must not fall back to PowerShell prompts.'
Assert-NotContains $ui 'Enter API URL|API Base URL.*TextBox|Enter Web URL' 'Graphical setup must not request API or Web URLs.'

Assert-Contains $installer '\$ApiBaseUrl = ''https://examguard\.citymarketbusiness\.online''' 'Installer must use the fixed ExamGuard API URL.'
Assert-Contains $installer '\$WebOrigin = ''https://examguard\.citymarketbusiness\.online''' 'Installer must use the fixed ExamGuard web URL.'
Assert-Contains $installer 'EXAMGUARD_KIOSK_PASSWORD_CONFIRM' 'Installer must verify a separate password confirmation.'
Assert-Contains $installer '\$trigger\s*=\s*New-ScheduledTaskTrigger' 'Installer must create the AtLogOn task trigger.'
Assert-Contains $installer '-Trigger \$trigger' 'Installer must register the correct scheduled task trigger variable.'
Assert-Contains $installer '127\.0\.0\.1:17831/status' 'Installer must verify the real local Agent health endpoint when the kiosk user is already signed in.'
Assert-NotContains $installer '\$trig\b' 'Installer must not use the misspelled scheduled task trigger variable.'
Assert-NotContains $installer '\$os\.Caption|\$edition\b' 'Installer diagnostics must use the actual detected OS and edition variables.'

Write-Host 'ExamGuard graphical setup and installer safety contract passed.' -ForegroundColor Green
