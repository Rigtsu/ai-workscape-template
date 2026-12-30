[CmdletBinding()]
param(
    [string]$RuntimeRoot = $PSScriptRoot,
    [ValidateSet('Local','Pro')][string]$Mode = 'Local'
)
$ErrorActionPreference = 'Stop'
# Offline, read-only. Does not start Hermes, Obsidian, an LLM, or a network request.
function NeedFile([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Missing file: $Path" }
}
function NeedFolder([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) { throw "Missing folder: $Path" }
}
foreach ($n in 'review.py','codex_route.py','start.ps1','profile\config.yaml') { NeedFile (Join-Path $RuntimeRoot $n) }
foreach ($n in 'jobs','profile\empty','profile\skills\research') { NeedFolder (Join-Path $RuntimeRoot $n) }
$digests=@{
    'llm-wiki-review'='d9c037639f7ef703427ef32cbd8eb3b1018ac1974a5c953a9a9f2f901459dc2c'
    'llm-wiki'='9daba3ad70e63a13e3d59a5a076e784411853de289f1596335cc482842ced758'
}
foreach ($d in $digests.GetEnumerator()) {
    $file=Join-Path $RuntimeRoot ("profile\skills\research\" + $d.Key + "\SKILL.md")
    NeedFile $file
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $d.Value) { throw "Skill version does not match: $($d.Key)" }
}
$pkg=Get-AppxPackage -Name 'NousResearch.HermesBundled'
if (!$pkg -or $pkg.PackageFamilyName -ne 'NousResearch.HermesBundled_e60prshbsznhj') { throw 'Supported Hermes Windows app package not found.' }
NeedFile (Join-Path $pkg.InstallLocation 'app\resources\agent-payload\tools\python-3.14.9+20261021-win32-x64\python.exe')
$pw=if ($env:AI_WORKSCAPE_PWSH){$env:AI_WORKSCAPE_PWSH}else{Join-Path $env:ProgramFiles 'PowerShell\7\pwsh.exe'}
NeedFile $pw
if ($Mode -eq 'Local'){NeedFile (Join-Path $env:USERPROFILE '.lmstudio\bin\lms.exe')}
Write-Output 'Static prerequisites OK. No inference, network request, login or vault write was attempted.'
