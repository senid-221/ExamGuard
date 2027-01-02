[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)]
    [ValidateNotNullOrEmpty()]
    [string]$TransactionId,

    [ValidateSet('Classify','Rollback','Status')]
    [string]$Action = 'Classify',

    [string]$RecoveryServiceExe = 'ExamGuard.RecoveryService.exe'
)
$ErrorActionPreference = 'Stop'

# Recovery requires Administrator to access protected stores and Windows policy.
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Administrator privileges are required for ExamGuard recovery operations.'
}

if (-not (Test-Path -LiteralPath $RecoveryServiceExe)) {
    # Try to find it in common locations
    $candidates = @(
        Join-Path $env:ProgramFiles 'ExamGuard\RecoveryService\ExamGuard.RecoveryService.exe',
        Join-Path $env:ProgramFiles 'ExamGuard\ExamGuard.RecoveryService.exe',
        (Get-Command $RecoveryServiceExe -ErrorAction SilentlyContinue).Source
    )
    $found = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($found) { $RecoveryServiceExe = $found }
    else { throw "Recovery Service executable not found: $RecoveryServiceExe" }
}

Write-Host "ExamGuard Recovery Service: $RecoveryServiceExe" -ForegroundColor Cyan
Write-Host "Transaction: $TransactionId" -ForegroundColor Cyan
Write-Host "Action: $Action" -ForegroundColor Cyan

switch ($Action) {
    'Classify' {
        Write-Host 'Classifying transaction state...' -ForegroundColor Cyan
        & $RecoveryServiceExe resume --transaction $TransactionId
        $exitCode = $LASTEXITCODE
        if ($exitCode -eq 0) {
            Write-Host 'Transaction is terminal (verified) or at reboot boundary (Continue).' -ForegroundColor Green
        } elseif ($exitCode -eq 1) {
            Write-Host 'Transaction requires administrator/restore review.' -ForegroundColor Yellow
        } elseif ($exitCode -eq 2) {
            Write-Host 'Invalid transaction ID or usage error.' -ForegroundColor Red
        } else {
            Write-Host "Unexpected exit code: $exitCode" -ForegroundColor Red
        }
        exit $exitCode
    }
    'Rollback' {
        Write-Host 'Initiating rollback for transaction...' -ForegroundColor Cyan
        Write-Warning 'Rollback requires the Recovery Service to be running as SYSTEM with access to protected stores.'
        Write-Warning 'This CLI cannot directly trigger rollback; the Recovery Service performs rollback'
        Write-Warning 'automatically when a transaction fails during activation.'
        Write-Host ''
        Write-Host 'To review transaction state for manual recovery:' -ForegroundColor Cyan
        & $RecoveryServiceExe resume --transaction $TransactionId
        exit $LASTEXITCODE
    }
    'Status' {
        Write-Host 'Querying transaction status...' -ForegroundColor Cyan
        & $RecoveryServiceExe resume --transaction $TransactionId
        exit $LASTEXITCODE
    }
}