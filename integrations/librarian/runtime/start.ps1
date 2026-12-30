param([Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-f]{32}$')][string]$JobId)
$ErrorActionPreference='Stop'
$root=$PSScriptRoot
$job=Join-Path $root "jobs\$JobId"
if (Test-Path -LiteralPath "$job\result.json") {throw 'Invalid job'}
$mode='local'
if (Test-Path -LiteralPath "$job\options.json") {
    $mode=(Get-Content -Raw -LiteralPath "$job\options.json" -Encoding UTF8 | ConvertFrom-Json).mode
}
if ($mode -cnotin @('local','pro','catalog')) {throw 'Invalid mode'}
if ($mode -ne 'catalog' -and !(Test-Path -LiteralPath "$job\source.txt")) {throw 'Invalid job'}
$pkg=Get-AppxPackage -Name 'NousResearch.HermesBundled'
if (!$pkg -or $pkg.PackageFamilyName -ne 'NousResearch.HermesBundled_e60prshbsznhj') {throw 'Hermes missing'}
$engine=Join-Path $pkg.InstallLocation 'app\resources\agent-payload\tools\python-3.14.9+20261021-win32-x64\python.exe'
if (!(Test-Path -LiteralPath $engine)) {throw 'This adapter requires the Hermes 1.1.1 Windows bundle and its Python 3.14.9; verify compatibility before using a different build.'}
if($mode -eq 'local'){
$cli=Join-Path $env:USERPROFILE '.lmstudio\bin\lms.exe'
if (!(Test-Path -LiteralPath $cli)) {throw 'LM Studio CLI missing'}
$model='qwen/qwen3.5-9b'
function Get-ReviewListener {
    Get-NetTCPConnection -LocalPort 1234 -State Listen -ErrorAction SilentlyContinue
}
if (!(Get-ReviewListener)) {
    & $cli server start --bind 127.0.0.1 --port 1234 | Out-Null
    if ($LASTEXITCODE -ne 0) {throw 'LM Studio start failed'}
}
$listener=@(Get-ReviewListener)
if ($listener.Count -ne 1 -or $listener[0].LocalAddress -ne '127.0.0.1') {throw 'Require localhost only'}
$owner=Get-Process -Id $listener[0].OwningProcess
if ($owner.ProcessName -notin @('LM Studio','llmster')) {throw 'Port 1234 is busy'}
$loaded=@((& $cli ps --json | Out-String | ConvertFrom-Json) | Where-Object { $_.identifier -eq $model })
if (!$loaded.Count) {
    & $cli load $model -c 65536 --parallel 1 --ttl 900 -y | Out-Null
    if ($LASTEXITCODE -ne 0) {throw 'Qwen load failed'}
} elseif ($loaded[0].contextLength -lt 64000) {throw 'Qwen needs 65536 context'}
}
Invoke-CommandInDesktopPackage -PackageFamilyName $pkg.PackageFamilyName -AppId 'HermesBundled' -Command $engine -Args ('-I -B "'+$root+'\review.py" '+$JobId+' '+$mode) -PreventBreakaway
