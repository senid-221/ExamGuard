[CmdletBinding()]
param(
    [string]$RepositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
)

$ErrorActionPreference = 'Stop'

function Read-RequiredSource([string]$RelativePath) {
    $path = Join-Path $RepositoryRoot $RelativePath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Required safety-contract source file is missing: $RelativePath"
    }
    return Get-Content -LiteralPath $path -Raw
}

$installer = Read-RequiredSource 'windows-kiosk\Install-ExamGuard-Kiosk.ps1'
$program = Read-RequiredSource 'windows-kiosk\recovery-service\Program.cs'
$dispatcher = Read-RequiredSource 'windows-kiosk\recovery-service\RecoveryCommandDispatcher.cs'
$postRebootGate = Read-RequiredSource 'windows-kiosk\recovery-service\RecoveryPostRebootVerificationGate.cs'
$preflight = Read-RequiredSource 'windows-kiosk\ExamGuard-Kiosk-Preflight.ps1'

$checks = [ordered]@{
    installerDoesNotApplyAssignedAccess = ($installer -notmatch '(?i)Set-AssignedAccess|MDM_AssignedAccess|AssignedAccessCsp')
    installerDoesNotMutateKeyboardFilter = ($installer -notmatch '(?i)WEKF_PredefinedKey|WEKF_CustomKey|WEKF_Scancode|KeyboardFilter.*(Enable|Disable)')
    installerDoesNotEnableKeyboardFilterFeature = ($installer -notmatch '(?i)Enable-WindowsOptionalFeature.*Client-KeyboardFilter|DISM.*Client-KeyboardFilter')
    releaseAcceptanceProviderRemainsUnverified = ($program -match 'UnverifiedWindowsReleaseAcceptanceProvider')
    dispatcherKeepsRestoreExecutionDisabled = ($dispatcher -match 'RestoreExecutionNotEnabled')
    postRebootGateRequiresEffectiveStateEvidence = ($postRebootGate -match 'Effective Assigned Access and Keyboard Filter state must still be independently read back and verified')
    preflightNeverApprovesProduction = ($preflight -match 'productionApproved\s*=\s*\$false')
}

$failed = @($checks.GetEnumerator() | Where-Object { -not $_.Value })
foreach ($check in $checks.GetEnumerator()) {
    $status = if ($check.Value) { 'PASS' } else { 'FAIL' }
    Write-Host "$status $($check.Key)"
}
if ($failed.Count -gt 0) {
    throw "Windows kiosk policy activation safety contract failed: $($failed.Name -join ', ')"
}

Write-Host 'Windows kiosk policy activation remains fail-closed; no Windows lockdown policy is applied by the current installer.' -ForegroundColor Green
