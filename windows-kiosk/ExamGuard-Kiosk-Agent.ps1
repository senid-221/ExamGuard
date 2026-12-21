[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^https://')][string]$ApiBaseUrl,
  [string]$EnrollmentToken,
  [string]$StatePath = "$env:ProgramData\ExamGuard\Agent"
)
$ErrorActionPreference = 'Stop'
$AgentVersion = '0.1.0'
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')
$TokenPath = Join-Path $StatePath 'device-token.dpapi'
$DevicePath = Join-Path $StatePath 'device.json'
$LogPath = Join-Path $StatePath 'agent.log'
function Write-AgentLog([string]$Message) {
  Add-Content -LiteralPath $LogPath -Value "$(Get-Date -Format o) $Message" -Encoding UTF8
}
function Get-Fingerprint {
  $system = Get-CimInstance Win32_ComputerSystemProduct
  $computer = Get-CimInstance Win32_ComputerSystem
  $identity = "$($system.UUID)|$($computer.Manufacturer)|$($computer.Model)"
  $sha = [Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($identity)))).Replace('-', '').ToLowerInvariant() }
  finally { $sha.Dispose() }
}
function Get-DeviceToken {
  if (-not (Test-Path -LiteralPath $TokenPath)) { return $null }
  $secure = Get-Content -LiteralPath $TokenPath -Raw | ConvertTo-SecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}
function Save-DeviceToken([string]$Token) {
  (ConvertTo-SecureString $Token -AsPlainText -Force) | ConvertFrom-SecureString | Set-Content -LiteralPath $TokenPath -Encoding ASCII
}
function Invoke-AgentApi([string]$Path, [string]$Token, $Body) {
  $headers = @{}
  if ($Token) { $headers.Authorization = "Bearer $Token" }
  Invoke-RestMethod -Method Post -Uri "$ApiBaseUrl/api/kiosk$Path" -Headers $headers -ContentType 'application/json' -Body ($Body | ConvertTo-Json -Depth 8) -TimeoutSec 12
}
New-Item -ItemType Directory -Path $StatePath -Force | Out-Null
try {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run from an elevated PowerShell session.' }
  $deviceToken = Get-DeviceToken
  if (-not $deviceToken) {
    if ([string]::IsNullOrWhiteSpace($EnrollmentToken)) { throw 'No device credential found. Supply the one-time -EnrollmentToken from Platform Admin.' }
    $os = Get-CimInstance Win32_OperatingSystem
    $cs = Get-CimInstance Win32_ComputerSystem
    $edition = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
    $enrollment = Invoke-AgentApi '/agent/enroll' $null @{
      token = $EnrollmentToken; fingerprint = Get-Fingerprint; deviceName = $env:COMPUTERNAME
      windowsEdition = "$edition ($($os.Caption))"; windowsBuild = "$($os.Version).$($os.BuildNumber)"; agentVersion = $AgentVersion
    }
    $deviceToken = $enrollment.deviceToken
    Save-DeviceToken $deviceToken
    @{ deviceId = $enrollment.deviceId; enrolledAt = (Get-Date).ToUniversalTime().ToString('o'); apiBaseUrl = $ApiBaseUrl } |
      ConvertTo-Json | Set-Content -LiteralPath $DevicePath -Encoding UTF8
    Write-AgentLog "Device enrolled. DeviceId=$($enrollment.deviceId)"
  }
  Write-AgentLog 'Heartbeat loop started. This bootstrap build does not apply kiosk policy or launch an exam session.'
  while ($true) {
    try {
      $reply = Invoke-AgentApi '/agent/heartbeat' $deviceToken @{ agentState = 'idle' }
      if ($reply.command -eq 'release' -and $reply.session -and $reply.session.id) {
        Write-AgentLog "Release command received for session $($reply.session.id); no kiosk process is managed by this bootstrap build."
      }
    } catch { Write-AgentLog "Heartbeat failed: $($_.Exception.Message)" }
    Start-Sleep -Seconds 15
  }
} catch {
  Write-AgentLog "Agent stopped: $($_.Exception.Message)"
  throw
}
