[CmdletBinding()]
param([string]$TemplateRoot = (Join-Path $PSScriptRoot '..\templates'))
$ErrorActionPreference = 'Stop'

$xmlFiles = @(
    (Join-Path $TemplateRoot 'assigned-access\windows10-edge-kiosk.xml'),
    (Join-Path $TemplateRoot 'assigned-access\windows11-edge-kiosk.xml')
)
foreach ($file in $xmlFiles) {
    if (-not (Test-Path -LiteralPath $file)) { throw "Missing template: $file" }
    [xml]$xml = Get-Content -LiteralPath $file -Raw
    $ns = [Xml.XmlNamespaceManager]::new($xml.NameTable)
    $ns.AddNamespace('aa', 'http://schemas.microsoft.com/AssignedAccess/2017/config')
    if (-not $xml.SelectSingleNode('/aa:AssignedAccessConfiguration/aa:Profiles/aa:Profile/aa:KioskModeApp', $ns)) {
        throw "Missing KioskModeApp node: $file"
    }
    $account = $xml.SelectSingleNode('/aa:AssignedAccessConfiguration/aa:Configs/aa:Config/aa:Account', $ns)
    if (-not $account -or $account.InnerText -ne 'ExamGuardStudent') {
        throw "Template must target ExamGuardStudent: $file"
    }
    if ((Get-Content -LiteralPath $file -Raw) -notmatch 'Not applied by current ExamGuard installer') {
        throw "Template must be marked reference-only: $file"
    }
}

$matrixPath = Join-Path $TemplateRoot 'profile-matrix.json'
if (-not (Test-Path -LiteralPath $matrixPath)) { throw 'Missing profile-matrix.json.' }
$matrix = Get-Content -LiteralPath $matrixPath -Raw | ConvertFrom-Json
if (-not $matrix.globalSafetyRules -or $matrix.profiles.Count -lt 3) {
    throw 'Profile matrix is missing safety rules or edition profiles.'
}
foreach ($profile in $matrix.profiles) {
    if ($profile.fullLockdownClaimAllowed -ne $false) {
        throw "Profile '$($profile.id)' must not authorize a Full Lockdown claim."
    }
}
if (@($matrix.profiles | Where-Object { $_.id -eq 'windows-pro-edge-process' -and $_.keyboardFilterSupported -eq $false }).Count -ne 1) {
    throw 'Windows Pro must remain marked as no Keyboard Filter.'
}

# Windows 10/11 acceptance must not be gated by edition or an arbitrary build floor.
$installerPath = Join-Path $PSScriptRoot '..\Install-ExamGuard-Kiosk.ps1'
$installerSource = Get-Content -LiteralPath $installerPath -Raw
if ($installerSource -match '\$knownEdition|Unknown Windows edition|pilot baseline|servicing has ended.*installation stopped') {
    throw 'Installer must not reject Windows 10/11 based on Edition or a build/servicing gate.'
}
if ($installerSource -notmatch '\$isWin10\s*=.*10240.*22000' -or $installerSource -notmatch '\$isWin11\s*=.*22000') {
    throw 'Installer must identify Windows 10 and Windows 11 families without a newer build floor.'
}
if ($installerSource -notmatch 'Windows10Or11_ExamGuardManagedEdgeCapabilityChecked') {
    throw 'Installer must select the shared Windows 10/11 capability-checked profile.'
}

Write-Host 'ExamGuard kiosk template safety checks passed.' -ForegroundColor Green
