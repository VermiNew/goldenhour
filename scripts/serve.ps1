<#
  Goldenhour: start the server for playing together (PowerShell 7).

    pwsh scripts/serve.ps1            # build the game, then start the server on port 6610
    pwsh scripts/serve.ps1 -NoBuild   # start without building (the build is up to date)
    pwsh scripts/serve.ps1 -Port 7000

  Then, in a second terminal, the tunnel for friends (the window must stay open):
    ssh -p 443 -R0:127.0.0.1:6610 free.pinggy.io
  and send them the https:// address pinggy shows, or the room's invitation link
  from the game (Esc, "Pokój i zaproszenie").
#>
param(
  [int]$Port = 6610,
  [switch]$NoBuild
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Test-Path 'node_modules')) {
  Write-Host 'Instaluję zależności (pierwszy raz)...'
  npm ci
}
if (-not $NoBuild) {
  Write-Host 'Buduję grę...'
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Budowanie się nie udało.' }
}
node server/main.ts --port=$Port
