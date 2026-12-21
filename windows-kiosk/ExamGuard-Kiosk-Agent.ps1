[CmdletBinding()]
param([string]$StatePath = "$env:ProgramData\ExamGuard\Agent",[switch]$ReleaseOnly,[string]$ReleaseSessionId)
$ErrorActionPreference = 'Stop'
$AgentVersion = '0.2.0'
$ConfigPath = Join-Path $StatePath 'agent-config.json'
$DevicePath = Join-Path $StatePath 'device.json'
$TokenPath = Join-Path $StatePath 'device-token.dpapi'
$EnrollmentPath = Join-Path $StatePath 'enrollment-token.dpapi'
$LogPath = Join-Path $StatePath 'agent.log'
$ProfilePath = Join-Path $StatePath 'EdgeProfile'
$ActiveSessionPath = Join-Path $StatePath 'active-session.json'
$PendingReleasePath = Join-Path $StatePath 'pending-release.json'
$LocalPort = 17831
$TaskScriptPath = $MyInvocation.MyCommand.Path
$script:ActiveSessionId = $null
$script:ActiveStopwatch = $null
$script:ActiveRemainingMs = 0
$script:LastHeartbeat = [DateTimeOffset]::MinValue
$script:DeviceToken = $null
$script:DeviceId = $null
$script:Config = $null
$script:Listener = $null
$script:EdgePath = $null

