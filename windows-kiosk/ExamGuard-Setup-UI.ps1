[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$setupIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$setupPrincipal = [Security.Principal.WindowsPrincipal]::new($setupIdentity)
if (-not $setupPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Add-Type -AssemblyName System.Windows.Forms
  [Windows.Forms.MessageBox]::Show('Administrator permission is required to install ExamGuard. Close Setup, right-click ExamGuard_Setup.exe, and choose Run as administrator. The student account will remain a standard user.','ExamGuard Setup requires Administrator','OK','Warning') | Out-Null
  exit 5
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$installer=Join-Path $PSScriptRoot 'Install-ExamGuard-Kiosk.ps1'
$preflight=Join-Path $PSScriptRoot 'ExamGuard-Kiosk-Preflight.ps1'
$script:checksPassed=$false
$form=New-Object Windows.Forms.Form
$form.Text='ExamGuard Setup'; $form.StartPosition='CenterScreen'; $form.Size=New-Object Drawing.Size(720,680); $form.MinimumSize=New-Object Drawing.Size(720,660); $form.MaximizeBox=$false
$form.BackColor=[Drawing.Color]::FromArgb(246,249,252); $form.Font=New-Object Drawing.Font('Segoe UI',9)
$header=New-Object Windows.Forms.Panel; $header.Dock='Top'; $header.Height=100; $header.BackColor=[Drawing.Color]::FromArgb(16,43,99); $form.Controls.Add($header)
$brand=New-Object Windows.Forms.Label; $brand.Text='EXAMGUARD'; $brand.ForeColor=[Drawing.Color]::White; $brand.Font=New-Object Drawing.Font('Segoe UI',19,[Drawing.FontStyle]::Bold); $brand.Location=New-Object Drawing.Point(26,15); $brand.AutoSize=$true; $header.Controls.Add($brand)
$sub=New-Object Windows.Forms.Label; $sub.Text='Windows Kiosk Agent Setup | System readiness'; $sub.ForeColor=[Drawing.Color]::White; $sub.Location=New-Object Drawing.Point(29,58); $sub.AutoSize=$true; $header.Controls.Add($sub)
$heading=New-Object Windows.Forms.Label; $heading.Text='Checking this computer'; $heading.Font=New-Object Drawing.Font('Segoe UI',14,[Drawing.FontStyle]::Bold); $heading.Location=New-Object Drawing.Point(28,115); $heading.AutoSize=$true; $form.Controls.Add($heading)
$desc=New-Object Windows.Forms.Label; $desc.Text='ExamGuard is testing the actual Windows capabilities before installation.'; $desc.Location=New-Object Drawing.Point(30,148); $desc.AutoSize=$true; $form.Controls.Add($desc)
$progress=New-Object Windows.Forms.ProgressBar; $progress.Location=New-Object Drawing.Point(30,177); $progress.Size=New-Object Drawing.Size(644,14); $form.Controls.Add($progress)
$percent=New-Object Windows.Forms.Label; $percent.Text='0%'; $percent.Location=New-Object Drawing.Point(630,196); $percent.AutoSize=$true; $form.Controls.Add($percent)
$list=New-Object Windows.Forms.ListView; $list.Location=New-Object Drawing.Point(30,220); $list.Size=New-Object Drawing.Size(644,210); $list.View='Details'; $list.FullRowSelect=$true; $list.HeaderStyle='Nonclickable'; [void]$list.Columns.Add('Readiness check',420); [void]$list.Columns.Add('Status',190); $form.Controls.Add($list)
$note=New-Object Windows.Forms.Label; $note.Location=New-Object Drawing.Point(30,440); $note.Size=New-Object Drawing.Size(644,42); $note.ForeColor=[Drawing.Color]::FromArgb(75,91,110); $note.Text='No Windows kiosk restrictions are applied during this check.'; $form.Controls.Add($note)
$tokenLabel=New-Object Windows.Forms.Label; $tokenLabel.Text='One-time enrollment token'; $tokenLabel.Location=New-Object Drawing.Point(30,488); $tokenLabel.AutoSize=$true; $tokenLabel.Visible=$false; $form.Controls.Add($tokenLabel)
$tokenBox=New-Object Windows.Forms.TextBox; $tokenBox.Location=New-Object Drawing.Point(30,512); $tokenBox.Size=New-Object Drawing.Size(300,25); $tokenBox.UseSystemPasswordChar=$true; $tokenBox.Visible=$false; $form.Controls.Add($tokenBox)
$passwordLabel=New-Object Windows.Forms.Label; $passwordLabel.Text='New ExamGuardStudent password (14+ characters, if account is missing)'; $passwordLabel.Location=New-Object Drawing.Point(30,546); $passwordLabel.AutoSize=$true; $passwordLabel.Visible=$false; $form.Controls.Add($passwordLabel)
$passwordBox=New-Object Windows.Forms.TextBox; $passwordBox.Location=New-Object Drawing.Point(30,570); $passwordBox.Size=New-Object Drawing.Size(300,25); $passwordBox.UseSystemPasswordChar=$true; $passwordBox.Visible=$false; $form.Controls.Add($passwordBox)
$confirmPasswordLabel=New-Object Windows.Forms.Label; $confirmPasswordLabel.Text='Confirm Windows account password'; $confirmPasswordLabel.Location=New-Object Drawing.Point(350,546); $confirmPasswordLabel.AutoSize=$true; $confirmPasswordLabel.Visible=$false; $form.Controls.Add($confirmPasswordLabel)
$confirmPasswordBox=New-Object Windows.Forms.TextBox; $confirmPasswordBox.Location=New-Object Drawing.Point(350,570); $confirmPasswordBox.Size=New-Object Drawing.Size(324,25); $confirmPasswordBox.UseSystemPasswordChar=$true; $confirmPasswordBox.Visible=$false; $form.Controls.Add($confirmPasswordBox)
$button=New-Object Windows.Forms.Button; $button.Text='Run readiness checks'; $button.Location=New-Object Drawing.Point(520,610); $button.Size=New-Object Drawing.Size(154,34); $button.BackColor=[Drawing.Color]::FromArgb(7,159,210); $button.ForeColor=[Drawing.Color]::White; $button.FlatStyle='Flat'; $form.Controls.Add($button)
function Add-Check([string]$name,[scriptblock]$test) {
  $item=New-Object Windows.Forms.ListViewItem($name); [void]$item.SubItems.Add('Checking...'); [void]$list.Items.Add($item); $form.Refresh(); [Windows.Forms.Application]::DoEvents()
  try { $result=& $test; if ($result -is [string] -and $result.StartsWith('WARN:')) { $item.SubItems[1].Text='Warning'; $item.ForeColor=[Drawing.Color]::FromArgb(170,105,0) } else { $item.SubItems[1].Text='Passed'; $item.ForeColor=[Drawing.Color]::FromArgb(20,125,75) } }
  catch { $item.SubItems[1].Text='Failed'; $item.ForeColor=[Drawing.Color]::FromArgb(180,45,45); throw }
  finally { $progress.Value=[Math]::Min(100,[int](($list.Items.Count/6)*100)); $percent.Text="$($progress.Value)%"; $form.Refresh(); [Windows.Forms.Application]::DoEvents() }
}
function Run-Checks {
  $button.Enabled=$false; $list.Items.Clear(); $progress.Value=0
  try {
    Add-Check 'Windows 10/11 client and 64-bit architecture' {
      $os=Get-CimInstance Win32_OperatingSystem; $build=[int]$os.BuildNumber
      if ([int]$os.ProductType -ne 1 -or [int]$os.Version.Split('.')[0] -ne 10 -or $build -lt 10240) { throw "Unsupported Windows client: $($os.Caption), build $build" }
      if ($os.OSArchitecture -notmatch '64') { throw "64-bit Windows is required; detected $($os.OSArchitecture)." }; "$($os.Caption), build $build"
    }
    Add-Check 'Administrator privileges' { $id=[Security.Principal.WindowsIdentity]::GetCurrent(); $p=[Security.Principal.WindowsPrincipal]::new($id); if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run ExamGuard Setup as Administrator.' }; 'Setup is elevated.' }
    Add-Check 'Microsoft Edge installation' {
      $pf86=[Environment]::GetFolderPath('ProgramFilesX86'); $paths=@((Join-Path $pf86 'Microsoft\Edge\Application\msedge.exe'),(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
      $edge=$paths | Where-Object {Test-Path -LiteralPath $_} | Select-Object -First 1; if (-not $edge) { throw 'Microsoft Edge was not found. Install Edge and retry.' }; (Get-Item $edge).VersionInfo.ProductVersion
    }
    Add-Check 'Available disk space' { $drive=Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'"; if ($drive.FreeSpace -lt 500MB) { throw 'Less than 500 MB is available on the Windows system drive.' }; "$([Math]::Round($drive.FreeSpace/1GB,1)) GB free" }
    Add-Check 'ExamGuard server connection' { $r=Invoke-WebRequest -Uri 'https://examguard.citymarketbusiness.online/api/health' -UseBasicParsing -TimeoutSec 15; if ([int]$r.StatusCode -ne 200) { throw "Health endpoint returned HTTP $($r.StatusCode); HTTP 200 is required." }; $health=$r.Content | ConvertFrom-Json -ErrorAction Stop; if ($health.status -ne 'ok' -or $health.service -ne 'examguard-api') { throw 'Health endpoint did not identify a healthy ExamGuard API service.' }; "Healthy ExamGuard API (version $($health.version))." }
    Add-Check 'Kiosk account and preflight diagnostics' {
      $user=Get-LocalUser -Name 'ExamGuardStudent' -ErrorAction SilentlyContinue
      if ($user) { $admins=@(Get-LocalGroupMember -Group 'Administrators' -ErrorAction Stop); if ($admins | Where-Object {$_.SID.Value -eq $user.SID.Value}) { throw 'ExamGuardStudent is an Administrator; a standard user is required.' }; if (-not $user.Enabled) { throw 'ExamGuardStudent exists but is disabled.' } }
      $reportPath=Join-Path $env:TEMP 'ExamGuard-Kiosk-Preflight-Setup.json'; $out=& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File $preflight -OutputPath $reportPath 2>&1
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path $reportPath)) { throw "Preflight diagnostic failed: $($out -join ' ')" }; $report=Get-Content $reportPath -Raw | ConvertFrom-Json
      if (-not $report.capabilities.microsoftEdgeInstalled) { throw 'Preflight reports Microsoft Edge missing.' }
      if ($report.operatingSystem.family -eq 'Windows 10' -and $report.operatingSystem.buildNumber -ge 19045) { return 'WARN:Confirm Windows 10 servicing coverage (ESU/LTSC) with the school. Current release manages Edge only; Windows-wide shortcuts are not blocked.' }
      if ($report.deploymentDecision.systemWideShortcutFilteringConfigured -ne $true) { return 'WARN:Current release manages the ExamGuard Edge process only; Windows-wide shortcuts and app switching are not blocked.' }
      "Edition $($report.operatingSystem.editionId); profile $($report.deploymentDecision.deploymentProfile)"
    }
    $script:checksPassed=$true; $heading.Text='Readiness checks completed'; $note.Text='Review warnings. This release manages Edge only; Windows-wide shortcuts are not blocked. Enter the one-time token to continue.'
    $tokenLabel.Visible=$true; $tokenBox.Visible=$true; if (-not (Get-LocalUser -Name 'ExamGuardStudent' -ErrorAction SilentlyContinue)) { $passwordLabel.Visible=$true; $passwordBox.Visible=$true; $confirmPasswordLabel.Visible=$true; $confirmPasswordBox.Visible=$true }
    $button.Text='Install ExamGuard'; $button.Enabled=$true
  } catch { $heading.Text='A readiness check needs attention'; $note.Text=$_.Exception.Message; $button.Text='Run checks again'; $button.Enabled=$true }
}
$button.Add_Click({
  if (-not $script:checksPassed) { Run-Checks; return }
  if ([string]::IsNullOrWhiteSpace($tokenBox.Text)) { [Windows.Forms.MessageBox]::Show('Enter the one-time enrollment token supplied by Platform Admin.','Enrollment token','OK','Warning')|Out-Null; return }
  $existing=Get-LocalUser -Name 'ExamGuardStudent' -ErrorAction SilentlyContinue
  if (-not $existing -and $passwordBox.Text.Length -lt 14) { [Windows.Forms.MessageBox]::Show('Use at least 14 characters for the Windows kiosk account password.','Password required','OK','Warning')|Out-Null; return }
  if (-not $existing -and -not [string]::Equals($passwordBox.Text,$confirmPasswordBox.Text,[StringComparison]::Ordinal)) { [Windows.Forms.MessageBox]::Show('The password and confirmation do not match.','Password confirmation','OK','Warning')|Out-Null; return }

  try {
    Add-Type -AssemblyName Microsoft.VisualBasic
    $keyId = [Microsoft.VisualBasic.Interaction]::InputBox('Enter the API recovery signing Key ID configured by Platform Admin. The value must match the server configuration.','Recovery Service provisioning','examguard-recovery-2026')
    if ([string]::IsNullOrWhiteSpace($keyId) -or $keyId -notmatch '^[A-Za-z0-9._-]{1,128}$') { throw 'A valid Recovery API signing Key ID is required to stage the Recovery Service.' }
    $keyDialog = New-Object Windows.Forms.OpenFileDialog
    $keyDialog.Title = 'Select the matching API PUBLIC signing key (PEM)'
    $keyDialog.Filter = 'PEM public key (*.pem)|*.pem|All files (*.*)|*.*'
    $keyDialog.CheckFileExists = $true
    try {
      if ($keyDialog.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { throw 'Select the API PUBLIC key to continue. Never select or copy the API PRIVATE key.' }
      $recoveryPublicKeyPath = $keyDialog.FileName
    } finally { $keyDialog.Dispose() }

    $button.Enabled=$false; $button.Text='Installing...'; $progress.Style='Marquee'; $note.Text='Installing ExamGuard Agent and staging Recovery Service...'; $form.Refresh(); [Windows.Forms.Application]::DoEvents()
    $env:EXAMGUARD_ENROLLMENT_TOKEN=$tokenBox.Text
    if (-not $existing) { $env:EXAMGUARD_KIOSK_PASSWORD=$passwordBox.Text; $env:EXAMGUARD_KIOSK_PASSWORD_CONFIRM=$confirmPasswordBox.Text }
    # Capture hidden child-process output so installation failures are actionable.
    # Enrollment token and account password stay in process-scoped environment variables.
    $diagnosticRoot = Join-Path $env:ProgramData 'ExamGuard\Installer'
    New-Item -ItemType Directory -Path $diagnosticRoot -Force | Out-Null
    $stdoutLog = Join-Path $diagnosticRoot 'agent-install.stdout.log'
    $stderrLog = Join-Path $diagnosticRoot 'agent-install.stderr.log'
    Remove-Item -LiteralPath $stdoutLog,$stderrLog -Force -ErrorAction SilentlyContinue
    $child=Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',('"' + $installer + '"')) -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog
    while (-not $child.HasExited) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 180; $child.Refresh() }
    if ($child.ExitCode -ne 0) {
      $stdoutTail = if (Test-Path -LiteralPath $stdoutLog) { (Get-Content -LiteralPath $stdoutLog -Tail 18 -ErrorAction SilentlyContinue) -join [Environment]::NewLine } else { 'No standard output was captured.' }
      $stderrTail = if (Test-Path -LiteralPath $stderrLog) { (Get-Content -LiteralPath $stderrLog -Tail 18 -ErrorAction SilentlyContinue) -join [Environment]::NewLine } else { 'No standard error was captured.' }
      $details = @($stderrTail,$stdoutTail | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }) -join [Environment]::NewLine
      throw "Agent installation failed with exit code $($child.ExitCode).`n$details`nFull diagnostics: $diagnosticRoot"
    }

    # Agent creates device.json on the student's first interactive sign-in.
    # A SYSTEM task installs the read-only Recovery Service pilot when it appears.
    $registerRecovery = Join-Path $PSScriptRoot 'Register-RecoveryService-FirstEnrollment.ps1'
    if (-not (Test-Path -LiteralPath $registerRecovery -PathType Leaf)) { throw 'Recovery Service bootstrap registration script is missing from this setup package.' }
    & $registerRecovery -KeyId $keyId -PublicKeyPath $recoveryPublicKeyPath
    if (-not (Get-ScheduledTask -TaskName 'ExamGuard Recovery Service First-Enrollment Setup' -ErrorAction SilentlyContinue)) { throw 'Recovery Service first-enrollment task was not registered.' }

    $progress.Style='Continuous'; $progress.Value=100; $heading.Text='ExamGuard setup completed'; $note.Text='Agent installed. Recovery Service pilot is staged and will install after first device enrollment.'
    [Windows.Forms.MessageBox]::Show('ExamGuard Agent installed. The Recovery Service pilot is staged and will install automatically after ExamGuardStudent signs in and the device enrolls. This does not enable Windows lockdown.','ExamGuard Setup','OK','Information')|Out-Null
    $form.Close()
  } catch {
    $progress.Style='Continuous'; $heading.Text='Installation needs attention'; $note.Text=$_.Exception.Message; $button.Text='Retry installation'; $button.Enabled=$true
  } finally {
    Remove-Item Env:EXAMGUARD_ENROLLMENT_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:EXAMGUARD_KIOSK_PASSWORD -ErrorAction SilentlyContinue
    Remove-Item Env:EXAMGUARD_KIOSK_PASSWORD_CONFIRM -ErrorAction SilentlyContinue
    $tokenBox.Clear(); $passwordBox.Clear(); $confirmPasswordBox.Clear()
  }
})

[void]$form.ShowDialog()
