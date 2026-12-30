# Focused contract tests for the Agent -> LocalSystem managed Edge binding handshake.
$ErrorActionPreference = 'Stop'
$agentPath = Join-Path $PSScriptRoot '..\ExamGuard-Kiosk-Agent.ps1'
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(
  (Resolve-Path $agentPath).Path, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -gt 0) {
  throw "Agent PowerShell parse failed: $($parseErrors[0].Message)"
}

$assertionAst = $ast.Find({
  param($node)
  $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq 'Assert-ManagedEdgeBindingAcknowledgement'
}, $true)
if (-not $assertionAst) { throw 'Durable acknowledgement validator was not found.' }
Invoke-Expression $assertionAst.Extent.Text

$testProcessId = 4820
$valid = [pscustomobject]@{
  status = 'Accepted'
  durable = $true
  processId = $testProcessId
  transactionId = [Guid]::NewGuid().ToString()
  sessionId = [Guid]::NewGuid().ToString()
}
if (-not (Assert-ManagedEdgeBindingAcknowledgement $valid $testProcessId $valid.sessionId)) {
  throw 'A valid durable acknowledgement was not accepted.'
}

$invalidResponses = @(
  [pscustomobject]@{ status='Rejected'; durable=$true; processId=$testProcessId; transactionId=$valid.transactionId; sessionId=$valid.sessionId },
  [pscustomobject]@{ status='Accepted'; durable=$false; processId=$testProcessId; transactionId=$valid.transactionId; sessionId=$valid.sessionId },
  [pscustomobject]@{ status='Accepted'; durable=$true; processId=($testProcessId + 1); transactionId=$valid.transactionId; sessionId=$valid.sessionId },
  [pscustomobject]@{ status='Accepted'; durable=$true; processId=$testProcessId; transactionId='not-a-guid'; sessionId=$valid.sessionId },
  [pscustomobject]@{ status='Accepted'; durable=$true; processId=$testProcessId; transactionId=$valid.transactionId; sessionId=$null }
  [pscustomobject]@{ status='Accepted'; durable=$true; processId=$testProcessId; transactionId=$valid.transactionId; sessionId=[Guid]::NewGuid().ToString() }
)
foreach ($response in $invalidResponses) {
  $rejected = $false
  try { Assert-ManagedEdgeBindingAcknowledgement $response $testProcessId $valid.sessionId | Out-Null }
  catch { $rejected = $true }
  if (-not $rejected) { throw 'An invalid or non-durable SYSTEM acknowledgement was accepted.' }
}

$source = Get-Content -LiteralPath (Resolve-Path $agentPath) -Raw
$registrationCall = $source.IndexOf('Register-ManagedEdgeProcessBinding $edgePid')
$startedCall = $source.IndexOf("Invoke-AgentApi '/agent/started'")
if ($registrationCall -lt 0 -or $startedCall -lt 0 -or $registrationCall -ge $startedCall) {
  throw 'Agent must receive the durable SYSTEM binding acknowledgement before reporting the exam session started.'
}
if ($source -notmatch '\$payload\s*=\s*\[Text\.Encoding\]::UTF8\.GetBytes\(\(@\{\s*processId=\$ProcessId\s*\}') {
  throw 'Agent registration payload must contain only the positive Edge processId.'
}
if ($source -notmatch '\$started\s*=\s*Start-Process[^\r\n]*-PassThru' -or
    $source -notmatch 'Get-CimInstance Win32_Process -Filter "ProcessId=\$\(\[int\]\$started\.Id\)"') {
  throw 'Agent must bind the exact process returned by Start-Process, not an arbitrary Edge child.'
}

if ($source -notmatch '\$script:AllowedOrigin\s*=\s*\$configuredWebUri\.GetLeftPart\(\[UriPartial\]::Authority\)') {
  throw 'Agent must normalize the configured Web URL to an origin-only value for browser CORS checks.'
}
if ($source -notmatch 'if \(\$origin -eq \$script:AllowedOrigin\)' -or
    $source -notmatch 'if \(\$origin -ne \$script:AllowedOrigin\)') {
  throw 'Agent local HTTP listener must compare browser Origin against the normalized origin, not a URL containing a path.'
}
if ($source -match '\$origin\s+-n?e\s+\$script:Config\.WebOrigin') {
  throw 'Agent must not compare the browser Origin header with the configured Web URL including a path.'
}

$enrollmentCall = $source.IndexOf("Invoke-AgentApi '/agent/enroll'")
$enrollmentTokenRemoval = $source.IndexOf('Remove-Item -LiteralPath $EnrollmentPath -Force')
if ($enrollmentCall -lt 0 -or $enrollmentTokenRemoval -le $enrollmentCall) {
  throw 'Agent must retain the protected one-time enrollment token until the API confirms enrollment.'
}
if ($source -notmatch 'while \(\$true\)' -or
    $source -notmatch '\$statusCode -notin @\(408,429\)' -or
    $source -notmatch 'Start-Sleep -Seconds \$delaySeconds') {
  throw 'Agent must retry transient enrollment/network failures with backoff and fail fast for permanent 4xx responses.'
}

$installerPath = Join-Path $PSScriptRoot '..\Install-ExamGuard-Kiosk.ps1'
$installerSource = Get-Content -LiteralPath (Resolve-Path $installerPath) -Raw
if ($installerSource -notmatch 'New-ScheduledTaskSettingsSet[^\r\n]*-RestartCount 3[^\r\n]*-RestartInterval') {
  throw 'Installer must configure bounded scheduled-task restart recovery for the interactive agent.'
}
if ($installerSource -notmatch 'Register-ScheduledTask[^\r\n]*-Settings \$taskSettings') {
  throw 'Installer must apply agent restart settings to the registered scheduled task.'
}
if ($installerSource -notmatch 'Start-ScheduledTask -TaskName ''ExamGuard Windows Kiosk Agent''') {
  throw 'Installer must start the agent immediately when the dedicated kiosk account is already signed in.'
}
if ($installerSource -notmatch 'Invoke-RestMethod -Method Get -Uri ''http://127\.0\.0\.1:17831/status''') {
  throw 'Installer must verify the live Agent loopback status endpoint after starting the interactive task.'
}
if ($installerSource -notmatch 'Agent did not become healthy on 127\.0\.0\.1:17831') {
  throw 'Installer must fail with actionable Agent startup diagnostics when the local listener is unavailable.'
}
if ($installerSource -notmatch 'Get-ScheduledTaskInfo -TaskName ''ExamGuard Windows Kiosk Agent''') {
  throw 'Installer must include the scheduled task last-result code in Agent startup diagnostics.'
}
if ($installerSource -notmatch 'New-ScheduledTaskTrigger -AtLogOn -User \$account') {
  throw 'Installer must retain the dedicated account interactive logon trigger.'
}

if ($installerSource -notmatch '\$attempt -lt 45' -or $installerSource -notmatch 'Start-Sleep -Seconds 2') { throw 'Installer must allow enough time for transient enrollment retry before declaring Agent startup unhealthy.' }

Write-Host 'Managed Edge Agent binding and enrollment resilience tests passed.'