function Write-AgentLog([string]$Message) { Add-Content -LiteralPath $LogPath -Value "$(Get-Date -Format o) $Message" -Encoding UTF8 }
function Protect-Machine([string]$Value) {
  Add-Type -AssemblyName System.Security
  $bytes=[Text.Encoding]::UTF8.GetBytes($Value); $entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
  [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes,$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine))
}
function Unprotect-Machine([string]$Value) {
  Add-Type -AssemblyName System.Security
  $entropy=[Text.Encoding]::UTF8.GetBytes('ExamGuard-Windows-Agent-v1')
  $bytes=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($Value.Trim()),$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
  [Text.Encoding]::UTF8.GetString($bytes)
}
function Get-Fingerprint {
  $system=Get-CimInstance Win32_ComputerSystemProduct; $computer=Get-CimInstance Win32_ComputerSystem
  $sha=[Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes("$($system.UUID)|$($computer.Manufacturer)|$($computer.Model)")))).Replace('-','').ToLowerInvariant() }
  finally { $sha.Dispose() }
}
function Get-EdgePath {
  foreach($path in @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe","$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")){ if(Test-Path -LiteralPath $path){ return $path } }
  throw 'Microsoft Edge was not found. Install the current stable Microsoft Edge.'
}
function Invoke-AgentApi([string]$Path,[string]$Token,$Body) {
  $headers=@{}; if($Token){$headers.Authorization="Bearer $Token"}
  Invoke-RestMethod -Method Post -Uri "$($script:Config.ApiBaseUrl)/api/kiosk$Path" -Headers $headers -ContentType 'application/json' -Body ($Body|ConvertTo-Json -Depth 8) -TimeoutSec 10
}
function Get-ManagedEdgeProcesses {
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue | Where-Object {$_.CommandLine -and $_.CommandLine.Contains($script:ProfilePath)}
}
function Get-ManagedKioskEdgeProcesses { Get-ManagedEdgeProcesses | Where-Object { $_.CommandLine.Contains('--kiosk') } }
function Stop-ManagedEdge {
  foreach($p in @(Get-ManagedEdgeProcesses)){try{Stop-Process -Id ([int]$p.ProcessId) -Force -ErrorAction Stop}catch{}}
  for($i=0;$i -lt 10 -and @(Get-ManagedEdgeProcesses).Count -gt 0;$i++){Start-Sleep -Milliseconds 500}
}
function Clear-EdgeProfile {
  Stop-ManagedEdge
  if(Test-Path -LiteralPath $ProfilePath){Remove-Item -LiteralPath $ProfilePath -Recurse -Force -ErrorAction SilentlyContinue}
}
function Start-ManagedEdge([string]$Url,[bool]$Kiosk) {
  $args=@(('"--user-data-dir='+$ProfilePath+'"'),'--no-first-run','--disable-features=msEdgeSidebarV2')
  if($Kiosk){$args+=@('--kiosk',('"'+$Url+'"'),'--edge-kiosk-type=fullscreen')}else{$args+=('"'+$Url+'"')}
  Start-Process -FilePath $script:EdgePath -ArgumentList ($args -join ' ') | Out-Null
  Start-Sleep -Seconds 2
  $p=Get-ManagedEdgeProcesses|Select-Object -First 1
  if(-not $p){throw 'Could not verify the ExamGuard-managed Microsoft Edge process.'}
  return [int]$p.ProcessId
}
function Test-SignedLease([string]$Lease,[string]$DeviceToken) {
  $parts=$Lease.Split('.'); if($parts.Count -ne 2){throw 'Lease format is invalid.'}
  $sha=[Security.Cryptography.SHA256]::Create()
  try {
    $key=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($DeviceToken)))).Replace('-','').ToLowerInvariant()
    $hmac=[Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($key))
    try {$expected=[Convert]::ToBase64String($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($parts[0]))).TrimEnd('=').Replace('+','-').Replace('/','_')}finally{$hmac.Dispose()}
  } finally {$sha.Dispose()}
  if($expected -cne $parts[1]){throw 'Lease signature verification failed.'}
  $payload=$parts[0].Replace('-','+').Replace('_','/'); while($payload.Length%4){$payload+='='}
  $claims=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload))|ConvertFrom-Json
  if([int]$claims.v -ne 1 -or [string]$claims.deviceId -ne $script:DeviceId){throw 'Lease is not valid for this device.'}
  if([int64]$claims.deadline -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()){throw 'Lease has expired.'}
  return $claims
}
function Schedule-LocalRelease([string]$SessionId,[int64]$RemainingMs) {
  try {
    $taskName="ExamGuard-Kiosk-Release-$SessionId"
    $releaseAt=(Get-Date).AddMilliseconds([Math]::Max(1000,$RemainingMs))
    $action=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$TaskScriptPath`" -StatePath `"$StatePath`" -ReleaseOnly -ReleaseSessionId $SessionId"
    $trigger=New-ScheduledTaskTrigger -Once -At $releaseAt
    $principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
    Write-AgentLog "Independent scheduled release watchdog registered for $SessionId at $releaseAt."
  } catch { Write-AgentLog "Could not register scheduled release watchdog: $($_.Exception.Message)" }
}
function Remove-LocalReleaseTask([string]$SessionId) {
  $taskName="ExamGuard-Kiosk-Release-$SessionId"
  try { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue } catch {}
}
function Send-ReleaseAck([string]$SessionId,[string]$Reason) {
  try {
    $result=Invoke-AgentApi '/agent/released' $script:DeviceToken @{sessionId=$SessionId;reason=$Reason}
    return [bool]$result.released
  } catch { Write-AgentLog "Release acknowledgement deferred: $($_.Exception.Message)"; return $false }
}
function Save-PendingRelease([string]$SessionId,[string]$Reason) {
  @{sessionId=$SessionId;reason=$Reason}|ConvertTo-Json|Set-Content -LiteralPath $PendingReleasePath -Encoding UTF8
}
function Retry-PendingRelease {
  if(-not(Test-Path -LiteralPath $PendingReleasePath)){return}
  try {
    $pending=Get-Content -LiteralPath $PendingReleasePath -Raw|ConvertFrom-Json
    if(Send-ReleaseAck ([string]$pending.sessionId) ([string]$pending.reason)){
      Remove-Item -LiteralPath $PendingReleasePath -Force
      Write-AgentLog "Deferred release acknowledgement delivered for $($pending.sessionId)."
    }
  } catch { Write-AgentLog "Pending release retry failed: $($_.Exception.Message)" }
}
function Release-ActiveSession([string]$Reason) {
  if(-not $script:ActiveSessionId){return}
  $id=$script:ActiveSessionId; Write-AgentLog "Releasing kiosk session $id ($Reason)."
  Stop-ManagedEdge; Clear-EdgeProfile; if(-not (Send-ReleaseAck $id $Reason)){Save-PendingRelease $id $Reason}; Remove-LocalReleaseTask $id
  $script:ActiveSessionId=$null; $script:ActiveStopwatch=$null; $script:ActiveRemainingMs=0
  if(Test-Path -LiteralPath $ActiveSessionPath){Remove-Item -LiteralPath $ActiveSessionPath -Force}
}
function Start-KioskSession($Reply) {
  $s=$Reply.session; if(-not $s -or -not $s.lease){throw 'Missing signed kiosk lease.'}
  $claims=Test-SignedLease $s.lease $script:DeviceToken
  if([string]$claims.sessionId -ne [string]$s.id){throw 'Lease session does not match the command.'}
  if($script:ActiveSessionId -eq [string]$s.id){if(@(Get-ManagedKioskEdgeProcesses).Count -gt 0){return};$script:ActiveStopwatch=$null;$script:ActiveRemainingMs=0}
  elseif($script:ActiveSessionId){Release-ActiveSession 'replaced_by_new_session'}
  Stop-ManagedEdge
  $serverNow=[DateTimeOffset]::Parse([string]$Reply.serverTime).ToUnixTimeMilliseconds()
  $remaining=[Math]::Max(0,[int64]$claims.deadline-$serverNow); if($remaining -le 0){throw 'No remaining lease time.'}
  $url="$($script:Config.WebOrigin.TrimEnd('/'))/student/exams/$($claims.examId)/take?egKioskSession=$($claims.sessionId)"
  $edgePid=Start-ManagedEdge $url $true
  $script:ActiveSessionId=[string]$s.id; $script:ActiveRemainingMs=$remaining; $script:ActiveStopwatch=[Diagnostics.Stopwatch]::StartNew()
  @{sessionId=$script:ActiveSessionId;processId=$edgePid;deadline=[int64]$claims.deadline}|ConvertTo-Json|Set-Content -LiteralPath $ActiveSessionPath -Encoding UTF8
  Schedule-LocalRelease $script:ActiveSessionId $remaining
  Invoke-AgentApi '/agent/started' $script:DeviceToken @{sessionId=$script:ActiveSessionId;processId=$edgePid}|Out-Null
  Write-AgentLog "Kiosk session started. SessionId=$($script:ActiveSessionId), EdgePID=$edgePid, leaseMs=$remaining"
}
function Initialize-Enrollment {
  if(Test-Path -LiteralPath $TokenPath){
    $script:DeviceToken=Unprotect-Machine (Get-Content -LiteralPath $TokenPath -Raw)
    $device=Get-Content -LiteralPath $DevicePath -Raw|ConvertFrom-Json; $script:DeviceId=[string]$device.deviceId; return
  }
  if(-not(Test-Path -LiteralPath $EnrollmentPath)){throw 'No device credential or enrollment token. Ask Platform Admin for a one-time enrollment token.'}
  $enrollmentToken=Unprotect-Machine (Get-Content -LiteralPath $EnrollmentPath -Raw)
  $os=Get-CimInstance Win32_OperatingSystem; $edition=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
  $result=Invoke-AgentApi '/agent/enroll' $null @{token=$enrollmentToken;fingerprint=(Get-Fingerprint);deviceName=$env:COMPUTERNAME;windowsEdition="$edition ($($os.Caption))";windowsBuild="$($os.Version).$($os.BuildNumber)";agentVersion=$AgentVersion}
  $script:DeviceToken=[string]$result.deviceToken; $script:DeviceId=[string]$result.deviceId
  Protect-Machine $script:DeviceToken|Set-Content -LiteralPath $TokenPath -Encoding ASCII
  @{deviceId=$script:DeviceId;enrolledAt=(Get-Date).ToUniversalTime().ToString('o');agentVersion=$AgentVersion}|ConvertTo-Json|Set-Content -LiteralPath $DevicePath -Encoding UTF8
  Remove-Item -LiteralPath $EnrollmentPath -Force; Write-AgentLog "Device enrolled. DeviceId=$($script:DeviceId)"
}
function Handle-LocalRequest($Context) {
  $req=$Context.Request; $res=$Context.Response; $origin=[string]$req.Headers['Origin']
  if($origin -eq $script:Config.WebOrigin){$res.Headers.Add('Access-Control-Allow-Origin',$origin);$res.Headers.Add('Vary','Origin');$res.Headers.Add('Access-Control-Allow-Methods','GET, OPTIONS');$res.Headers.Add('Access-Control-Allow-Headers','Content-Type');if($req.Headers['Access-Control-Request-Private-Network'] -eq 'true'){$res.Headers.Add('Access-Control-Allow-Private-Network','true')}}
  if($req.HttpMethod -eq 'OPTIONS'){$res.StatusCode=204;$res.Close();return}
  if($req.HttpMethod -ne 'GET' -or $req.Url.AbsolutePath -ne '/status'){$res.StatusCode=404;$res.Close();return}
  if($origin -ne $script:Config.WebOrigin){$res.StatusCode=403;$res.Close();return}
  $challenge=[string]$req.QueryString['challenge']
  $signature=$null
  if($challenge -match '^[a-f0-9]{64}
  $bytes=[Text.Encoding]::UTF8.GetBytes($body);$res.ContentType='application/json';$res.ContentLength64=$bytes.Length;$res.OutputStream.Write($bytes,0,$bytes.Length);$res.Close()
}
New-Item -ItemType Directory -Path $StatePath -Force|Out-Null
try {
  $script:Config=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
  $script:EdgePath=Get-EdgePath; Initialize-Enrollment
  if($ReleaseOnly){
    if(Test-Path -LiteralPath $ActiveSessionPath){
      $saved=Get-Content -LiteralPath $ActiveSessionPath -Raw|ConvertFrom-Json
      if([string]$saved.sessionId -eq $ReleaseSessionId){
        Stop-ManagedEdge; Clear-EdgeProfile; if(-not (Send-ReleaseAck $ReleaseSessionId 'scheduled_local_lease_watchdog')){Save-PendingRelease $ReleaseSessionId 'scheduled_local_lease_watchdog'}
        Remove-Item -LiteralPath $ActiveSessionPath -Force
        Write-AgentLog "Scheduled watchdog released kiosk session $ReleaseSessionId."
      }
    }
    Remove-LocalReleaseTask $ReleaseSessionId
    exit 0
  }
  if(Test-Path -LiteralPath $ActiveSessionPath){Clear-EdgeProfile;Remove-Item -LiteralPath $ActiveSessionPath -Force;Write-AgentLog 'Interrupted session closed locally during recovery.'}
  New-Item -ItemType Directory -Path $ProfilePath -Force|Out-Null
  $script:Listener=[Net.HttpListener]::new();$script:Listener.Prefixes.Add("http://127.0.0.1:$LocalPort/");$script:Listener.Start()
  $asyncContext=$script:Listener.BeginGetContext($null,$null)
  Write-AgentLog "Agent ready. DeviceId=$($script:DeviceId); local status port=$LocalPort"
  while($true){
    if($script:ActiveSessionId -and $script:ActiveStopwatch -and $script:ActiveStopwatch.ElapsedMilliseconds -ge $script:ActiveRemainingMs){Release-ActiveSession 'local_monotonic_lease_expired'}
    if($asyncContext.IsCompleted){try{$ctx=$script:Listener.EndGetContext($asyncContext);Handle-LocalRequest $ctx}catch{Write-AgentLog "Local status error: $($_.Exception.Message)"};$asyncContext=$script:Listener.BeginGetContext($null,$null)}
    if(([DateTimeOffset]::UtcNow-$script:LastHeartbeat).TotalSeconds -ge 15){
      try{Retry-PendingRelease;$state=if($script:ActiveSessionId){'active'}else{'idle'};$reply=Invoke-AgentApi '/agent/heartbeat' $script:DeviceToken @{agentState=$state;sessionId=$script:ActiveSessionId};$script:LastHeartbeat=[DateTimeOffset]::UtcNow
        if($reply.command -eq 'start'){Start-KioskSession $reply}elseif($reply.command -eq 'release' -and $reply.session){if($script:ActiveSessionId){Release-ActiveSession ([string]$reply.session.reason)}elseif(-not (Send-ReleaseAck ([string]$reply.session.id) ([string]$reply.session.reason))){Save-PendingRelease ([string]$reply.session.id) ([string]$reply.session.reason)}}
      }catch{Write-AgentLog "Heartbeat/command error: $($_.Exception.Message)";$script:LastHeartbeat=[DateTimeOffset]::UtcNow}
    }
    Start-Sleep -Milliseconds 250
  }
}catch{Write-AgentLog "Agent stopped: $($_.Exception.Message)";throw}
finally{if($script:Listener -and $script:Listener.IsListening){$script:Listener.Stop();$script:Listener.Close()}}
){
    $sha=[Security.Cryptography.SHA256]::Create()
    try{$key=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($script:DeviceToken)))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
    $hmac=[Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($key))
    try{$signature=[Convert]::ToBase64String($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($challenge))).TrimEnd('=').Replace('+','-').Replace('/','_')}finally{$hmac.Dispose()}
  }
  $body=@{deviceId=$script:DeviceId;agentVersion=$AgentVersion;activeSessionId=$script:ActiveSessionId;challengeSignature=$signature;state=$(if($script:ActiveSessionId){'kiosk_active'}else{'idle'})}|ConvertTo-Json -Compress
  $bytes=[Text.Encoding]::UTF8.GetBytes($body);$res.ContentType='application/json';$res.ContentLength64=$bytes.Length;$res.OutputStream.Write($bytes,0,$bytes.Length);$res.Close()
}
New-Item -ItemType Directory -Path $StatePath -Force|Out-Null
try {
  $script:Config=Get-Content -LiteralPath $ConfigPath -Raw|ConvertFrom-Json
  $script:EdgePath=Get-EdgePath; Initialize-Enrollment
  if($ReleaseOnly){
    if(Test-Path -LiteralPath $ActiveSessionPath){
      $saved=Get-Content -LiteralPath $ActiveSessionPath -Raw|ConvertFrom-Json
      if([string]$saved.sessionId -eq $ReleaseSessionId){
        Stop-ManagedEdge; Clear-EdgeProfile; Send-ReleaseAck $ReleaseSessionId 'scheduled_local_lease_watchdog'
        Remove-Item -LiteralPath $ActiveSessionPath -Force
        Write-AgentLog "Scheduled watchdog released kiosk session $ReleaseSessionId."
      }
    }
    Remove-LocalReleaseTask $ReleaseSessionId
    exit 0
  }
  if(Test-Path -LiteralPath $ActiveSessionPath){Clear-EdgeProfile;Remove-Item -LiteralPath $ActiveSessionPath -Force;Write-AgentLog 'Interrupted session closed locally during recovery.'}
  New-Item -ItemType Directory -Path $ProfilePath -Force|Out-Null
  $script:Listener=[Net.HttpListener]::new();$script:Listener.Prefixes.Add("http://127.0.0.1:$LocalPort/");$script:Listener.Start()
  $asyncContext=$script:Listener.BeginGetContext($null,$null)
  Write-AgentLog "Agent ready. DeviceId=$($script:DeviceId); local status port=$LocalPort"
  while($true){
    if($script:ActiveSessionId -and $script:ActiveStopwatch -and $script:ActiveStopwatch.ElapsedMilliseconds -ge $script:ActiveRemainingMs){Release-ActiveSession 'local_monotonic_lease_expired'}
    if($asyncContext.IsCompleted){try{$ctx=$script:Listener.EndGetContext($asyncContext);Handle-LocalRequest $ctx}catch{Write-AgentLog "Local status error: $($_.Exception.Message)"};$asyncContext=$script:Listener.BeginGetContext($null,$null)}
    if(([DateTimeOffset]::UtcNow-$script:LastHeartbeat).TotalSeconds -ge 15){
      try{$state=if($script:ActiveSessionId){'active'}else{'idle'};$reply=Invoke-AgentApi '/agent/heartbeat' $script:DeviceToken @{agentState=$state;sessionId=$script:ActiveSessionId};$script:LastHeartbeat=[DateTimeOffset]::UtcNow
        if($reply.command -eq 'start'){Start-KioskSession $reply}elseif($reply.command -eq 'release' -and $reply.session){Release-ActiveSession ([string]$reply.session.reason)}
      }catch{Write-AgentLog "Heartbeat/command error: $($_.Exception.Message)";$script:LastHeartbeat=[DateTimeOffset]::UtcNow}
    }
    Start-Sleep -Milliseconds 250
  }
}catch{Write-AgentLog "Agent stopped: $($_.Exception.Message)";throw}
finally{if($script:Listener -and $script:Listener.IsListening){$script:Listener.Stop();$script:Listener.Close()}}
