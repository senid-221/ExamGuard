[CmdletBinding()]
param(
    [string]$OutputPath = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'ExamGuard-Kiosk-Preflight.json')
)

$ErrorActionPreference = 'Stop'

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

$os = Get-CimInstance -ClassName Win32_OperatingSystem
$editionId = ''
$displayVersion = ''
try {
    $cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $editionId = [string]$cv.EditionID
    $displayVersion = [string]$cv.DisplayVersion
} catch {
    $editionId = 'Unknown'
}

$edgeCandidates = @(
    "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$edgePath = $edgeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
$edgeVersion = $null
if ($edgePath) {
    $edgeVersion = (Get-Item $edgePath).VersionInfo.ProductVersion
}

$assignedAccessCommand = [bool](Get-Command -Name 'Set-AssignedAccess' -ErrorAction SilentlyContinue)
$cameraDevices = @()
try {
    if (Get-Command -Name 'Get-PnpDevice' -ErrorAction SilentlyContinue) {
        $cameraDevices = @(Get-PnpDevice -Class Camera -ErrorAction SilentlyContinue |
            Select-Object -First 10 @{Name='Name';Expression={$_.FriendlyName}}, Status)
    }
} catch {
    $cameraDevices = @()
}

$editionClass = if ($editionId -match 'Core|Home') {
    'Limited'
} elseif ($editionId -match 'Professional|Education|Enterprise') {
    'PotentiallySupported'
} else {
    'NeedsManualReview'
}

$report = [ordered]@{
    product = 'ExamGuard Windows Kiosk Preflight'
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
    computerName = $env:COMPUTERNAME
    operatingSystem = [ordered]@{
        caption = $os.Caption
        version = $os.Version
        buildNumber = $os.BuildNumber
        architecture = $os.OSArchitecture
        editionId = $editionId
        displayVersion = $displayVersion
        editionAssessment = $editionClass
    }
    capabilities = [ordered]@{
        runningAsAdministrator = (Test-IsAdministrator)
        microsoftEdgeInstalled = [bool]$edgePath
        microsoftEdgeVersion = $edgeVersion
        assignedAccessPowerShellCommandAvailable = $assignedAccessCommand
        cameraDevicesDetected = $cameraDevices.Count
        cameraDevices = $cameraDevices
    }
    guidance = @(
        'This report is diagnostic only. It does not change Windows settings.',
        'Confirm Assigned Access support for this exact Windows edition and build before deployment.',
        'Use a dedicated exam account and retain a tested administrator recovery method.',
        'Do not mark this device as kiosk-locked based on this report.'
    )
}

$parent = Split-Path -Parent $OutputPath
if ($parent -and -not (Test-Path $parent)) {
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
}
$report | ConvertTo-Json -Depth 6 | Set-Content -Path $OutputPath -Encoding UTF8

Write-Host 'ExamGuard kiosk preflight completed.' -ForegroundColor Green
Write-Host "Windows edition: $editionId"
Write-Host "Edge installed: $([bool]$edgePath)"
Write-Host "Assigned Access cmdlet available: $assignedAccessCommand"
Write-Host "Camera devices detected: $($cameraDevices.Count)"
Write-Host "Report saved to: $OutputPath"
Write-Host 'No Windows kiosk settings were changed.' -ForegroundColor Yellow
