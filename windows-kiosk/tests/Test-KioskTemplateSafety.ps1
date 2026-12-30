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
Write-Host 'ExamGuard kiosk template safety checks passed.' -ForegroundColor Green
