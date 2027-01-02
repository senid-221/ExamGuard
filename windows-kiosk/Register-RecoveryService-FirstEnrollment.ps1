param(
  [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z0-9._-]{1,128}$')][string]$KeyId,
  [Parameter(Mandatory=$true)][ValidateScript({Test-Path -LiteralPath $_ -PathType Leaf})][string]$PublicKeyPath
)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run setup as Administrator.' }
$pem = Get-Content -LiteralPath $PublicKeyPath -Raw
if ($pem -match 'PRIVATE KEY') { throw 'Only the API PUBLIC key may be supplied. Never copy the API private key to Windows.' }
$rsa = [Security.Cryptography.RSA]::Create()
try { $rsa.ImportFromPem($pem); if ($rsa.KeySize -lt 2048) { throw 'API public key must be RSA 2048-bit or stronger.' } }
finally { $rsa.Dispose() }
$root = Join-Path $env:ProgramData 'ExamGuard\Provisioning'
New-Item -ItemType Directory -Path $root -Force | Out-Null
$target = Join-Path $root ($KeyId + '.pem')
Copy-Item -LiteralPath $PublicKeyPath -Destination $target -Force
$taskName = 'ExamGuard Recovery Service First-Enrollment Setup'
$bootstrap = Join-Path $PSScriptRoot 'Install-RecoveryService-AfterEnrollment.ps1'
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $bootstrap + '" -KeyId "' + $KeyId + '" -PublicKeyPath "' + $target + '"'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 365)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Installs the read-only ExamGuard Recovery Service pilot after the student device has enrolled.' -Force | Out-Null
Write-Host 'Recovery Service pilot is staged. It will install automatically after the Agent creates device.json. Windows lockdown remains disabled.'
