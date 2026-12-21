[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^https://')][string]$ApiBaseUrl,
  [Parameter(Mandatory=$true)][ValidatePattern('^https://')][string]$WebOrigin,
  [Parameter(Mandatory=$true)][string]$EnrollmentToken,
  [string]$KioskUserName = 'ExamGuardStudent'
)
$ErrorActionPreference='Stop'
$statePath=Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath=Join-Path $env:ProgramFiles 'ExamGuard'
$account="$env:COMPUTERNAME\$KioskUserName"
$os=Get-CimInstance Win32_OperatingSystem
$edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
if($edition -match '^(Core|CoreN|CoreSingleLanguage)$'){throw 'Windows Home has limited managed kiosk support. Use Windows Pro, Education, or Enterprise for this school deployment.'}
if(-not (Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue)){throw "Local account $KioskUserName does not exist. Create and verify the dedicated standard kiosk account first."}
$member=Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop | Where-Object {$_.Name -match "\\$([regex]::Escape($KioskUserName))$"}
if($member){throw "$KioskUserName is an administrator. Kiosk account must remain a standard user."}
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
Copy-Item -LiteralPath $agentSource -Destination (Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1') -Force
@{ApiBaseUrl=$ApiBaseUrl.TrimEnd('/');WebOrigin=$WebOrigin.TrimEnd('/')}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $statePath 'agent-config.json') -Encoding UTF8
Add-Type -AssemblyName System.Security
$entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
$protected=[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($EnrollmentToken),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
[Convert]::ToBase64String($protected)|Set-Content -LiteralPath (Join-Path $statePath 'enrollment-token.dpapi') -Encoding ASCII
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
