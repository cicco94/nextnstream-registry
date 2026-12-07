# Deploys the micro-frontend registry FROM THIS FOLDER (your local code, committed or not) to Firebase Hosting,
# after testing and building it, and checks that the live site serves exactly what was built.
# Usage, in PowerShell:   .\deploy.ps1            (add -SkipTests to skip the unit tests)
# Needs: Node.js 24 and the Firebase CLI (npm install -g firebase-tools), `firebase login` done once.
param([switch]$SkipTests)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$Project = 'score-manager-516407'
$Site    = 'nextnstream-registry'
$Url     = "https://$Site.web.app"

function Invoke-Step([string]$Title, [scriptblock]$Command) {
    Write-Host "`n==> $Title" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) { throw "Step failed: $Title" }
}

# GET a URL without any cache; returns @{ Code; Headers; Body }
function Get-Live([string]$Address) {
    $headersFile = [System.IO.Path]::GetTempFileName()
    $bodyFile = [System.IO.Path]::GetTempFileName()
    try {
        $code = curl.exe -s -H 'Cache-Control: no-cache' -D $headersFile -o $bodyFile -w '%{http_code}' "$Address`?nocache=$(Get-Random)"
        return @{
            Code    = $code
            Headers = Get-Content -Raw $headersFile
            Body    = [System.IO.File]::ReadAllText($bodyFile)
        }
    }
    finally {
        Remove-Item $headersFile, $bodyFile -ErrorAction SilentlyContinue
    }
}

# Same JSON content? (ignores formatting and line endings)
function Test-SameJson([string]$A, [string]$B) {
    try {
        return ((ConvertFrom-Json $A | ConvertTo-Json -Depth 20 -Compress) -eq (ConvertFrom-Json $B | ConvertTo-Json -Depth 20 -Compress))
    }
    catch {
        return $false   # not JSON (e.g. an error page)
    }
}

# --- Required tools: stop now rather than after a long build ---
foreach ($tool in 'node', 'npm', 'firebase', 'curl.exe') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        $hint = @{
            'node'     = 'install Node.js 24 LTS: winget install OpenJS.NodeJS.LTS, then reopen the terminal'
            'npm'      = 'it comes with Node.js: reinstall Node.js 24 LTS'
            'firebase' = 'npm install -g firebase-tools, then firebase login'
            'curl.exe' = 'it ships with Windows 10/11: check that C:\Windows\System32 is on the PATH'
        }[$tool]
        throw "'$tool' not found: $hint"
    }
}

Write-Host "Deploying from: $PSScriptRoot" -ForegroundColor Yellow
if (Get-Command git -ErrorAction SilentlyContinue) {
    $ErrorActionPreference = 'Continue'
    $changes = git status --porcelain 2>$null
    $ErrorActionPreference = 'Stop'
    if ($changes) { Write-Host 'Note: there are uncommitted changes, they will be deployed too' -ForegroundColor Yellow }
}

# --- Firebase Hosting site (created automatically the first time) ---
$ErrorActionPreference = 'Continue'   # read the CLI's answer ourselves, warnings on stderr are not errors
$sites = (firebase hosting:sites:list --project $Project --json 2>$null) -join "`n"
$listOk = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = 'Stop'
if (-not $listOk) { throw "Firebase CLI can't read the project ${Project}: run firebase login (and check you can open the project in the Firebase console)" }
$siteExists = $sites -match ('/sites/' + [regex]::Escape($Site) + '"')
if (-not $siteExists) {
    Invoke-Step "Create the Firebase Hosting site $Site" { firebase hosting:sites:create $Site --project $Project }
}

if (-not $SkipTests) {
    Invoke-Step 'Validator tests' { npm test }
}
# Also downloads every remoteEntry.json: never publish a registry that points to a missing micro-frontend
Invoke-Step 'Validate public/registry.json and check every remoteEntry.json' { npm run check-urls }

Invoke-Step "Deploy to Firebase Hosting ($Site)" { firebase deploy --only hosting --project $Project --non-interactive }

# --- Check that the live registry is the local file ---
$localRegistry = [System.IO.File]::ReadAllText((Resolve-Path 'public\registry.json'))
$live = Get-Live "$Url/registry.json"
if ($live.Code -ne '200') { throw "$Url/registry.json answers HTTP $($live.Code)" }
if ($live.Headers -notmatch '(?im)^access-control-allow-origin:\s*\*') { throw 'registry.json has no CORS header: the shell could not read it (check firebase.json)' }
if (Test-SameJson $live.Body $localRegistry) {
    Write-Host 'The live registry is public/registry.json' -ForegroundColor Green
} else {
    Write-Warning 'The live registry differs from public/registry.json (CDN still updating? retry in a minute)'
}

$names = (ConvertFrom-Json $localRegistry).microFrontends | ForEach-Object { $_.name }
Write-Host "`nDeployed the registry: $($names -join ', ')" -ForegroundColor Green
Write-Host "Live: $Url/registry.json (the shell reads it at the next page load)"
