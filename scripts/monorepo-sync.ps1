<#
.SYNOPSIS
    Re-pushes the monorepo mirror from its sixteen source repositories.

.DESCRIPTION
    Every top-level prefix in this repo (plus frontend/storefront) is a
    `git subtree` pointing at a repository under github.com/E-Commerce-BDA.
    Those repos are the source of truth; this one is a mirror that keeps their
    full history.

    This script only ever operates on the `staging` branch and only ever pushes
    `staging`. `main` is production and is updated by a human merging a pull
    request, so the script refuses to run on it.

    Idempotent: when a source repo has not moved, its subtree makes no commit
    and nothing is pushed.

.PARAMETER Only
    Restrict the run to one or more repo names from the table below
    (for example: -Only cms-svc, storefront).

.PARAMETER NoPush
    Work the subtrees but do not push.

.PARAMETER List
    Print the repo/branch/prefix table and exit.

.PARAMETER WhatIf
    Show what would run without running it.

.EXAMPLE
    scripts/monorepo-sync.ps1
    scripts/monorepo-sync.ps1 -List
    scripts/monorepo-sync.ps1 -Only cms-svc -NoPush
    scripts/monorepo-sync.ps1 -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string[]] $Only,
    [switch] $NoPush,
    [switch] $List
)

$ErrorActionPreference = 'Stop'

# Run from the repo root, never from wherever the caller happened to be: every
# git call below is relative to the current directory, and a wrong one would add
# remotes and pull subtrees into whichever repo the shell was sitting in.
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')

# And prove it is the mirror before touching anything: `origin` must be the
# monorepo, not one of the sixteen sources (whose remotes have the same names
# this script wants to add).
$originUrl = (& git remote get-url origin) -join ''
if ($originUrl -notlike '*DharmilG/E-Commerce*') {
    throw "Refusing to run: origin is '$originUrl', not the monorepo mirror. Run this from the E-Commerce monorepo checkout."
}

# name, remote url, branch, prefix. Order mirrors the parent tree.
$sources = @(
    [pscustomobject]@{ name = 'admin-app';        remote = 'https://github.com/E-Commerce-BDA/admin-app.git';        branch = 'main';    prefix = 'admin-app' }
    [pscustomobject]@{ name = 'analytics-svc';    remote = 'https://github.com/E-Commerce-BDA/analytics-svc.git';    branch = 'master';  prefix = 'analytics-svc' }
    [pscustomobject]@{ name = 'auth-svc';         remote = 'https://github.com/E-Commerce-BDA/auth-svc.git';         branch = 'master';  prefix = 'auth-svc' }
    [pscustomobject]@{ name = 'cart-svc';         remote = 'https://github.com/E-Commerce-BDA/cart-svc.git';         branch = 'master';  prefix = 'cart-svc' }
    [pscustomobject]@{ name = 'catalog-svc';      remote = 'https://github.com/E-Commerce-BDA/catalog-svc.git';      branch = 'master';  prefix = 'catalog-svc' }
    [pscustomobject]@{ name = 'cms-svc';          remote = 'https://github.com/E-Commerce-BDA/cms-svc.git';          branch = 'master';  prefix = 'cms-svc' }
    [pscustomobject]@{ name = 'ecom-contracts';   remote = 'https://github.com/E-Commerce-BDA/ecom-contracts.git';   branch = 'main';    prefix = 'ecom-contracts' }
    [pscustomobject]@{ name = 'ecom-infra';       remote = 'https://github.com/E-Commerce-BDA/ecom-infra.git';       branch = 'master';  prefix = 'ecom-infra' }
    [pscustomobject]@{ name = 'ecom-messaging';   remote = 'https://github.com/E-Commerce-BDA/ecom-messaging.git';   branch = 'master';  prefix = 'ecom-messaging' }
    [pscustomobject]@{ name = 'import-svc';       remote = 'https://github.com/E-Commerce-BDA/import-svc.git';       branch = 'master';  prefix = 'import-svc' }
    [pscustomobject]@{ name = 'notify-svc';       remote = 'https://github.com/E-Commerce-BDA/notify-svc.git';       branch = 'master';  prefix = 'notify-svc' }
    [pscustomobject]@{ name = 'order-svc';        remote = 'https://github.com/E-Commerce-BDA/order-svc.git';        branch = 'main';    prefix = 'order-svc' }
    [pscustomobject]@{ name = 'search-svc';       remote = 'https://github.com/E-Commerce-BDA/search-svc.git';       branch = 'master';  prefix = 'search-svc' }
    [pscustomobject]@{ name = 'storefront';       remote = 'https://github.com/E-Commerce-BDA/storefront-frontend.git'; branch = 'staging'; prefix = 'frontend/storefront' }
    [pscustomobject]@{ name = 'state-for-agents'; remote = 'https://github.com/E-Commerce-BDA/state-for-agents.git'; branch = 'master';  prefix = 'state-for-agents' }
    [pscustomobject]@{ name = 'Documentation';    remote = 'https://github.com/E-Commerce-BDA/Documentation.git';    branch = 'master';  prefix = 'Documentation' }
)

