[CmdletBinding()]
param(
  [ValidatePattern('^https://')][string]$ApiBaseUrl,
  [ValidatePattern('^https://')][string]$WebOrigin,
  [string]$EnrollmentToken,
  [string]$KioskUserName = 'ExamGuardStudent'
)
$ErrorActionPreference='Stop'

# Fail-closed, read-only OS compatibility gate. The current installer deploys
# an ExamGuard-managed Edge process only; it never enables Assigned Access or
# Keyboard Filter and must not be described as full OS lockdown.
$osInfo = Get-CimInstance -ClassName Win32_OperatingSystem
$osVersion = [version]$osInfo.Version
$osBuild = [int]$osInfo.BuildNumber
$osEdition = [string](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
$osArchitecture = [string]$osInfo.OSArchitecture
$isWin10 = $osVersion.Major -eq 10 -and $osBuild -ge 10240 -and $osBuild -lt 22000
$isWin11 = $osVersion.Major -eq 10 -and $osBuild -ge 22000
$isClient = [int]$osInfo.ProductType -eq 1
$knownEdition = $osEdition -match '^(Core|CoreN|CoreSingleLanguage|Professional|ProfessionalN|ProfessionalEducation|ProfessionalEducationN|Education|EducationN|Enterprise|EnterpriseN|EnterpriseS|IoTEnterprise|IoTEnterpriseS)
# The EXE wrapper intentionally leaves these values out of process arguments.
# Prompt interactively so enrollment tokens are not exposed in command history.
if ([string]::IsNullOrWhiteSpace($ApiBaseUrl)) {
  $ApiBaseUrl = Read-Host 'Enter the HTTPS ExamGuard API/base URL'
}
if ($ApiBaseUrl -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS API/base URL is required.' }
if ([string]::IsNullOrWhiteSpace($WebOrigin)) {
  $WebOrigin = Read-Host 'Enter the HTTPS ExamGuard web application URL'
}
if ($WebOrigin -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS web application URL is required.' }
# Edge grants camera access without prompting only to this exact HTTPS origin.
# URL paths are intentionally removed because browser permissions are origin-scoped.
$webUri = [Uri]$WebOrigin
$cameraOrigin = $webUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')
if ($webUri.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($webUri.Host)) {
  throw 'The ExamGuard camera origin must be a valid HTTPS origin.'
}
$edgePolicyPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\VideoCaptureAllowedUrls'
if (-not (Test-Path -LiteralPath $edgePolicyPath)) {
  New-Item -Path $edgePolicyPath -Force | Out-Null
}
$cameraPolicy = Get-ItemProperty -LiteralPath $edgePolicyPath
$cameraOriginExists = $false
$usedCameraSlots = @()
foreach ($property in $cameraPolicy.PSObject.Properties) {
  if ($property.Name -match '^\d+$') {
    $usedCameraSlots += [int]$property.Name
    if ([string]::Equals([string]$property.Value, $cameraOrigin, [StringComparison]::OrdinalIgnoreCase)) {
      $cameraOriginExists = $true
    }
  }
}
if (-not $cameraOriginExists) {
  $cameraSlot = 1
  while ($usedCameraSlots -contains $cameraSlot) { $cameraSlot++ }
  New-ItemProperty -LiteralPath $edgePolicyPath -Name ([string]$cameraSlot) -PropertyType String -Value $cameraOrigin -Force | Out-Null
}
Write-Host "Microsoft Edge camera auto-allow is scoped to: $cameraOrigin" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) {
  $secureToken = Read-Host 'Paste the one-time device enrollment token (input is hidden)' -AsSecureString
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try { $EnrollmentToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
}
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) { throw 'A one-time enrollment token is required.' }
$statePath=Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath=Join-Path $env:ProgramFiles 'ExamGuard'
$account="$env:COMPUTERNAME\$KioskUserName"
$os=Get-CimInstance Win32_OperatingSystem
$edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
# The current installer manages an ExamGuard-bound Edge process only. Windows Home
# can use this limited browser kiosk profile; it must never be represented as
# Assigned Access or system-wide shortcut lockdown.
if ($KioskUserName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') {
  throw 'Kiosk account name must be 1-20 characters and use only letters, numbers, dot, underscore, or hyphen.'
}
$student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
if (-not $student) {
  Write-Host "The dedicated Windows account '$KioskUserName' is missing. The installer will create it as a standard local user."
  $studentPassword = Read-Host "Create a strong password for $KioskUserName (minimum 14 characters)" -AsSecureString
  $confirmPassword = Read-Host 'Confirm the Windows kiosk account password' -AsSecureString
  try {
    $passwordPointer = [IntPtr]::Zero
    $confirmPointer = [IntPtr]::Zero
    try {
      $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($studentPassword)
      $confirmPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmPassword)
      $passwordLength = [Runtime.InteropServices.Marshal]::ReadInt32($passwordPointer, -4) / 2
      $confirmLength = [Runtime.InteropServices.Marshal]::ReadInt32($confirmPointer, -4) / 2
      if ($passwordLength -lt 14) { throw 'The Windows kiosk account password must contain at least 14 characters.' }
      if ($passwordLength -ne $confirmLength) { throw 'The passwords do not match. Run the installer again and retry.' }
      for ($index = 0; $index -lt $passwordLength; $index++) {
        if ([Runtime.InteropServices.Marshal]::ReadInt16($passwordPointer, $index * 2) -ne
            [Runtime.InteropServices.Marshal]::ReadInt16($confirmPointer, $index * 2)) {
          throw 'The passwords do not match. Run the installer again and retry.'
        }
      }
    } finally {
      if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
      if ($confirmPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPointer) }
    }
    New-LocalUser -Name $KioskUserName -Password $studentPassword -Description 'Standard Windows account used only for ExamGuard student kiosk sessions.' -ErrorAction Stop | Out-Null
  } finally {
    if ($studentPassword) { $studentPassword.Dispose() }
    if ($confirmPassword) { $confirmPassword.Dispose() }
  }
  $student = Get-LocalUser -Name $KioskUserName -ErrorAction Stop
  Write-Host "Created standard Windows account '$env:COMPUTERNAME\\$KioskUserName'. Store its password securely; Windows sign-in will use this account."
}
if (-not $student.Enabled) { throw "The Windows kiosk account '$KioskUserName' exists but is disabled. Enable it through Windows account administration before continuing." }
$studentSid = $student.SID.Value
$adminMembers = @(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop)
if ($adminMembers | Where-Object { $_.SID.Value -eq $studentSid }) {
  throw "$KioskUserName is an administrator. Kiosk account must remain a standard user."
}
$edgeCandidates=@((Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\Edge\Application\msedge.exe'),(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
if(-not ($edgeCandidates|Where-Object {Test-Path -LiteralPath $_})){throw 'Microsoft Edge is not installed. Install Edge before continuing.'}
$agentSource=Join-Path $PSScriptRoot 'ExamGuard-Kiosk-Agent.ps1'
$embeddedAgentBase64='__EXAMGUARD_EMBEDDED_AGENT_BASE64__'
New-Item -ItemType Directory -Path $installPath -Force|Out-Null
if(Test-Path -LiteralPath $agentSource){
  Copy-Item -LiteralPath $agentSource -Destination (Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1') -Force
} elseif($embeddedAgentBase64 -ne '__EXAMGUARD_EMBEDDED_AGENT_BASE64__'){
  [IO.File]::WriteAllBytes((Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'),[Convert]::FromBase64String($embeddedAgentBase64))
} else {
  throw "Agent script not found beside installer and no embedded agent payload is present."
}
New-Item -ItemType Directory -Path $statePath -Force|Out-Null
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$adminsSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$stateAcl=Get-Acl $statePath
$stateAcl.SetAccessRuleProtection($true,$false)
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'Modify','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $statePath -AclObject $stateAcl
$installAcl=Get-Acl $installPath
$installAcl.SetAccessRuleProtection($true,$false)
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $installPath -AclObject $installAcl
@{ApiBaseUrl=$ApiBaseUrl.TrimEnd('/');WebOrigin=$WebOrigin.TrimEnd('/')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $statePath 'agent-config.json') -Encoding UTF8
Add-Type -AssemblyName System.Security
$entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($EnrollmentToken),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[Convert]::ToBase64String($protected)|Set-Content -LiteralPath (Join-Path $statePath 'enrollment-token.dpapi') -Encoding ASCII
$EnrollmentToken = $null
& netsh.exe http add urlacl url=http://127.0.0.1:17831/ user=$account | Out-Null
$agentPath=Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'
$arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$agentPath+'" -StatePath "'+$statePath+'"'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $account
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'ExamGuard Windows Kiosk Agent' -Action $action -Trigger $trigger -Principal $principal -Description 'Starts the ExamGuard school-owned Windows kiosk agent in the dedicated student desktop session.' -Force|Out-Null
$wsh=New-Object -ComObject WScript.Shell
$shortcut=$wsh.CreateShortcut((Join-Path $env:PUBLIC 'Desktop\ExamGuard.lnk'))
$shortcut.TargetPath=($edgeCandidates|Where-Object {Test-Path -LiteralPath $_}|Select-Object -First 1)
$shortcut.Arguments='--user-data-dir="'+(Join-Path $statePath 'EdgeProfile')+'" "'+$WebOrigin.TrimEnd('/')+'"'
$shortcut.WorkingDirectory=(Split-Path -Parent $shortcut.TargetPath)
$shortcut.Description='Open the ExamGuard student workspace. The Windows Agent switches this browser into kiosk mode only during an authorized exam.'
$shortcut.Save()
Write-Host ''
Write-Host 'ExamGuard agent bootstrap installed.' -ForegroundColor Green
Write-Host "Windows: $($os.Caption) / $edition"
Write-Host "Kiosk account: $account (standard user)"
Write-Host "Agent program: $installPath`nAgent data: $statePath"
Write-Host 'The agent will enroll and start when the dedicated kiosk account next signs in. Use the ExamGuard desktop shortcut to open the student workspace.'
Write-Host 'This bootstrap does not configure Windows Assigned Access or Keyboard Filter; it manages an Edge kiosk process only.'

if (-not $isClient -or (-not $isWin10 -and -not $isWin11)) {
  throw "Unsupported Windows release '$($osInfo.Caption)' build $osBuild. ExamGuard installer supports validated Windows 10/11 client builds only."
}
if (-not $knownEdition) {
  throw "Windows edition '$osEdition' is not in the ExamGuard compatibility matrix. Stop and request a compatibility review."
}
if ($osArchitecture -notmatch '64') {
  throw "Unsupported Windows architecture '$osArchitecture'. The current ExamGuard Recovery Service package is win-x64."
}
if ($isWin10 -and $osBuild -eq 19045) {
  Write-Warning 'Windows 10 22H2 standard servicing ended on 2025-10-14. Continue only if this device has verified ESU entitlement or an applicable LTSC lifecycle.'
  $servicingProof = Read-Host 'Type VERIFIED-ESU-OR-LTSC only after confirming the device lifecycle'
  if ($servicingProof -cne 'VERIFIED-ESU-OR-LTSC') {
    throw 'Windows 10 22H2 servicing coverage was not confirmed. Installation stopped without changing device settings.'
  }
}
$keyboardFilterEdition = $osEdition -match '^(Education|EducationN|Enterprise|EnterpriseN|EnterpriseS|IoTEnterprise|IoTEnterpriseS)
# The EXE wrapper intentionally leaves these values out of process arguments.
# Prompt interactively so enrollment tokens are not exposed in command history.
if ([string]::IsNullOrWhiteSpace($ApiBaseUrl)) {
  $ApiBaseUrl = Read-Host 'Enter the HTTPS ExamGuard API/base URL'
}
if ($ApiBaseUrl -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS API/base URL is required.' }
if ([string]::IsNullOrWhiteSpace($WebOrigin)) {
  $WebOrigin = Read-Host 'Enter the HTTPS ExamGuard web application URL'
}
if ($WebOrigin -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS web application URL is required.' }
# Edge grants camera access without prompting only to this exact HTTPS origin.
# URL paths are intentionally removed because browser permissions are origin-scoped.
$webUri = [Uri]$WebOrigin
$cameraOrigin = $webUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')
if ($webUri.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($webUri.Host)) {
  throw 'The ExamGuard camera origin must be a valid HTTPS origin.'
}
$edgePolicyPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\VideoCaptureAllowedUrls'
if (-not (Test-Path -LiteralPath $edgePolicyPath)) {
  New-Item -Path $edgePolicyPath -Force | Out-Null
}
$cameraPolicy = Get-ItemProperty -LiteralPath $edgePolicyPath
$cameraOriginExists = $false
$usedCameraSlots = @()
foreach ($property in $cameraPolicy.PSObject.Properties) {
  if ($property.Name -match '^\d+$') {
    $usedCameraSlots += [int]$property.Name
    if ([string]::Equals([string]$property.Value, $cameraOrigin, [StringComparison]::OrdinalIgnoreCase)) {
      $cameraOriginExists = $true
    }
  }
}
if (-not $cameraOriginExists) {
  $cameraSlot = 1
  while ($usedCameraSlots -contains $cameraSlot) { $cameraSlot++ }
  New-ItemProperty -LiteralPath $edgePolicyPath -Name ([string]$cameraSlot) -PropertyType String -Value $cameraOrigin -Force | Out-Null
}
Write-Host "Microsoft Edge camera auto-allow is scoped to: $cameraOrigin" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) {
  $secureToken = Read-Host 'Paste the one-time device enrollment token (input is hidden)' -AsSecureString
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try { $EnrollmentToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
}
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) { throw 'A one-time enrollment token is required.' }
$statePath=Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath=Join-Path $env:ProgramFiles 'ExamGuard'
$account="$env:COMPUTERNAME\$KioskUserName"
$os=Get-CimInstance Win32_OperatingSystem
$edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
# The current installer manages an ExamGuard-bound Edge process only. Windows Home
# can use this limited browser kiosk profile; it must never be represented as
# Assigned Access or system-wide shortcut lockdown.
if ($KioskUserName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') {
  throw 'Kiosk account name must be 1-20 characters and use only letters, numbers, dot, underscore, or hyphen.'
}
$student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
if (-not $student) {
  Write-Host "The dedicated Windows account '$KioskUserName' is missing. The installer will create it as a standard local user."
  $studentPassword = Read-Host "Create a strong password for $KioskUserName (minimum 14 characters)" -AsSecureString
  $confirmPassword = Read-Host 'Confirm the Windows kiosk account password' -AsSecureString
  try {
    $passwordPointer = [IntPtr]::Zero
    $confirmPointer = [IntPtr]::Zero
    try {
      $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($studentPassword)
      $confirmPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmPassword)
      $passwordLength = [Runtime.InteropServices.Marshal]::ReadInt32($passwordPointer, -4) / 2
      $confirmLength = [Runtime.InteropServices.Marshal]::ReadInt32($confirmPointer, -4) / 2
      if ($passwordLength -lt 14) { throw 'The Windows kiosk account password must contain at least 14 characters.' }
      if ($passwordLength -ne $confirmLength) { throw 'The passwords do not match. Run the installer again and retry.' }
      for ($index = 0; $index -lt $passwordLength; $index++) {
        if ([Runtime.InteropServices.Marshal]::ReadInt16($passwordPointer, $index * 2) -ne
            [Runtime.InteropServices.Marshal]::ReadInt16($confirmPointer, $index * 2)) {
          throw 'The passwords do not match. Run the installer again and retry.'
        }
      }
    } finally {
      if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
      if ($confirmPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPointer) }
    }
    New-LocalUser -Name $KioskUserName -Password $studentPassword -Description 'Standard Windows account used only for ExamGuard student kiosk sessions.' -ErrorAction Stop | Out-Null
  } finally {
    if ($studentPassword) { $studentPassword.Dispose() }
    if ($confirmPassword) { $confirmPassword.Dispose() }
  }
  $student = Get-LocalUser -Name $KioskUserName -ErrorAction Stop
  Write-Host "Created standard Windows account '$env:COMPUTERNAME\\$KioskUserName'. Store its password securely; Windows sign-in will use this account."
}
if (-not $student.Enabled) { throw "The Windows kiosk account '$KioskUserName' exists but is disabled. Enable it through Windows account administration before continuing." }
$studentSid = $student.SID.Value
$adminMembers = @(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop)
if ($adminMembers | Where-Object { $_.SID.Value -eq $studentSid }) {
  throw "$KioskUserName is an administrator. Kiosk account must remain a standard user."
}
$edgeCandidates=@((Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\Edge\Application\msedge.exe'),(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
if(-not ($edgeCandidates|Where-Object {Test-Path -LiteralPath $_})){throw 'Microsoft Edge is not installed. Install Edge before continuing.'}
$agentSource=Join-Path $PSScriptRoot 'ExamGuard-Kiosk-Agent.ps1'
$embeddedAgentBase64='__EXAMGUARD_EMBEDDED_AGENT_BASE64__'
New-Item -ItemType Directory -Path $installPath -Force|Out-Null
if(Test-Path -LiteralPath $agentSource){
  Copy-Item -LiteralPath $agentSource -Destination (Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1') -Force
} elseif($embeddedAgentBase64 -ne '__EXAMGUARD_EMBEDDED_AGENT_BASE64__'){
  [IO.File]::WriteAllBytes((Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'),[Convert]::FromBase64String($embeddedAgentBase64))
} else {
  throw "Agent script not found beside installer and no embedded agent payload is present."
}
New-Item -ItemType Directory -Path $statePath -Force|Out-Null
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$adminsSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$stateAcl=Get-Acl $statePath
$stateAcl.SetAccessRuleProtection($true,$false)
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'Modify','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $statePath -AclObject $stateAcl
$installAcl=Get-Acl $installPath
$installAcl.SetAccessRuleProtection($true,$false)
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $installPath -AclObject $installAcl
@{ApiBaseUrl=$ApiBaseUrl.TrimEnd('/');WebOrigin=$WebOrigin.TrimEnd('/')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $statePath 'agent-config.json') -Encoding UTF8
Add-Type -AssemblyName System.Security
$entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($EnrollmentToken),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[Convert]::ToBase64String($protected)|Set-Content -LiteralPath (Join-Path $statePath 'enrollment-token.dpapi') -Encoding ASCII
$EnrollmentToken = $null
& netsh.exe http add urlacl url=http://127.0.0.1:17831/ user=$account | Out-Null
$agentPath=Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'
$arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$agentPath+'" -StatePath "'+$statePath+'"'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $account
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'ExamGuard Windows Kiosk Agent' -Action $action -Trigger $trigger -Principal $principal -Description 'Starts the ExamGuard school-owned Windows kiosk agent in the dedicated student desktop session.' -Force|Out-Null
$wsh=New-Object -ComObject WScript.Shell
$shortcut=$wsh.CreateShortcut((Join-Path $env:PUBLIC 'Desktop\ExamGuard.lnk'))
$shortcut.TargetPath=($edgeCandidates|Where-Object {Test-Path -LiteralPath $_}|Select-Object -First 1)
$shortcut.Arguments='--user-data-dir="'+(Join-Path $statePath 'EdgeProfile')+'" "'+$WebOrigin.TrimEnd('/')+'"'
$shortcut.WorkingDirectory=(Split-Path -Parent $shortcut.TargetPath)
$shortcut.Description='Open the ExamGuard student workspace. The Windows Agent switches this browser into kiosk mode only during an authorized exam.'
$shortcut.Save()
Write-Host ''
Write-Host 'ExamGuard agent bootstrap installed.' -ForegroundColor Green
Write-Host "Windows: $($os.Caption) / $edition"
Write-Host "Kiosk account: $account (standard user)"
Write-Host "Agent program: $installPath`nAgent data: $statePath"
Write-Host 'The agent will enroll and start when the dedicated kiosk account next signs in. Use the ExamGuard desktop shortcut to open the student workspace.'
Write-Host 'This bootstrap does not configure Windows Assigned Access or Keyboard Filter; it manages an Edge kiosk process only.'

$deploymentProfile = if ($osEdition -match '^(Core|CoreN|CoreSingleLanguage)
# The EXE wrapper intentionally leaves these values out of process arguments.
# Prompt interactively so enrollment tokens are not exposed in command history.
if ([string]::IsNullOrWhiteSpace($ApiBaseUrl)) {
  $ApiBaseUrl = Read-Host 'Enter the HTTPS ExamGuard API/base URL'
}
if ($ApiBaseUrl -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS API/base URL is required.' }
if ([string]::IsNullOrWhiteSpace($WebOrigin)) {
  $WebOrigin = Read-Host 'Enter the HTTPS ExamGuard web application URL'
}
if ($WebOrigin -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS web application URL is required.' }
# Edge grants camera access without prompting only to this exact HTTPS origin.
# URL paths are intentionally removed because browser permissions are origin-scoped.
$webUri = [Uri]$WebOrigin
$cameraOrigin = $webUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')
if ($webUri.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($webUri.Host)) {
  throw 'The ExamGuard camera origin must be a valid HTTPS origin.'
}
$edgePolicyPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\VideoCaptureAllowedUrls'
if (-not (Test-Path -LiteralPath $edgePolicyPath)) {
  New-Item -Path $edgePolicyPath -Force | Out-Null
}
$cameraPolicy = Get-ItemProperty -LiteralPath $edgePolicyPath
$cameraOriginExists = $false
$usedCameraSlots = @()
foreach ($property in $cameraPolicy.PSObject.Properties) {
  if ($property.Name -match '^\d+$') {
    $usedCameraSlots += [int]$property.Name
    if ([string]::Equals([string]$property.Value, $cameraOrigin, [StringComparison]::OrdinalIgnoreCase)) {
      $cameraOriginExists = $true
    }
  }
}
if (-not $cameraOriginExists) {
  $cameraSlot = 1
  while ($usedCameraSlots -contains $cameraSlot) { $cameraSlot++ }
  New-ItemProperty -LiteralPath $edgePolicyPath -Name ([string]$cameraSlot) -PropertyType String -Value $cameraOrigin -Force | Out-Null
}
Write-Host "Microsoft Edge camera auto-allow is scoped to: $cameraOrigin" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) {
  $secureToken = Read-Host 'Paste the one-time device enrollment token (input is hidden)' -AsSecureString
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try { $EnrollmentToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
}
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) { throw 'A one-time enrollment token is required.' }
$statePath=Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath=Join-Path $env:ProgramFiles 'ExamGuard'
$account="$env:COMPUTERNAME\$KioskUserName"
$os=Get-CimInstance Win32_OperatingSystem
$edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
# The current installer manages an ExamGuard-bound Edge process only. Windows Home
# can use this limited browser kiosk profile; it must never be represented as
# Assigned Access or system-wide shortcut lockdown.
if ($KioskUserName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') {
  throw 'Kiosk account name must be 1-20 characters and use only letters, numbers, dot, underscore, or hyphen.'
}
$student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
if (-not $student) {
  Write-Host "The dedicated Windows account '$KioskUserName' is missing. The installer will create it as a standard local user."
  $studentPassword = Read-Host "Create a strong password for $KioskUserName (minimum 14 characters)" -AsSecureString
  $confirmPassword = Read-Host 'Confirm the Windows kiosk account password' -AsSecureString
  try {
    $passwordPointer = [IntPtr]::Zero
    $confirmPointer = [IntPtr]::Zero
    try {
      $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($studentPassword)
      $confirmPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmPassword)
      $passwordLength = [Runtime.InteropServices.Marshal]::ReadInt32($passwordPointer, -4) / 2
      $confirmLength = [Runtime.InteropServices.Marshal]::ReadInt32($confirmPointer, -4) / 2
      if ($passwordLength -lt 14) { throw 'The Windows kiosk account password must contain at least 14 characters.' }
      if ($passwordLength -ne $confirmLength) { throw 'The passwords do not match. Run the installer again and retry.' }
      for ($index = 0; $index -lt $passwordLength; $index++) {
        if ([Runtime.InteropServices.Marshal]::ReadInt16($passwordPointer, $index * 2) -ne
            [Runtime.InteropServices.Marshal]::ReadInt16($confirmPointer, $index * 2)) {
          throw 'The passwords do not match. Run the installer again and retry.'
        }
      }
    } finally {
      if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
      if ($confirmPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPointer) }
    }
    New-LocalUser -Name $KioskUserName -Password $studentPassword -Description 'Standard Windows account used only for ExamGuard student kiosk sessions.' -ErrorAction Stop | Out-Null
  } finally {
    if ($studentPassword) { $studentPassword.Dispose() }
    if ($confirmPassword) { $confirmPassword.Dispose() }
  }
  $student = Get-LocalUser -Name $KioskUserName -ErrorAction Stop
  Write-Host "Created standard Windows account '$env:COMPUTERNAME\\$KioskUserName'. Store its password securely; Windows sign-in will use this account."
}
if (-not $student.Enabled) { throw "The Windows kiosk account '$KioskUserName' exists but is disabled. Enable it through Windows account administration before continuing." }
$studentSid = $student.SID.Value
$adminMembers = @(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop)
if ($adminMembers | Where-Object { $_.SID.Value -eq $studentSid }) {
  throw "$KioskUserName is an administrator. Kiosk account must remain a standard user."
}
$edgeCandidates=@((Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\Edge\Application\msedge.exe'),(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
if(-not ($edgeCandidates|Where-Object {Test-Path -LiteralPath $_})){throw 'Microsoft Edge is not installed. Install Edge before continuing.'}
$agentSource=Join-Path $PSScriptRoot 'ExamGuard-Kiosk-Agent.ps1'
$embeddedAgentBase64='__EXAMGUARD_EMBEDDED_AGENT_BASE64__'
New-Item -ItemType Directory -Path $installPath -Force|Out-Null
if(Test-Path -LiteralPath $agentSource){
  Copy-Item -LiteralPath $agentSource -Destination (Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1') -Force
} elseif($embeddedAgentBase64 -ne '__EXAMGUARD_EMBEDDED_AGENT_BASE64__'){
  [IO.File]::WriteAllBytes((Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'),[Convert]::FromBase64String($embeddedAgentBase64))
} else {
  throw "Agent script not found beside installer and no embedded agent payload is present."
}
New-Item -ItemType Directory -Path $statePath -Force|Out-Null
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$adminsSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$stateAcl=Get-Acl $statePath
$stateAcl.SetAccessRuleProtection($true,$false)
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'Modify','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $statePath -AclObject $stateAcl
$installAcl=Get-Acl $installPath
$installAcl.SetAccessRuleProtection($true,$false)
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $installPath -AclObject $installAcl
@{ApiBaseUrl=$ApiBaseUrl.TrimEnd('/');WebOrigin=$WebOrigin.TrimEnd('/')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $statePath 'agent-config.json') -Encoding UTF8
Add-Type -AssemblyName System.Security
$entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($EnrollmentToken),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[Convert]::ToBase64String($protected)|Set-Content -LiteralPath (Join-Path $statePath 'enrollment-token.dpapi') -Encoding ASCII
$EnrollmentToken = $null
& netsh.exe http add urlacl url=http://127.0.0.1:17831/ user=$account | Out-Null
$agentPath=Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'
$arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$agentPath+'" -StatePath "'+$statePath+'"'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $account
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'ExamGuard Windows Kiosk Agent' -Action $action -Trigger $trigger -Principal $principal -Description 'Starts the ExamGuard school-owned Windows kiosk agent in the dedicated student desktop session.' -Force|Out-Null
$wsh=New-Object -ComObject WScript.Shell
$shortcut=$wsh.CreateShortcut((Join-Path $env:PUBLIC 'Desktop\ExamGuard.lnk'))
$shortcut.TargetPath=($edgeCandidates|Where-Object {Test-Path -LiteralPath $_}|Select-Object -First 1)
$shortcut.Arguments='--user-data-dir="'+(Join-Path $statePath 'EdgeProfile')+'" "'+$WebOrigin.TrimEnd('/')+'"'
$shortcut.WorkingDirectory=(Split-Path -Parent $shortcut.TargetPath)
$shortcut.Description='Open the ExamGuard student workspace. The Windows Agent switches this browser into kiosk mode only during an authorized exam.'
$shortcut.Save()
Write-Host ''
Write-Host 'ExamGuard agent bootstrap installed.' -ForegroundColor Green
Write-Host "Windows: $($os.Caption) / $edition"
Write-Host "Kiosk account: $account (standard user)"
Write-Host "Agent program: $installPath`nAgent data: $statePath"
Write-Host 'The agent will enroll and start when the dedicated kiosk account next signs in. Use the ExamGuard desktop shortcut to open the student workspace.'
Write-Host 'This bootstrap does not configure Windows Assigned Access or Keyboard Filter; it manages an Edge kiosk process only.'
) {
  'WindowsHome_ExamGuardEdgeProcessKiosk'
} elseif ($osEdition -match '^Professional(N)?
# The EXE wrapper intentionally leaves these values out of process arguments.
# Prompt interactively so enrollment tokens are not exposed in command history.
if ([string]::IsNullOrWhiteSpace($ApiBaseUrl)) {
  $ApiBaseUrl = Read-Host 'Enter the HTTPS ExamGuard API/base URL'
}
if ($ApiBaseUrl -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS API/base URL is required.' }
if ([string]::IsNullOrWhiteSpace($WebOrigin)) {
  $WebOrigin = Read-Host 'Enter the HTTPS ExamGuard web application URL'
}
if ($WebOrigin -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS web application URL is required.' }
# Edge grants camera access without prompting only to this exact HTTPS origin.
# URL paths are intentionally removed because browser permissions are origin-scoped.
$webUri = [Uri]$WebOrigin
$cameraOrigin = $webUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')
if ($webUri.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($webUri.Host)) {
  throw 'The ExamGuard camera origin must be a valid HTTPS origin.'
}
$edgePolicyPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\VideoCaptureAllowedUrls'
if (-not (Test-Path -LiteralPath $edgePolicyPath)) {
  New-Item -Path $edgePolicyPath -Force | Out-Null
}
$cameraPolicy = Get-ItemProperty -LiteralPath $edgePolicyPath
$cameraOriginExists = $false
$usedCameraSlots = @()
foreach ($property in $cameraPolicy.PSObject.Properties) {
  if ($property.Name -match '^\d+$') {
    $usedCameraSlots += [int]$property.Name
    if ([string]::Equals([string]$property.Value, $cameraOrigin, [StringComparison]::OrdinalIgnoreCase)) {
      $cameraOriginExists = $true
    }
  }
}
if (-not $cameraOriginExists) {
  $cameraSlot = 1
  while ($usedCameraSlots -contains $cameraSlot) { $cameraSlot++ }
  New-ItemProperty -LiteralPath $edgePolicyPath -Name ([string]$cameraSlot) -PropertyType String -Value $cameraOrigin -Force | Out-Null
}
Write-Host "Microsoft Edge camera auto-allow is scoped to: $cameraOrigin" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) {
  $secureToken = Read-Host 'Paste the one-time device enrollment token (input is hidden)' -AsSecureString
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try { $EnrollmentToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
}
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) { throw 'A one-time enrollment token is required.' }
$statePath=Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath=Join-Path $env:ProgramFiles 'ExamGuard'
$account="$env:COMPUTERNAME\$KioskUserName"
$os=Get-CimInstance Win32_OperatingSystem
$edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
# The current installer manages an ExamGuard-bound Edge process only. Windows Home
# can use this limited browser kiosk profile; it must never be represented as
# Assigned Access or system-wide shortcut lockdown.
if ($KioskUserName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') {
  throw 'Kiosk account name must be 1-20 characters and use only letters, numbers, dot, underscore, or hyphen.'
}
$student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
if (-not $student) {
  Write-Host "The dedicated Windows account '$KioskUserName' is missing. The installer will create it as a standard local user."
  $studentPassword = Read-Host "Create a strong password for $KioskUserName (minimum 14 characters)" -AsSecureString
  $confirmPassword = Read-Host 'Confirm the Windows kiosk account password' -AsSecureString
  try {
    $passwordPointer = [IntPtr]::Zero
    $confirmPointer = [IntPtr]::Zero
    try {
      $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($studentPassword)
      $confirmPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmPassword)
      $passwordLength = [Runtime.InteropServices.Marshal]::ReadInt32($passwordPointer, -4) / 2
      $confirmLength = [Runtime.InteropServices.Marshal]::ReadInt32($confirmPointer, -4) / 2
      if ($passwordLength -lt 14) { throw 'The Windows kiosk account password must contain at least 14 characters.' }
      if ($passwordLength -ne $confirmLength) { throw 'The passwords do not match. Run the installer again and retry.' }
      for ($index = 0; $index -lt $passwordLength; $index++) {
        if ([Runtime.InteropServices.Marshal]::ReadInt16($passwordPointer, $index * 2) -ne
            [Runtime.InteropServices.Marshal]::ReadInt16($confirmPointer, $index * 2)) {
          throw 'The passwords do not match. Run the installer again and retry.'
        }
      }
    } finally {
      if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
      if ($confirmPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPointer) }
    }
    New-LocalUser -Name $KioskUserName -Password $studentPassword -Description 'Standard Windows account used only for ExamGuard student kiosk sessions.' -ErrorAction Stop | Out-Null
  } finally {
    if ($studentPassword) { $studentPassword.Dispose() }
    if ($confirmPassword) { $confirmPassword.Dispose() }
  }
  $student = Get-LocalUser -Name $KioskUserName -ErrorAction Stop
  Write-Host "Created standard Windows account '$env:COMPUTERNAME\\$KioskUserName'. Store its password securely; Windows sign-in will use this account."
}
if (-not $student.Enabled) { throw "The Windows kiosk account '$KioskUserName' exists but is disabled. Enable it through Windows account administration before continuing." }
$studentSid = $student.SID.Value
$adminMembers = @(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop)
if ($adminMembers | Where-Object { $_.SID.Value -eq $studentSid }) {
  throw "$KioskUserName is an administrator. Kiosk account must remain a standard user."
}
$edgeCandidates=@((Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\Edge\Application\msedge.exe'),(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
if(-not ($edgeCandidates|Where-Object {Test-Path -LiteralPath $_})){throw 'Microsoft Edge is not installed. Install Edge before continuing.'}
$agentSource=Join-Path $PSScriptRoot 'ExamGuard-Kiosk-Agent.ps1'
$embeddedAgentBase64='__EXAMGUARD_EMBEDDED_AGENT_BASE64__'
New-Item -ItemType Directory -Path $installPath -Force|Out-Null
if(Test-Path -LiteralPath $agentSource){
  Copy-Item -LiteralPath $agentSource -Destination (Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1') -Force
} elseif($embeddedAgentBase64 -ne '__EXAMGUARD_EMBEDDED_AGENT_BASE64__'){
  [IO.File]::WriteAllBytes((Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'),[Convert]::FromBase64String($embeddedAgentBase64))
} else {
  throw "Agent script not found beside installer and no embedded agent payload is present."
}
New-Item -ItemType Directory -Path $statePath -Force|Out-Null
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$adminsSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$stateAcl=Get-Acl $statePath
$stateAcl.SetAccessRuleProtection($true,$false)
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'Modify','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $statePath -AclObject $stateAcl
$installAcl=Get-Acl $installPath
$installAcl.SetAccessRuleProtection($true,$false)
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $installPath -AclObject $installAcl
@{ApiBaseUrl=$ApiBaseUrl.TrimEnd('/');WebOrigin=$WebOrigin.TrimEnd('/')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $statePath 'agent-config.json') -Encoding UTF8
Add-Type -AssemblyName System.Security
$entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($EnrollmentToken),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[Convert]::ToBase64String($protected)|Set-Content -LiteralPath (Join-Path $statePath 'enrollment-token.dpapi') -Encoding ASCII
$EnrollmentToken = $null
& netsh.exe http add urlacl url=http://127.0.0.1:17831/ user=$account | Out-Null
$agentPath=Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'
$arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$agentPath+'" -StatePath "'+$statePath+'"'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $account
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'ExamGuard Windows Kiosk Agent' -Action $action -Trigger $trigger -Principal $principal -Description 'Starts the ExamGuard school-owned Windows kiosk agent in the dedicated student desktop session.' -Force|Out-Null
$wsh=New-Object -ComObject WScript.Shell
$shortcut=$wsh.CreateShortcut((Join-Path $env:PUBLIC 'Desktop\ExamGuard.lnk'))
$shortcut.TargetPath=($edgeCandidates|Where-Object {Test-Path -LiteralPath $_}|Select-Object -First 1)
$shortcut.Arguments='--user-data-dir="'+(Join-Path $statePath 'EdgeProfile')+'" "'+$WebOrigin.TrimEnd('/')+'"'
$shortcut.WorkingDirectory=(Split-Path -Parent $shortcut.TargetPath)
$shortcut.Description='Open the ExamGuard student workspace. The Windows Agent switches this browser into kiosk mode only during an authorized exam.'
$shortcut.Save()
Write-Host ''
Write-Host 'ExamGuard agent bootstrap installed.' -ForegroundColor Green
Write-Host "Windows: $($os.Caption) / $edition"
Write-Host "Kiosk account: $account (standard user)"
Write-Host "Agent program: $installPath`nAgent data: $statePath"
Write-Host 'The agent will enroll and start when the dedicated kiosk account next signs in. Use the ExamGuard desktop shortcut to open the student workspace.'
Write-Host 'This bootstrap does not configure Windows Assigned Access or Keyboard Filter; it manages an Edge kiosk process only.'
) {
  'WindowsPro_ExamGuardEdgeProcessKiosk'
} elseif ($keyboardFilterEdition) {
  'EducationEnterprise_ExamGuardEdgeProcessKiosk_KeyboardFilterNotConfigured'
} else {
  'OtherSupportedEdition_ExamGuardEdgeProcessKiosk'
}
Write-Host "Detected: $($osInfo.Caption), EditionID=$osEdition, build=$osBuild, architecture=$osArchitecture" -ForegroundColor Cyan
Write-Host "Selected profile: $deploymentProfile" -ForegroundColor Cyan
Write-Host 'Safety boundary: this installer configures the managed Edge process only; system-wide Windows shortcut filtering is NOT enabled.' -ForegroundColor Yellow

# The EXE wrapper intentionally leaves these values out of process arguments.
# Prompt interactively so enrollment tokens are not exposed in command history.
if ([string]::IsNullOrWhiteSpace($ApiBaseUrl)) {
  $ApiBaseUrl = Read-Host 'Enter the HTTPS ExamGuard API/base URL'
}
if ($ApiBaseUrl -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS API/base URL is required.' }
if ([string]::IsNullOrWhiteSpace($WebOrigin)) {
  $WebOrigin = Read-Host 'Enter the HTTPS ExamGuard web application URL'
}
if ($WebOrigin -notmatch '^https://[^\s]+$') { throw 'A valid HTTPS web application URL is required.' }
# Edge grants camera access without prompting only to this exact HTTPS origin.
# URL paths are intentionally removed because browser permissions are origin-scoped.
$webUri = [Uri]$WebOrigin
$cameraOrigin = $webUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')
if ($webUri.Scheme -ne 'https' -or [string]::IsNullOrWhiteSpace($webUri.Host)) {
  throw 'The ExamGuard camera origin must be a valid HTTPS origin.'
}
$edgePolicyPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\VideoCaptureAllowedUrls'
if (-not (Test-Path -LiteralPath $edgePolicyPath)) {
  New-Item -Path $edgePolicyPath -Force | Out-Null
}
$cameraPolicy = Get-ItemProperty -LiteralPath $edgePolicyPath
$cameraOriginExists = $false
$usedCameraSlots = @()
foreach ($property in $cameraPolicy.PSObject.Properties) {
  if ($property.Name -match '^\d+$') {
    $usedCameraSlots += [int]$property.Name
    if ([string]::Equals([string]$property.Value, $cameraOrigin, [StringComparison]::OrdinalIgnoreCase)) {
      $cameraOriginExists = $true
    }
  }
}
if (-not $cameraOriginExists) {
  $cameraSlot = 1
  while ($usedCameraSlots -contains $cameraSlot) { $cameraSlot++ }
  New-ItemProperty -LiteralPath $edgePolicyPath -Name ([string]$cameraSlot) -PropertyType String -Value $cameraOrigin -Force | Out-Null
}
Write-Host "Microsoft Edge camera auto-allow is scoped to: $cameraOrigin" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) {
  $secureToken = Read-Host 'Paste the one-time device enrollment token (input is hidden)' -AsSecureString
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try { $EnrollmentToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
}
if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) { throw 'A one-time enrollment token is required.' }
$statePath=Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath=Join-Path $env:ProgramFiles 'ExamGuard'
$account="$env:COMPUTERNAME\$KioskUserName"
$os=Get-CimInstance Win32_OperatingSystem
$edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
# The current installer manages an ExamGuard-bound Edge process only. Windows Home
# can use this limited browser kiosk profile; it must never be represented as
# Assigned Access or system-wide shortcut lockdown.
if ($KioskUserName -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$') {
  throw 'Kiosk account name must be 1-20 characters and use only letters, numbers, dot, underscore, or hyphen.'
}
$student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
if (-not $student) {
  Write-Host "The dedicated Windows account '$KioskUserName' is missing. The installer will create it as a standard local user."
  $studentPassword = Read-Host "Create a strong password for $KioskUserName (minimum 14 characters)" -AsSecureString
  $confirmPassword = Read-Host 'Confirm the Windows kiosk account password' -AsSecureString
  try {
    $passwordPointer = [IntPtr]::Zero
    $confirmPointer = [IntPtr]::Zero
    try {
      $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($studentPassword)
      $confirmPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmPassword)
      $passwordLength = [Runtime.InteropServices.Marshal]::ReadInt32($passwordPointer, -4) / 2
      $confirmLength = [Runtime.InteropServices.Marshal]::ReadInt32($confirmPointer, -4) / 2
      if ($passwordLength -lt 14) { throw 'The Windows kiosk account password must contain at least 14 characters.' }
      if ($passwordLength -ne $confirmLength) { throw 'The passwords do not match. Run the installer again and retry.' }
      for ($index = 0; $index -lt $passwordLength; $index++) {
        if ([Runtime.InteropServices.Marshal]::ReadInt16($passwordPointer, $index * 2) -ne
            [Runtime.InteropServices.Marshal]::ReadInt16($confirmPointer, $index * 2)) {
          throw 'The passwords do not match. Run the installer again and retry.'
        }
      }
    } finally {
      if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
      if ($confirmPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPointer) }
    }
    New-LocalUser -Name $KioskUserName -Password $studentPassword -Description 'Standard Windows account used only for ExamGuard student kiosk sessions.' -ErrorAction Stop | Out-Null
  } finally {
    if ($studentPassword) { $studentPassword.Dispose() }
    if ($confirmPassword) { $confirmPassword.Dispose() }
  }
  $student = Get-LocalUser -Name $KioskUserName -ErrorAction Stop
  Write-Host "Created standard Windows account '$env:COMPUTERNAME\\$KioskUserName'. Store its password securely; Windows sign-in will use this account."
}
if (-not $student.Enabled) { throw "The Windows kiosk account '$KioskUserName' exists but is disabled. Enable it through Windows account administration before continuing." }
$studentSid = $student.SID.Value
$adminMembers = @(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop)
if ($adminMembers | Where-Object { $_.SID.Value -eq $studentSid }) {
  throw "$KioskUserName is an administrator. Kiosk account must remain a standard user."
}
$edgeCandidates=@((Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft\Edge\Application\msedge.exe'),(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
if(-not ($edgeCandidates|Where-Object {Test-Path -LiteralPath $_})){throw 'Microsoft Edge is not installed. Install Edge before continuing.'}
$agentSource=Join-Path $PSScriptRoot 'ExamGuard-Kiosk-Agent.ps1'
$embeddedAgentBase64='__EXAMGUARD_EMBEDDED_AGENT_BASE64__'
New-Item -ItemType Directory -Path $installPath -Force|Out-Null
if(Test-Path -LiteralPath $agentSource){
  Copy-Item -LiteralPath $agentSource -Destination (Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1') -Force
} elseif($embeddedAgentBase64 -ne '__EXAMGUARD_EMBEDDED_AGENT_BASE64__'){
  [IO.File]::WriteAllBytes((Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'),[Convert]::FromBase64String($embeddedAgentBase64))
} else {
  throw "Agent script not found beside installer and no embedded agent payload is present."
}
New-Item -ItemType Directory -Path $statePath -Force|Out-Null
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$adminsSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$stateAcl=Get-Acl $statePath
$stateAcl.SetAccessRuleProtection($true,$false)
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$stateAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'Modify','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $statePath -AclObject $stateAcl
$installAcl=Get-Acl $installPath
$installAcl.SetAccessRuleProtection($true,$false)
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($systemSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($adminsSid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
$installAcl.SetAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($account,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow')))
Set-Acl -LiteralPath $installPath -AclObject $installAcl
@{ApiBaseUrl=$ApiBaseUrl.TrimEnd('/');WebOrigin=$WebOrigin.TrimEnd('/')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $statePath 'agent-config.json') -Encoding UTF8
Add-Type -AssemblyName System.Security
$entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($EnrollmentToken),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[Convert]::ToBase64String($protected)|Set-Content -LiteralPath (Join-Path $statePath 'enrollment-token.dpapi') -Encoding ASCII
$EnrollmentToken = $null
& netsh.exe http add urlacl url=http://127.0.0.1:17831/ user=$account | Out-Null
$agentPath=Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'
$arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$agentPath+'" -StatePath "'+$statePath+'"'
$action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $account
$principal=New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'ExamGuard Windows Kiosk Agent' -Action $action -Trigger $trigger -Principal $principal -Description 'Starts the ExamGuard school-owned Windows kiosk agent in the dedicated student desktop session.' -Force|Out-Null
$wsh=New-Object -ComObject WScript.Shell
$shortcut=$wsh.CreateShortcut((Join-Path $env:PUBLIC 'Desktop\ExamGuard.lnk'))
$shortcut.TargetPath=($edgeCandidates|Where-Object {Test-Path -LiteralPath $_}|Select-Object -First 1)
$shortcut.Arguments='--user-data-dir="'+(Join-Path $statePath 'EdgeProfile')+'" "'+$WebOrigin.TrimEnd('/')+'"'
$shortcut.WorkingDirectory=(Split-Path -Parent $shortcut.TargetPath)
$shortcut.Description='Open the ExamGuard student workspace. The Windows Agent switches this browser into kiosk mode only during an authorized exam.'
$shortcut.Save()
Write-Host ''
Write-Host 'ExamGuard agent bootstrap installed.' -ForegroundColor Green
Write-Host "Windows: $($os.Caption) / $edition"
Write-Host "Kiosk account: $account (standard user)"
Write-Host "Agent program: $installPath`nAgent data: $statePath"
Write-Host 'The agent will enroll and start when the dedicated kiosk account next signs in. Use the ExamGuard desktop shortcut to open the student workspace.'
Write-Host 'This bootstrap does not configure Windows Assigned Access or Keyboard Filter; it manages an Edge kiosk process only.'
