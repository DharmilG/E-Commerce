#Requires -Version 5.1
<#
  dev-up.ps1 - one command to bring up the local e-commerce stack.

  Default (no flags): starts all six Nest microservices, each in its OWN
  minimized PowerShell window running `pnpm start:dev`, and tees a per-service
  log file. One window per service keeps them independent (a crash or Ctrl+C in
  one never takes the others down) - this is the shape that reliably works on
  Windows, versus chaining every service into a single shell.

  Flags:
    -WithInfra     docker compose up -d first (postgres/redis/mongo/kafka/localstack/mailpit)
    -WithTopics    provision Kafka topics afterwards (needs a running Kafka)
    -WithFrontend  also start the Next.js storefront (:3000)
    -All           = -WithInfra -WithTopics -WithFrontend (full one-shot stack)
    -LogDir <p>    where per-service logs are written (default %TEMP%\ecom-svc-logs)

  Examples:
    pnpm svc:start              # full stack: infra + topics + 6 services + storefront
    .\scripts\dev-up.ps1                        # services only
    .\scripts\dev-up.ps1 -WithInfra             # infra, then services
    .\scripts\dev-up.ps1 -All                   # same as `pnpm svc:start`

  Stop everything with scripts\dev-down.ps1 (or `pnpm svc:stop`).
#>
param(
  [switch]$WithInfra,
  [switch]$WithTopics,
  [switch]$WithFrontend,
  [switch]$All,
  [string]$LogDir = (Join-Path $env:TEMP 'ecom-svc-logs')
)

$ErrorActionPreference = 'Stop'
if ($All) { $WithInfra = $true; $WithTopics = $true; $WithFrontend = $true }

# Repo root = parent of the scripts/ folder this file lives in.
$RepoRoot = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# Service name -> port (ports come from each service .env; listed for logging).
$services = @(
  @{ name = 'auth-svc';    port = 4010 },
  @{ name = 'catalog-svc'; port = 4020 },
  @{ name = 'cart-svc';    port = 4030 },
  @{ name = 'order-svc';   port = 4040 },
  @{ name = 'cms-svc';     port = 4050 },
  @{ name = 'search-svc';  port = 4090 }
)

function Start-ServiceWindow {
  param([string]$Title, [string]$WorkDir, [string]$Command, [string]$Log)
  $inner = "Set-Location -LiteralPath '$WorkDir'; Write-Host ('== $Title ==  ($Command)') -ForegroundColor Cyan; $Command *>&1 | Tee-Object -FilePath '$Log'"
  Start-Process -FilePath 'powershell.exe' -WindowStyle Minimized `
    -ArgumentList @('-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $inner)
}

if ($WithInfra) {
  Write-Host 'Bringing up ecom-infra (docker compose up -d)...' -ForegroundColor Green
  Push-Location (Join-Path $RepoRoot 'ecom-infra')
  docker compose up -d
  Pop-Location
}

if ($WithTopics) {
  Write-Host 'Provisioning Kafka topics...' -ForegroundColor Green
  Push-Location (Join-Path $RepoRoot 'ecom-infra')
  node scripts/provision-topics.mjs
  Pop-Location
}

Write-Host 'Starting microservices (one window each)...' -ForegroundColor Green
foreach ($s in $services) {
  $dir = Join-Path $RepoRoot $s.name
  $log = Join-Path $LogDir ($s.name + '.log')
  Write-Host ("  {0,-12} -> http://localhost:{1}   (log: {2})" -f $s.name, $s.port, $log)
  Start-ServiceWindow -Title $s.name -WorkDir $dir -Command 'pnpm start:dev' -Log $log
}

if ($WithFrontend) {
  $dir = Join-Path $RepoRoot 'frontend\storefront'
  $log = Join-Path $LogDir 'storefront.log'
  Write-Host ("  {0,-12} -> http://localhost:3000   (log: {1})" -f 'storefront', $log)
  Start-ServiceWindow -Title 'storefront' -WorkDir $dir -Command 'pnpm dev' -Log $log
}

Write-Host ''
Write-Host 'All windows launched. Each service runs in its own minimized window.' -ForegroundColor Green
Write-Host "Logs: $LogDir"
Write-Host 'Hint: first run needs pnpm install per service; already-installed node_modules are used as-is.'
Write-Host 'Stop everything with:  pnpm svc:stop   (or .\scripts\dev-down.ps1 -All)'
