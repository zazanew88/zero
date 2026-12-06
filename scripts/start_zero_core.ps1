$ErrorActionPreference = 'Stop'
$runtimeDir = Split-Path -Parent $PSScriptRoot
$env:NODE_ENV = 'production'
$env:ZERO_DESKTOP = '1'
$env:ZERO_CORE_TASK_PROCESS = '1'
$healthUri = 'http://127.0.0.1:3000/api/health'

$nodePath = Join-Path $runtimeDir 'node.exe'
$serverPath = Join-Path $runtimeDir 'server.cjs'
if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) {
  throw "Bundled Node.js runtime not found: $nodePath"
}
if (-not (Test-Path -LiteralPath $serverPath -PathType Leaf)) {
  throw "ZERO Core entry point not found: $serverPath"
}

function Test-ZeroCoreHealth {
  try {
    $health = Invoke-RestMethod -Uri $healthUri -TimeoutSec 2
    return $health.status -eq 'ok' -and $health.service -eq 'ZERO OS'
  } catch {
    return $false
  }
}

$dataDir = Join-Path $runtimeDir '.zero_data'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$stdoutLog = Join-Path $dataDir 'core-task.log'
$stderrLog = Join-Path $dataDir 'core-task-error.log'
$restartDelaySeconds = 2

while ($true) {
  if (Test-ZeroCoreHealth) {
    $restartDelaySeconds = 2
    Start-Sleep -Seconds 3
    continue
  }

  try {
    $coreProcess = Start-Process -FilePath $nodePath `
      -ArgumentList ('"' + $serverPath + '"') `
      -WorkingDirectory $runtimeDir `
      -RedirectStandardOutput $stdoutLog `
      -RedirectStandardError $stderrLog `
      -PassThru
    Wait-Process -Id $coreProcess.Id -ErrorAction SilentlyContinue
  } catch {
    Write-Error "ZERO Core supervisor failed to launch or monitor Node: $($_.Exception.Message)"
  }

  if (Test-ZeroCoreHealth) {
    $restartDelaySeconds = 2
  } else {
    Start-Sleep -Seconds $restartDelaySeconds
    $restartDelaySeconds = [Math]::Min(60, $restartDelaySeconds * 2)
  }
}
