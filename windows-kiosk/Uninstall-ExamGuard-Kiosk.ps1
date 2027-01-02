[CmdletBinding()]
param(
    [string]$KioskUserName = 'ExamGuardStudent',
    [switch]$Force
)
$ErrorActionPreference = 'Stop'

# Uninstall requires Administrator to remove machine-wide policy, scheduled tasks, and ACLs.
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Administrator privileges are required to uninstall ExamGuard.'
}

Write-Host 'Uninstalling ExamGuard kiosk agent...' -ForegroundColor Cyan

$account = "$env:COMPUTERNAME\$KioskUserName"
$statePath = Join-Path $env:ProgramData 'ExamGuard\Agent'
$installPath = Join-Path $env:ProgramFiles 'ExamGuard'
$agentLog = Join-Path $statePath 'agent.log'
$agentConfig = Join-Path $statePath 'agent-config.json'
$enrollmentToken = Join-Path $statePath 'enrollment-token.dpapi'
$agentScript = Join-Path $installPath 'ExamGuard-Kiosk-Agent.ps1'

# 1. Stop and unregister the scheduled task
$taskName = 'ExamGuard Windows Kiosk Agent'
try {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
    if ($task.State -ne 'Disabled') {
        Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction Stop
    Write-Host "Unregistered scheduled task: $taskName" -ForegroundColor Green
} catch {
    Write-Warning "Scheduled task '$taskName' not found or already removed."
}

# 2. Remove URL ACL reservation
try {
    & netsh.exe http delete urlacl url=http://127.0.0.1:17831/ | Out-Null
    Write-Host 'Removed URL ACL reservation for http://127.0.0.1:17831/' -ForegroundColor Green
} catch {
    Write-Warning 'URL ACL reservation not found or already removed.'
}

# 3. Remove Edge camera policy if it was added by ExamGuard
$edgePolicyPath = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\VideoCaptureAllowedUrls'
if (Test-Path -LiteralPath $edgePolicyPath) {
    $cameraPolicy = Get-ItemProperty -LiteralPath $edgePolicyPath
    $examguardOrigin = (Get-Content -LiteralPath $agentConfig -Raw | ConvertFrom-Json).WebOrigin
    if ($examguardOrigin) {
        $webUri = [Uri]$examguardOrigin
        $cameraOrigin = $webUri.GetLeftPart([UriPartial]::Authority).TrimEnd('/')
        foreach ($property in $cameraPolicy.PSObject.Properties) {
            if ($property.Name -match '^\d+$' -and [string]::Equals([string]$property.Value, $cameraOrigin, [StringComparison]::OrdinalIgnoreCase)) {
                Remove-ItemProperty -LiteralPath $edgePolicyPath -Name $property.Name -Force -ErrorAction SilentlyContinue
                Write-Host "Removed Edge camera auto-allow policy for $cameraOrigin" -ForegroundColor Green
            }
        }
    }
}

# 4. Remove public desktop shortcut
$shortcutPath = Join-Path $env:PUBLIC 'Desktop\ExamGuard.lnk'
if (Test-Path -LiteralPath $shortcutPath) {
    Remove-Item -LiteralPath $shortcutPath -Force -ErrorAction Stop
    Write-Host 'Removed public desktop shortcut' -ForegroundColor Green
}

# 5. Remove program files directory
if (Test-Path -LiteralPath $installPath) {
    Remove-Item -LiteralPath $installPath -Recurse -Force -ErrorAction Stop
    Write-Host "Removed install directory: $installPath" -ForegroundColor Green
}

# 6. Remove ProgramData state directory
if (Test-Path -LiteralPath $statePath) {
    Remove-Item -LiteralPath $statePath -Recurse -Force -ErrorAction Stop
    Write-Host "Removed state directory: $statePath" -ForegroundColor Green
}

# 7. Optionally remove the kiosk local user account
if ($Force) {
    $student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
    if ($student) {
        Remove-LocalUser -Name $KioskUserName -ErrorAction Stop
        Write-Host "Removed local user account: $KioskUserName" -ForegroundColor Green
    }
} else {
    $student = Get-LocalUser -Name $KioskUserName -ErrorAction SilentlyContinue
    if ($student) {
        Write-Host "Local user account '$KioskUserName' preserved. Use -Force to remove it." -ForegroundColor Yellow
    }
}

Write-Host ''
Write-Host 'ExamGuard kiosk agent uninstalled.' -ForegroundColor Green
Write-Host 'If Full Lockdown (Assigned Access + Keyboard Filter) was enabled via Recovery Service,' -ForegroundColor Yellow
Write-Host 'run the Recovery Service "resume" CLI to classify any interrupted transaction,' -ForegroundColor Yellow
Write-Host 'then use the Recovery Service "rollback" path to restore Windows policy.' -ForegroundColor Yellow