[CmdletBinding()]
param(
    [string]$PackageRoot = (Join-Path $PSScriptRoot '..\..\dist\public\downloads\examguard-kiosk')
)
$ErrorActionPreference = 'Stop'

$required = @(
    'templates\README.md',
    'templates\profile-matrix.json',
    'templates\assigned-access\windows10-edge-kiosk.xml',
    'templates\assigned-access\windows11-edge-kiosk.xml'
)
foreach ($relative in $required) {
    $path = Join-Path $PackageRoot $relative
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Installer package is missing kiosk reference asset: $relative"
    }
}
$matrix = Get-Content -LiteralPath (Join-Path $PackageRoot 'templates\profile-matrix.json') -Raw | ConvertFrom-Json
$proProfile = @($matrix.profiles | Where-Object {
    $_.id -eq 'windows-pro-edge-process' -and
    $_.mode -eq 'examguard-managed-edge-process' -and
    $_.keyboardFilterSupported -eq $false -and
    $_.fullLockdownClaimAllowed -eq $false
})
if ($proProfile.Count -ne 1) {
    throw 'Packaged profile matrix must keep Windows Pro in limited Edge-process mode without Keyboard Filter or Full Lockdown claims.'
}
$homeProfile = @($matrix.profiles | Where-Object {
    $_.id -eq 'windows-home-edge-process-only' -and
    $_.mode -eq 'examguard-managed-edge-process' -and
    $_.keyboardFilterSupported -eq $false -and
    $_.fullLockdownClaimAllowed -eq $false
})
if ($homeProfile.Count -ne 1) {
    throw 'Packaged profile matrix must explicitly keep Windows Home in limited Edge-process mode without Keyboard Filter or Full Lockdown claims.'
}
if (@($matrix.profiles | Where-Object { $_.fullLockdownClaimAllowed -ne $false }).Count -gt 0) {
    throw 'No packaged reference profile may authorize a Full Lockdown claim.'
}
$installer = Get-Content -LiteralPath (Join-Path $PackageRoot 'Install-ExamGuard-Kiosk.ps1') -Raw
if ($installer -match 'Set-AssignedAccess|AssignedAccessConfiguration|Client-KeyboardFilter|Enable-WindowsOptionalFeature') {
    throw 'The current installer must not silently activate native Windows kiosk policy from reference templates.'
}
Write-Host 'ExamGuard kiosk template package safety checks passed for Windows Home and Pro.' -ForegroundColor Green
