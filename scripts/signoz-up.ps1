#Requires -Version 5.1
<#
.SYNOPSIS
  Idempotent health-check / repair helper for the local SigNoz stack (WSL distro "signoz-ubuntu").

.DESCRIPTION
  Ensures the three things Windows needs to reach SigNoz reliably:
    1. Mirrored WSL networking (.wslconfig) so localhost:8080 / :4318 work from Windows.
    2. A keepalive process + logon scheduled task so the imported distro never idles out.
    3. SigNoz UI and OTLP actually answering.
  No admin required. Safe to re-run at any time. Does NOT run "wsl --shutdown".

.NOTES
  Local throwaway SigNoz admin: admin@poc.local / SignozPoc#2026 (see docs/RUNBOOK.md).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$distro   = 'signoz-ubuntu'
$taskName = 'SigNoz-WSL-Keepalive'
$uiUrl    = 'http://localhost:8080'

function Write-Step([string]$Message) { Write-Host "[signoz-up] $Message" }

# --- 1. Mirrored networking -------------------------------------------------
$wslconfig = Join-Path $env:USERPROFILE '.wslconfig'
$changed = $false
if (-not (Test-Path $wslconfig)) {
    Set-Content -Path $wslconfig -Value "[wsl2]`r`nnetworkingMode=mirrored`r`n" -Encoding ascii
    $changed = $true
} else {
    $content = Get-Content $wslconfig -Raw
    if ($content -match 'networkingMode\s*=\s*mirrored') {
        # already correct
    } elseif ($content -match 'networkingMode\s*=') {
        $content = $content -replace 'networkingMode\s*=\s*\w+', 'networkingMode=mirrored'
        Set-Content -Path $wslconfig -Value $content -Encoding ascii
        $changed = $true
    } elseif ($content -match '\[wsl2\]') {
        $content = $content -replace '\[wsl2\]', "[wsl2]`r`nnetworkingMode=mirrored"
        Set-Content -Path $wslconfig -Value $content -Encoding ascii
        $changed = $true
    } else {
        Add-Content -Path $wslconfig -Value "`r`n[wsl2]`r`nnetworkingMode=mirrored`r`n" -Encoding ascii
        $changed = $true
    }
}
if ($changed) {
    Write-Warning '.wslconfig was updated. Run "wsl --shutdown" once, then re-run this script.'
} else {
    Write-Step 'Mirrored networking already configured.'
}

# --- 2. Keepalive (scheduled task + immediate process) ----------------------
$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if (-not $task) {
    Write-Step "Creating scheduled task '$taskName'..."
    $action    = New-ScheduledTaskAction -Execute 'wsl.exe' -Argument "-d $distro -u root --exec /usr/bin/sleep infinity"
    $trigger   = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
    $settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
                   -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
                   -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
        -Principal $principal -Description 'Keeps WSL signoz-ubuntu (SigNoz) alive for localhost access' -Force | Out-Null
    $task = Get-ScheduledTask -TaskName $taskName
}
if ($task.State -ne 'Running') {
    Write-Step 'Starting keepalive task...'
    Start-ScheduledTask -TaskName $taskName
}

# Immediate fallback: if the distro is not running, hold it open now.
$runningRaw = (wsl.exe -l --running -q 2>&1 | Out-String) -replace "`0", ''
if ($runningRaw -notmatch [regex]::Escape($distro)) {
    Write-Step 'Distro not running - starting immediate keepalive...'
    Start-Process -FilePath 'wsl.exe' -ArgumentList "-d $distro -u root --exec /usr/bin/sleep infinity" -WindowStyle Hidden
}
Write-Step 'Keepalive OK.'

# --- 3. Wait for SigNoz UI ---------------------------------------------------
Write-Step "Waiting for SigNoz UI at $uiUrl (up to 180s, cold start included)..."
$uiOk = $false
$deadline = (Get-Date).AddSeconds(180)
while ((Get-Date) -lt $deadline) {
    $code = & curl.exe -s -o NUL -w '%{http_code}' --max-time 4 $uiUrl 2>$null
    if ($code -eq '200') { $uiOk = $true; break }
    Start-Sleep -Seconds 5
}

# --- 4. OTLP port check ------------------------------------------------------
$otlpOk = Test-NetConnection -ComputerName 127.0.0.1 -Port 4318 -InformationLevel Quiet -WarningAction SilentlyContinue

# --- 5. Summary --------------------------------------------------------------
Write-Host ''
if ($uiOk -and $otlpOk) {
    Write-Step 'SigNoz is READY.'
    Write-Host "  UI:        $uiUrl  (login: admin@poc.local / SignozPoc#2026)"
    Write-Host '  OTLP HTTP: http://localhost:4318  (app default exporter)'
    Write-Host '  Next:      npm run dev   then   npm run smoke'
    Write-Host '  Sentry:    sentry issue list mmiles/qa-security-poc --period 1h'
    exit 0
} else {
    Write-Step "NOT READY (UI=$uiOk OTLP=$otlpOk)."
    Write-Host '  Check: wsl -l -v  (distro should be Running)'
    Write-Host "  Check: wsl -d $distro -u root -- docker ps  (containers should be Up/healthy)"
    Write-Host "  Check: Get-ScheduledTask -TaskName '$taskName'"
    Write-Host '  If .wslconfig changed, run "wsl --shutdown" once and re-run this script.'
    exit 1
}
