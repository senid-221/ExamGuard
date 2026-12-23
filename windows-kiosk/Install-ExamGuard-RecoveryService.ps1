[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidateScript({Test-Path -LiteralPath $_ -PathType Container})][string]$PublishDirectory,
  [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')][string]$DeviceId,
  [Parameter(Mandatory=$true)][string]$StudentUserName,
  [Parameter(Mandatory=$true)][ValidatePattern('^[A-Za-z0-9._-]{1,128}$')][string]$KeyId,
  [Parameter(Mandatory=$true)][ValidateScript({Test-Path -LiteralPath $_ -PathType Leaf})][string]$PublicKeyPath
)

$ErrorActionPreference = 'Stop'
$serviceName = 'ExamGuardProtectedRecovery'
$serviceDisplayName = 'ExamGuard Protected Recovery'
$installPath = Join-Path $env:ProgramFiles 'ExamGuard\RecoveryService'
$dataPath = Join-Path $env:ProgramData 'ExamGuard'
$keysPath = Join-Path $dataPath 'Keys'
$recoveryPath = Join-Path $dataPath 'Recovery'
$transactionsPath = Join-Path $recoveryPath 'Transactions'
$exeName = 'ExamGuard.RecoveryService.exe'
$sourceExe = Join-Path $PublishDirectory $exeName
$targetExe = Join-Path $installPath $exeName
$keyTarget = Join-Path $keysPath ($KeyId + '.pem')

function Set-ProtectedDirectoryAcl([string]$Path) {
  New-Item -ItemType Directory -Path $Path -Force | Out-Null
  $acl = Get-Acl -LiteralPath $Path
  $acl.SetAccessRuleProtection($true, $false)
  $systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
  $adminsSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
  $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
  Set-Acl -LiteralPath $Path -AclObject $acl
}

function Get-PublicKeyBytes([string]$Path) {
  $pem = Get-Content -LiteralPath $Path -Raw
  if ($pem -match 'PRIVATE KEY') {
    throw 'The device provisioning file must contain a public key only. Never copy the API private signing key to a Windows device.'
  }
  $rsa = [Security.Cryptography.RSA]::Create()
  try {
    $rsa.ImportFromPem($pem)
    if ($rsa.KeySize -lt 2048) { throw 'Recovery signing public keys must be at least 2048 bits.' }
    return ,$rsa.ExportSubjectPublicKeyInfo()
  } finally {
    $rsa.Dispose()
  }
}

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Recovery Service installation is supported only on Windows.' }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Run this installer from an elevated PowerShell session.'
}

$student = Get-LocalUser -Name $StudentUserName -ErrorAction Stop
if (-not $student.Enabled) { throw 'The configured ExamGuard student account must be enabled.' }
$studentSid = $student.SID.Value
$adminMembers = @(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop)
if ($adminMembers | Where-Object { $_.SID.Value -eq $studentSid }) {
  throw 'The ExamGuard student account is an administrator. Keep the student account standard and retain a separate administrator recovery account.'
}
if ($studentSid -notmatch '^S-1-5-21-(?:[0-9]+-){3}[0-9]+$') {
  throw 'The student account SID is not a valid local/domain user SID.'
}

if (-not (Test-Path -LiteralPath $sourceExe -PathType Leaf)) {
  throw "Published Recovery Service executable not found: $sourceExe. Publish the net8.0-windows win-x64 project first."
}
$runtimeList = & dotnet --list-runtimes 2>$null
if ($LASTEXITCODE -ne 0 -or -not ($runtimeList | Where-Object { $_ -match '^Microsoft\.NETCore\.App 8\.' })) {
  throw 'The .NET 8 runtime is required because this Recovery Service publish is framework-dependent. Install the .NET 8 Windows runtime, then rerun this installer.'
}
$publicKeyBytes = Get-PublicKeyBytes $PublicKeyPath

Set-ProtectedDirectoryAcl $installPath
Set-ProtectedDirectoryAcl $dataPath
Set-ProtectedDirectoryAcl $keysPath
Set-ProtectedDirectoryAcl $recoveryPath
Set-ProtectedDirectoryAcl $transactionsPath

if (Test-Path -LiteralPath $keyTarget) {
  $existingBytes = Get-PublicKeyBytes $keyTarget
  if ([Convert]::ToBase64String($existingBytes) -ne [Convert]::ToBase64String($publicKeyBytes)) {
    throw "Trusted key ID '$KeyId' already exists with different key material. Use a new key ID for rotation."
  }
} else {
  Copy-Item -LiteralPath $PublicKeyPath -Destination $keyTarget
}
$keysAcl = Get-Acl -LiteralPath $keysPath
$keysAcl.SetAccessRuleProtection($true, $false)
$systemSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$adminsSid = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$keysAcl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
$keysAcl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
Set-Acl -LiteralPath $keysPath -AclObject $keysAcl

$existingService = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
if ($existingService -and $existingService.Status -ne 'Stopped') {
  Stop-Service -Name $serviceName -Force
  (Get-Service -Name $serviceName).WaitForStatus('Stopped',[TimeSpan]::FromSeconds(30))
}

Get-ChildItem -LiteralPath $PublishDirectory -Force | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $installPath -Recurse -Force
}



if (-not $existingService) {
  & sc.exe create $serviceName binPath= ('"' + $targetExe + '"') start= delayed-auto obj= LocalSystem DisplayName= $serviceDisplayName | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "sc.exe create failed with exit code $LASTEXITCODE." }
} else {
  & sc.exe config $serviceName binPath= ('"' + $targetExe + '"') start= delayed-auto obj= LocalSystem | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "sc.exe config failed with exit code $LASTEXITCODE." }
}

$serviceRegistryPath = "SYSTEM\CurrentControlSet\Services\$serviceName"
$serviceRegistry = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($serviceRegistryPath,$true)
if (-not $serviceRegistry) { throw 'Unable to open the Recovery Service configuration registry key.' }
try {
  $serviceRegistry.SetValue('Environment',[string[]]@(
    "EXAMGUARD_DEVICE_ID=$DeviceId",
    "EXAMGUARD_STUDENT_SID=$studentSid"
  ),[Microsoft.Win32.RegistryValueKind]::MultiString)
} finally {
  $serviceRegistry.Dispose()
}

& sc.exe failure $serviceName reset= 86400 actions= restart/5000/restart/15000/restart/30000 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Unable to configure service recovery actions (exit $LASTEXITCODE)." }
& sc.exe description $serviceName 'Captures and protects ExamGuard Windows kiosk recovery baselines. Does not enable Windows lockdown.' | Out-Null

Start-Service -Name $serviceName
(Get-Service -Name $serviceName).WaitForStatus('Running',[TimeSpan]::FromSeconds(30))

Write-Host ''
Write-Host 'ExamGuard Protected Recovery Service installed and running.' -ForegroundColor Green
Write-Host "Service: $serviceName (LocalSystem)"
Write-Host "Device ID: $DeviceId"
Write-Host "Student SID: $studentSid"
Write-Host "Trusted public key: $keyTarget"
Write-Host "Protected transaction store: $transactionsPath"
Write-Host 'This installs the baseline preparation service only. It does not enable Assigned Access, Keyboard Filter, or Windows lockdown.'
