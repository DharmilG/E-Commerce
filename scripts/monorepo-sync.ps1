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
    (e.g. -Only cms-svc, storefront).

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

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# name, remote url, branch, prefix. Order mirrors the parent tree.
$sources = @(
    @{ name = 'admin-app';       remote = 'https://github.com/E-Commerce-BDA/admin-app.git';       branch = 'main';    prefix = 'admin-app' }
    @{ name = 'analytics-svc';   remote = 'https://github.com/E-Commerce-BDA/analytics-svc.git';   branch = 'master';  prefix = 'analytics-svc' }
    @{ name = 'auth-svc';        remote = 'https://github.com/E-Commerce-BDA/auth-svc.git';        branch = 'master';  prefix = 'auth-svc' }
    @{ name = 'cart-svc';        remote = 'https://github.com/E-Commerce-BDA/cart-svc.git';        branch = 'master';  prefix = 'cart-svc' }
    @{ name = 'catalog-svc';     remote = 'https://github.com/E-Commerce-BDA/catalog-svc.git';     branch = 'master';  prefix = 'catalog-svc' }
    @{ name = 'cms-svc';         remote = 'https://github.com/E-Commerce-BDA/cms-svc.git';         branch = 'master';  prefix = 'cms-svc' }
    @{ name = 'ecom-contracts';  remote = 'https://github.com/E-Commerce-BDA/ecom-contracts.git';  branch = 'main';    prefix = 'ecom-contracts' }
    @{ name = 'ecom-infra';      remote = 'https://github.com/E-Commerce-BDA/ecom-infra.git';      branch = 'master';  prefix = 'ecom-infra' }
    @{ name = 'ecom-messaging';  remote = 'https://github.com/E-Commerce-BDA/ecom-messaging.git';  branch = 'master';  prefix = 'ecom-messaging' }
    @{ name = 'import-svc';      remote = 'https://github.com/E-Commerce-BDA/import-svc.git';      branch = 'master';  prefix = 'import-svc' }
    @{ name = 'notify-svc';      remote = 'https://github.com/E-Commerce-BDA/notify-svc.git';      branch = 'master';  prefix = 'notify-svc' }
    @{ name = 'order-svc';       remote = 'https://github.com/E-Commerce-BDA/order-svc.git';       branch = 'main';    prefix = 'order-svc' }
    @{ name = 'search-svc';      remote = 'https://github.com/E-Commerce-BDA/search-svc.git';      branch = 'master';  prefix = 'search-svc' }
    @{ name = 'storefront';      remote = 'https://github.com/E-Commerce-BDA/storefront-frontend.git'; branch = 'staging'; prefix = 'frontend/storefront' }
    @{ name = 'state-for-agents'; remote = 'https://github.com/E-Commerce-BDA/state-for-agents.git'; branch = 'master'; prefix = 'state-for-agents' }
    @{ name = 'Documentation';   remote = 'https://github.com/E-Commerce-BDA/Documentation.git';   branch = 'master';  prefix = 'Documentation' }
)

if ($List) {
    $sources | Sort-Object { $_.prefix } | Format-Table name, branch, prefix -AutoSize
    return
}

function Invoke-Git {
    param([Parameter(Mandatory = $true)][string[]] $Args)
    Write-Verbose "git $($Args -join ' ')"
    & git @Args
    if ($LASTEXITCODE -ne 0) { throw "git $($Args -join ' ') exited $LASTEXITCODE" }
}

$branch = (Invoke-Git @('rev-parse', '--abbrev-ref', 'HEAD')).Trim()
if ($branch -ne 'staging') {
    throw "This script only runs on 'staging' (currently on '$branch'). Switch first: git checkout staging. 'main' is production and is only updated by a human merging a pull request."
}

if ((Invoke-Git @('status', '--porcelain')).Trim() -ne '') {
    throw 'Working tree is dirty. Commit or stash first, so a subtree merge can never swallow local edits.'
}

if ($Only) {
    $unknown = $Only | Where-Object { $_ -notin $sources.name }
    if ($unknown) { throw "Unknown repo(s): $($unknown -join ', '). Run with -List to see the table." }
    $selected = $sources | Where-Object { $_.name -in $Only }
} else {
    $selected = $sources
}

Write-Host "monorepo-sync: $($selected.Count) source repo(s) on '$branch'"

Invoke-Git @('fetch', '--all', '--prune')

$moved = 0
foreach ($source in $selected) {
    $remote = $source.name
    if ((Invoke-Git @('remote')).Trim() -split "`r?`n" -notcontains $remote) {
        Invoke-Git @('remote', 'add', $remote, $source.remote)
        Write-Host "  added remote $remote"
    }

    $ref = "$remote/$($source.branch)"
    $oldRef = Invoke-Git @('rev-parse', '--verify', '--quiet', $ref)
    $old = if ($oldRef) { $oldRef.Trim().Substring(0, 7) } else { '(new)' }
    Invoke-Git @('fetch', $remote, $source.branch)
    $new = (Invoke-Git @('rev-parse', $ref)).Trim().Substring(0, 7)

    if ($old -eq $new) {
        Write-Host "  = $($source.name) unchanged ($new)"
        continue
    }

    $message = "sync $($source.name): $old..$new"
    if ($PSCmdlet.ShouldProcess("$($source.prefix) from $ref", "subtree pull ($message)")) {
        Invoke-Git @('subtree', 'pull', '--prefix', $source.prefix, $remote, $source.branch, '-m', $message)
        $moved++
        Write-Host "  + $($source.name) $old..$new"
    }
}

if ($moved -eq 0) {
    Write-Host 'monorepo-sync: nothing moved, nothing to push.'
    return
}

if ($NoPush) {
    Write-Host "monorepo-sync: $moved subtree(s) moved; -NoPush set, so 'staging' was not pushed."
    return
}

Invoke-Git @('push', 'origin', 'staging')
Write-Host "monorepo-sync: pushed $moved update(s) to staging. Open a pull request when you want them in main."