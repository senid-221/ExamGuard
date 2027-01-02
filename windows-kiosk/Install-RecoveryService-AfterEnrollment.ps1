param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z0-9._-]{1,128}$')][string]$KeyId,
  [Parameter(Mandatory=$true)][ValidateScript({Test-Path -LiteralPath $_ -PathType Leaf})][string]$PublicKeyPath
)
$ErrorActionPreference = 'Stop'
$taskName = 'ExamGuard Recovery Service First-Enrollment Setup'
$root = Join-Path $env:ProgramData 'ExamGuard\Provisioning'
$log = Join-Path $root 'recovery-bootstrap.log'
$serviceName = 'ExamGuardProtectedRecovery'
try {
  New-Item -ItemType Directory -Path $root -Force | Out-Null
  $existingService = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
  if ($existingService) {
    if ($existingService.Status -ne 'Running') {
      Start-Service -Name $serviceName
      (Get-Service -Name $serviceName).WaitForStatus('Running',[TimeSpan]::FromSeconds(30))
    }
    if ((Get-Service -Name $serviceName).Status -ne 'Running') { throw 'Existing Recovery Service is not running; keeping the bootstrap task for retry.' }
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
    exit 0
  }
  $devicePath = Join-Path $env:ProgramData 'ExamGuard\Agent\device.json'
  if (-not (Test-Path -LiteralPath $devicePath -PathType Leaf)) { exit 0 }
  $device = Get-Content -LiteralPath $devicePath -Raw | ConvertFrom-Json -ErrorAction Stop
  $deviceId = [string]$device.deviceId
  if ($deviceId -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { throw 'Enrolled device.json does not contain a valid device UUID.' }
  $publish = Join-Path $PSScriptRoot 'RecoveryServicePilot'
  $installer = Join-Path $PSScriptRoot 'Install-ExamGuard-RecoveryService.ps1'
  & $installer -PublishDirectory $publish -DeviceId $deviceId -StudentUserName 'ExamGuardStudent' -KeyId $KeyId -PublicKeyPath $PublicKeyPath
  $installed = Get-Service -Name $serviceName -ErrorAction Stop
  if ($installed.Status -ne 'Running') { throw 'Recovery Service did not reach the Running state.' }
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) Recovery Service pilot installed for device $deviceId."
} catch {
  Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) ERROR: $($_.Exception.Message)"
  exit 1
}
