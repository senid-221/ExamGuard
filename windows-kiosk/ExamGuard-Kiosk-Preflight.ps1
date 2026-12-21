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
$cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$editionId = [string]$cv.EditionID
$displayVersion = [string]$cv.DisplayVersion
$buildNumber = [int]$os.BuildNumber
$isWindows10 = [int]$os.Version.Split('.')[0] -eq 10 -and $buildNumber -lt 22000
$isWindows11 = [int]$os.Version.Split('.')[0] -eq 10 -and $buildNumber -ge 22000

# Keyboard Filter is officially supported only on Education, Enterprise, and IoT Enterprise
# families (including their LTSC variants). Pro Education is not treated as supported here.
$keyboardFilterSupported = $editionId -match '^(Education|EducationN|Enterprise|EnterpriseN|EnterpriseS|IoTEnterprise|IoTEnterpriseS)$'
$assignedAccessSupported = $editionId -match '^(Professional|ProfessionalN|ProfessionalEducation|ProfessionalEducationN|Education|EducationN|Enterprise|EnterpriseN|EnterpriseS|IoTEnterprise|IoTEnterpriseS)$'
$windows10StandardServicing = $isWindows10 -and $editionId -notmatch '(EnterpriseS|IoTEnterpriseS)'
$windows10SupportWarning = $windows10StandardServicing -and $buildNumber -ge 19045

$edgeCandidates = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$edgePath = $edgeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
$edgeVersion = $null
if ($edgePath) { $edgeVersion = (Get-Item -LiteralPath $edgePath).VersionInfo.ProductVersion }

$assignedAccessCommand = [bool](Get-Command -Name 'Set-AssignedAccess' -ErrorAction SilentlyContinue)
$keyboardFilterFeature = 'NotQueried'
try {
    $feature = Get-WindowsOptionalFeature -Online -FeatureName 'Client-KeyboardFilter' -ErrorAction Stop
    $keyboardFilterFeature = [string]$feature.State
} catch {
    $keyboardFilterFeature = 'UnavailableOrNotQueryable'
}

$cameraDevices = @()
try {
    if (Get-Command -Name 'Get-PnpDevice' -ErrorAction SilentlyContinue) {
        $cameraDevices = @(Get-PnpDevice -Class Camera -ErrorAction SilentlyContinue |
            Select-Object -First 10 @{Name='Name';Expression={$_.FriendlyName}}, Status)
    }
} catch { $cameraDevices = @() }

$osFamily = if ($isWindows11) { 'Windows 11' } elseif ($isWindows10) { 'Windows 10' } else { 'Unknown Windows client' }
$editionAssessment = if (-not $assignedAccessSupported) {
    'UnsupportedForExamGuardManagedKiosk'
} elseif ($keyboardFilterSupported) {
    'CandidateForFullLockdownAfterPolicyAndRecoveryTests'
} else {
    'EdgeOrAssignedAccessOnly_NoSystemWideShortcutFilter'
}
$servicingAssessment = if ($windows10SupportWarning) {
    'Windows10_22H2_EndOfSupport_2025-10-14_VerifyESUOrLTSC'
} elseif ($isWindows10) {
    'VerifyExactLTSCOrESULifecycle'
} elseif ($isWindows11) {
    'CheckWindows11BuildServicingStatus'
} else {
    'ManualReviewRequired'
}

$report = [ordered]@{
    product = 'ExamGuard Windows Kiosk Preflight'
    schemaVersion = 2
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
    computerName = $env:COMPUTERNAME
    operatingSystem = [ordered]@{
        caption = $os.Caption
        family = $osFamily
        version = $os.Version
        buildNumber = $buildNumber
        architecture = $os.OSArchitecture
        editionId = $editionId
        displayVersion = $displayVersion
        editionAssessment = $editionAssessment
        servicingAssessment = $servicingAssessment
    }
    windowsCapabilities = [ordered]@{
        assignedAccessEditionSupported = $assignedAccessSupported
        assignedAccessPowerShellCommandAvailable = $assignedAccessCommand
        keyboardFilterEditionSupported = $keyboardFilterSupported
        keyboardFilterOptionalFeatureState = $keyboardFilterFeature
        administratorAccountCanBeExemptedFromKeyboardFilter = $true
        policyActivationAndReversalTestRequired = $true
    }
    capabilities = [ordered]@{
        runningAsAdministrator = (Test-IsAdministrator)
        microsoftEdgeInstalled = [bool]$edgePath
        microsoftEdgeVersion = $edgeVersion
        cameraDevicesDetected = $cameraDevices.Count
        cameraDevices = $cameraDevices
    }
    deploymentDecision = [ordered]@{
        eligibleForPilot = ($assignedAccessSupported -and [bool]$edgePath -and -not $windows10SupportWarning)
        fullShortcutFilteringAvailableByEdition = $keyboardFilterSupported
        requiresManualLifecycleVerification = ($isWindows10 -or -not $isWindows11)
        productionApproved = $false
        reasons = @(
            'Preflight is diagnostic only and never applies Windows kiosk policy.',
            'Keyboard Filter availability is determined by supported edition; feature state must be verified by an administrator.',
            'Assigned Access alone does not block Alt+Tab, Alt+F4, or Ctrl+Alt+Delete.',
            'Windows 10 22H2 requires proof of applicable ESU enrollment; LTSC builds require exact lifecycle verification.',
            'ExamGuard must pass policy activation, automatic restoration, administrator recovery, and power/network interruption tests.'
        )
    }
    guidance = @(
        'This report is diagnostic only. It does not change Windows settings.',
        'Keep a separate, tested local administrator recovery account outside the restricted student account.',
        'Do not mark this device as kiosk-locked based on this report.',
        'Do not deploy to production until all required recovery tests pass.'
    )
}

$parent = Split-Path -Parent $OutputPath
if ($parent -and -not (Test-Path -LiteralPath $parent)) {
    New-Item -ItemType Directory -Path $parent -Force | Out-Null
}
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $OutputPath -Encoding UTF8

Write-Host 'ExamGuard kiosk preflight completed.' -ForegroundColor Green
Write-Host "Windows edition: $editionId ($osFamily, build $buildNumber)"
Write-Host "Assigned Access edition support: $assignedAccessSupported"
Write-Host "Keyboard Filter edition support: $keyboardFilterSupported"
Write-Host "Keyboard Filter feature state: $keyboardFilterFeature"
Write-Host "Edge installed: $([bool]$edgePath)"
Write-Host "Servicing assessment: $servicingAssessment"
Write-Host "Report saved to: $OutputPath"
Write-Host 'No Windows kiosk settings were changed.' -ForegroundColor Yellow
