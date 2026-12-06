param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('Install', 'Uninstall', 'InstallVoiceWake', 'UninstallVoiceWake')]
  [string]$Action,
  [Parameter(Mandatory = $true)]
  [string]$RuntimeDir,
  [Parameter(Mandatory = $true)]
  [string]$DataDir,
  [string]$DesktopExecutable
)

$ErrorActionPreference = 'Stop'
$taskName = 'ZERO Core'
$taskPath = '\'
$system32 = Join-Path $env:SystemRoot 'System32'
$icaclsPath = Join-Path $system32 'icacls.exe'
$RuntimeDir = [IO.Path]::GetFullPath($RuntimeDir)
$DataDir = [IO.Path]::GetFullPath($DataDir)

if ($Action -eq 'Uninstall') {
  $task = Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction SilentlyContinue
  if ($task) {
    Stop-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false
  }
  Write-Output "Removed scheduled task '$taskName'."
  exit 0
}

if ($Action -eq 'UninstallVoiceWake') {
  $voiceTask = Get-ScheduledTask -TaskName 'ZERO Voice Wake' -TaskPath $taskPath -ErrorAction SilentlyContinue
  if ($voiceTask) {
    Stop-ScheduledTask -TaskName 'ZERO Voice Wake' -TaskPath $taskPath -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName 'ZERO Voice Wake' -TaskPath $taskPath -Confirm:$false
  }
  Remove-Item -LiteralPath (Join-Path $DataDir 'voice_wake_enabled') -Force -ErrorAction SilentlyContinue
  Write-Output "Removed scheduled task 'ZERO Voice Wake' and disabled the local voice listener."
  exit 0
}

if ($Action -eq 'InstallVoiceWake') {
  if (-not $DesktopExecutable -or -not (Test-Path -LiteralPath $DesktopExecutable -PathType Leaf)) {
    throw "ZERO Desktop executable not found: $DesktopExecutable"
  }
  $voiceExecutable = Join-Path $RuntimeDir 'voice\ZeroVoice.exe'
  if (-not (Test-Path -LiteralPath $voiceExecutable -PathType Leaf)) {
    throw "ZERO local voice engine not found: $voiceExecutable"
  }

  New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
  $voiceEnabledPath = Join-Path $DataDir 'voice_wake_enabled'
  Set-Content -LiteralPath $voiceEnabledPath -Value 'enabled' -Encoding ascii
  $interactiveUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $voiceArguments = '--data-dir "' + $DataDir + '" --core-url "http://127.0.0.1:3000" --desktop-exe "' + $DesktopExecutable + '"'
  $voiceAction = New-ScheduledTaskAction -Execute $voiceExecutable -Argument $voiceArguments -WorkingDirectory $RuntimeDir
  $voiceTrigger = New-ScheduledTaskTrigger -AtLogOn -User $interactiveUser
  $voicePrincipal = New-ScheduledTaskPrincipal `
    -UserId $interactiveUser `
    -LogonType Interactive `
    -RunLevel Limited
  $voiceSettings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew

  try {
    Register-ScheduledTask `
      -TaskName 'ZERO Voice Wake' `
      -TaskPath $taskPath `
      -Action $voiceAction `
      -Trigger $voiceTrigger `
      -Principal $voicePrincipal `
      -Settings $voiceSettings `
      -Description 'Starts ZERO hidden in the signed-in desktop session so its local wake-word listener can run.' `
      -Force | Out-Null
    Start-ScheduledTask -TaskName 'ZERO Voice Wake' -TaskPath $taskPath
  } catch {
    Remove-Item -LiteralPath $voiceEnabledPath -Force -ErrorAction SilentlyContinue
    throw
  }

  Write-Output "Installed and started 'ZERO Voice Wake' for $interactiveUser at logon."
  exit 0
}

$nodePath = Join-Path $RuntimeDir 'node.exe'
$serverPath = Join-Path $RuntimeDir 'server.cjs'
$startScriptPath = Join-Path $RuntimeDir 'scripts\start_zero_core.ps1'
if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) {
  throw "Bundled Node.js runtime not found: $nodePath"
}
if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf)) {
  throw "ZERO Core entry point not found: $serverPath"
}
if (-not (Test-Path -LiteralPath $startScriptPath -PathType Leaf)) {
  throw "ZERO Core startup wrapper not found: $startScriptPath"
}

New-Item -ItemType Directory -Force -Path $DataDir, $RuntimeDir | Out-Null
$systemSid = '*S-1-5-18'
& $icaclsPath $DataDir /grant "${systemSid}:(OI)(CI)F" /T /C | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Failed to grant SYSTEM access to ZERO data directory: $DataDir"
}
& $icaclsPath $RuntimeDir /grant "${systemSid}:(OI)(CI)F" /T /C | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Failed to grant SYSTEM access to ZERO runtime directory: $RuntimeDir"
}

$powershellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$actionDefinition = New-ScheduledTaskAction `
  -Execute $powershellPath `
  -Argument ('-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $startScriptPath + '"') `
  -WorkingDirectory $RuntimeDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

Register-ScheduledTask `
  -TaskName $taskName `
  -TaskPath $taskPath `
  -Action $actionDefinition `
  -Trigger $trigger `
  -Principal $principal `
  -Settings $settings `
  -Description 'Starts and recovers the ZERO Core backend independently from the desktop UI.' `
  -Force | Out-Null

$scheduler = New-Object -ComObject 'Schedule.Service'
$scheduler.Connect()
$registeredTask = $scheduler.GetFolder($taskPath).GetTask($taskName)
$registeredTask.SetSecurityDescriptor('D:P(A;;FR;;;BU)(A;;FA;;;SY)(A;;FA;;;BA)', 0)

Write-Output "Installed '$taskName' for SYSTEM at boot with restart-on-failure."
