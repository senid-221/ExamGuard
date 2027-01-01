[CmdletBinding()]
param(
    [string]$PreflightScript = (Join-Path $PSScriptRoot '..\ExamGuard-Kiosk-Preflight.ps1')
)

$ErrorActionPreference = 'Stop'
$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ("ExamGuard-Kiosk-Preflight-" + [guid]::NewGuid().ToString('N'))
$reportPath = Join-Path $tempDirectory 'preflight.json'
try {
    New-Item -ItemType Directory -Path $tempDirectory -Force | Out-Null
    & $PreflightScript -OutputPath $reportPath
    if (-not (Test-Path -LiteralPath $reportPath)) { throw 'Preflight did not write its JSON report.' }

    $report = Get-Content -LiteralPath $reportPath -Raw | ConvertFrom-Json
    $hostOs = Get-CimInstance -ClassName Win32_OperatingSystem
    $expectedFamily = 'Unknown Windows client'
    if ([int]$hostOs.ProductType -eq 1) {
        if ([int]$hostOs.BuildNumber -ge 22000) {
            $expectedFamily = 'Windows 11'
        } else {
            $expectedFamily = 'Windows 10'
        }
    }
    $serverNotEligibleForPilot = $true
    if ([int]$hostOs.ProductType -ne 1) {
        $serverNotEligibleForPilot = ($report.deploymentDecision.eligibleForPilot -eq $false)
    }
    $checks = [ordered]@{
      windowsClientFamilyAccurate = ($report.operatingSystem.family -eq $expectedFamily)
      serverNotEligibleForPilot = $serverNotEligibleForPilot
        schemaVersion = ($report.schemaVersion -eq 3)
        assignedAccessConfiguredFalse = ($report.windowsCapabilities.assignedAccessConfiguredByCurrentInstaller -eq $false)
        keyboardFilterConfiguredFalse = ($report.windowsCapabilities.keyboardFilterConfiguredByCurrentInstaller -eq $false)
        keyboardFilterAdministratorExemptionNotClaimed = ($report.windowsCapabilities.keyboardFilterAdministratorExemptionConfigured -eq $false)
        keyboardFilterEffectiveRulesNotClaimed = ($report.windowsCapabilities.keyboardFilterEffectiveRulesVerified -eq $false)
        assignedAccessEffectiveSessionNotClaimed = ($report.windowsCapabilities.assignedAccessEffectiveSessionVerified -eq $false)
        systemWideFilteringConfiguredFalse = ($report.deploymentDecision.systemWideShortcutFilteringConfigured -eq $false)
        productionApprovalFalse = ($report.deploymentDecision.productionApproved -eq $false)
        fullLockdownReadyFalse = ($report.deploymentDecision.fullLockdownReady -eq $false)
        effectiveBehaviorNotVerified = ($report.deploymentDecision.effectiveLockdownBehaviorVerified -eq $false)
        editionSupportIsBoolean = ($report.windowsCapabilities.assignedAccessEditionSupported -is [bool] -and
            $report.windowsCapabilities.keyboardFilterEditionSupported -is [bool])
        profileDoesNotClaimFullLockdown = ([string]$report.deploymentDecision.deploymentProfile -notmatch 'FullLockdown|FullyLocked')
        diagnosticOnlyGuidance = (@($report.guidance) -match 'diagnostic only').Count -gt 0
        processInventoryIsPresent = ($null -ne $report.capabilities.processInventory)
        processInventoryHasNoCommandLines = (@($report.capabilities.processInventory | Get-Member -Name commandLine -ErrorAction SilentlyContinue).Count -eq 0)
        processCountsAreNonNegative = ([int]$report.capabilities.examGuardProcessCount -ge 0 -and [int]$report.capabilities.edgeProcessCount -ge 0)
    }

    $failed = @($checks.GetEnumerator() | Where-Object { -not $_.Value })
    foreach ($check in $checks.GetEnumerator()) {
        if ($check.Value) {
            Write-Host "PASS $($check.Key)"
        } else {
            Write-Host "FAIL $($check.Key)"
        }
    }
    if ($failed.Count -gt 0) {
        throw "Kiosk preflight safety contract failed: $($failed.Name -join ', ')"
    }
    Write-Host 'ExamGuard Windows kiosk preflight safety contract passed.' -ForegroundColor Green
}
finally {
    Remove-Item -LiteralPath $tempDirectory -Recurse -Force -ErrorAction SilentlyContinue
}