function Get-Git {
    param([Parameter(Mandatory = $true)][string[]]$GitArgs)
    $output = & git @GitArgs
    if ($LASTEXITCODE -ne 0) {
        throw "git $($GitArgs -join ' ') exited $LASTEXITCODE"
    }
    return $output
}

function Test-CleanTree {
    $dirty = & git status --porcelain
    return [string]::IsNullOrWhiteSpace(($dirty -join ''))
}

if ($List) {
    $sources | Sort-Object prefix | Select-Object name, branch, prefix | Format-Table -AutoSize
    return
}

$branch = (Get-Git @('rev-parse', '--abbrev-ref', 'HEAD')).Trim()
if ($branch -ne 'staging') {
    throw "This script only runs on 'staging' (currently on '$branch'). Switch first: git checkout staging. 'main' is production and is only updated by a human merging a pull request."
}

if (-not (Test-CleanTree)) {
    throw 'Working tree is dirty. Commit or stash first, so a subtree merge can never swallow local edits.'
}

if ($Only) {
    $known = $sources | ForEach-Object { $_.name }
    $unknown = $Only | Where-Object { $known -notcontains $_ }
    if ($unknown) {
        throw "Unknown repo(s): $($unknown -join ', '). Run with -List to see the table."
    }
    $selected = $sources | Where-Object { $_.name -in $Only }
} else {
    $selected = $sources
}

Write-Host "monorepo-sync: $($selected.Count) source repo(s) on '$branch'"

Get-Git @('fetch', '--all', '--prune') | Out-Null

$moved = 0
foreach ($source in $selected) {
    $existing = & git remote
    if ($existing -notcontains $source.name) {
        Get-Git @('remote', 'add', $source.name, $source.remote) | Out-Null
        Write-Host "  added remote $($source.name)"
    }

    $ref = "$($source.name)/$($source.branch)"
    $oldRef = & git rev-parse --verify --quiet $ref
    $old = if ($oldRef) { "$oldRef".Trim().Substring(0, 7) } else { '(new)' }

    Get-Git @('fetch', $source.name, $source.branch) | Out-Null
    $newRef = (Get-Git @('rev-parse', $ref)).Trim()
    $new = $newRef.Substring(0, 7)

    if ($old -eq $new) {
        Write-Host "  = $($source.name) unchanged ($new)"
        continue
    }

    $message = "sync $($source.name): $old..$new"
    if ($PSCmdlet.ShouldProcess("$($source.prefix) from $ref", "subtree pull ($message)")) {
        Get-Git @('subtree', 'pull', '--prefix', $source.prefix, $source.name, $source.branch, '-m', $message) | Out-Null
        $moved++
        Write-Host "  + $($source.name) $old..$new"
    }
}

if ($moved -eq 0) {
    Write-Host 'monorepo-sync: nothing moved, nothing to push.'
    return
}

if ($NoPush) {
    Write-Host "monorepo-sync: $moved subtree(s) moved; -NoPush is set, so 'staging' was not pushed."
    return
}

Get-Git @('push', 'origin', 'staging') | Out-Null
Write-Host "monorepo-sync: pushed $moved update(s) to staging. Open a pull request when you want them in main."