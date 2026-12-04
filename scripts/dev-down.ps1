#Requires -Version 5.1
<#
  dev-down.ps1 - stop what dev-up.ps1 started.

  Kills the process listening on each service port (and the storefront port when
  -WithFrontend/-All is passed). Does NOT touch anything on other ports.

  Flags:
    -WithInfra     also run `docker compose down` for ecom-infra
    -WithFrontend  also stop the storefront (:3000)
    -All           = -WithInfra -WithFrontend
    -KeepInfra     services only, leave docker up (this is the default)

  Examples:
    pnpm svc:stop                       # stop services + storefront + infra
    .\scripts\dev-down.ps1              # stop the six services only
    .\scripts\dev-down.ps1 -WithFrontend
#>
param(
  [switch]$WithInfra,
  [switch]$WithFrontend,
  [switch]$All,
  [switch]$KeepInfra
)

$ErrorActionPreference = 'SilentlyContinue'
if ($All) { $WithInfra = $true; $WithFrontend = $true }

$RepoRoot = Split-Path -Parent $PSScriptRoot

# auth, catalog, cart, order, cms, search
$ports = @(4010, 4020, 4030, 4040, 4050, 4090)
if ($WithFrontend) { $ports += 3000 }

foreach ($p in $ports) {
  $owners = (Get-NetTCPConnection -LocalPort $p -State Listen).OwningProcess | Select-Object -Unique
  if (-not $owners) {
    Write-Host ("  :{0} - nothing listening" -f $p)
    continue
  }
  foreach ($procId in $owners) {
    $proc = Get-Process -Id $procId
    Write-Host ("  :{0} - stopping PID {1} ({2})" -f $p, $procId, $proc.ProcessName)
    Stop-Process -Id $procId -Force
  }
}

if ($WithInfra -and -not $KeepInfra) {
  Write-Host 'Stopping ecom-infra (docker compose down)...' -ForegroundColor Green
  Push-Location (Join-Path $RepoRoot 'ecom-infra')
  docker compose down
  Pop-Location
}

Write-Host 'Done.' -ForegroundColor Green
