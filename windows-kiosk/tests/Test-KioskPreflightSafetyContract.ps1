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
    if ($LASTEXITCODE -ne 0) { throw "Preflight script failed with exit code $LASTEXITCODE." }
    if (-not (Test-Path -LiteralPath $reportPath)) { throw 'Preflight did not write its JSON report.' }

    $report = Get-Content -LiteralPath $reportPath -Raw | ConvertFrom-Json
    $checks = [ordered]@{
        schemaVersion = ($report.schemaVersion -eq 3)
        assignedAccessConfiguredFalse = ($report.windowsCapabilities.assignedAccessConfiguredByCurrentInstaller -eq $false)
        keyboardFilterConfiguredFalse = ($report.windowsCapabilities.keyboardFilterConfiguredByCurrentInstaller -eq $false)
        systemWideFilteringConfiguredFalse = ($report.deploymentDecision.systemWideShortcutFilteringConfigured -eq $false)
        productionApprovalFalse = ($report.deploymentDecision.productionApproved -eq $false)
        editionSupportIsBoolean = ($report.windowsCapabilities.assignedAccessEditionSupported -is [bool] -and
            $report.windowsCapabilities.keyboardFilterEditionSupported -is [bool])
        profileDoesNotClaimFullLockdown = ([string]$report.deploymentDecision.deploymentProfile -notmatch 'FullLockdown|FullyLocked')
        diagnosticOnlyGuidance = (@($report.guidance) -match 'diagnostic only').Count -gt 0
    }

    $failed = @($checks.GetEnumerator() | Where-Object { -not $_.Value })
    foreach ($check in $checks.GetEnumerator()) {
        $status = if ($check.Value) { 'PASS' } else { 'FAIL' }
        Write-Host "$status $($check.Key)"
    }
    if ($failed.Count -gt 0) {
        throw "Kiosk preflight safety contract failed: $($failed.Name -join ', ')"
    }
    Write-Host 'ExamGuard Windows kiosk preflight safety contract passed.' -ForegroundColor Green
}
finally {
    Remove-Item -LiteralPath $tempDirectory -Recurse -Force -ErrorAction SilentlyContinue
}
