$ErrorActionPreference = "Stop"

$ProjectRoot = "E:\program\zero"
Set-Location $ProjectRoot

$NodeDir = "E:\program\nodejs"
$CargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
$SysCmd = "C:\Windows\System32\cmd.exe"

$env:Path = "$NodeDir;$CargoBin;C:\Windows\System32;C:\Windows;$env:Path"

$VsRoot = "E:\program\VisualStudioBuildTools"
$VcVars64 = Join-Path $VsRoot "VC\Auxiliary\Build\vcvars64.bat"
if (-not (Test-Path $VcVars64)) {
    throw "vcvars64.bat tidak ditemukan di $VcVars64"
}

& $SysCmd /d /c "`"$VcVars64`" >nul && set" | ForEach-Object {
    if ($_ -match '^([^=]+)=(.*)$') {
        [System.Environment]::SetEnvironmentVariable($matches[1], $matches[2], "Process")
    }
}

$env:Path = "$NodeDir;$CargoBin;C:\Windows\System32;C:\Windows;$env:Path"

$MsvcRoot = Get-ChildItem (Join-Path $VsRoot "VC\Tools\MSVC") -Directory | Sort-Object Name -Descending | Select-Object -First 1
$MsvcBin = Join-Path $MsvcRoot.FullName "bin\Hostx64\x64"
if ($env:Path -notlike "$MsvcBin*") { $env:Path = "$MsvcBin;$env:Path" }

Write-Host "Linker : $((Get-Command link.exe).Source)" -ForegroundColor Green

if (-not (Test-Path "src-tauri\icons\icon.ico")) {
    & "$NodeDir\node.exe" "./node_modules/@tauri-apps/cli/tauri.js" icon "public\assets\aistudio\zero-greeting_ef4c8ccc.png" --fit contain
}

& "$NodeDir\node.exe" "./node_modules/@tauri-apps/cli/tauri.js" build --bundles nsis
