# Run between games. This script never grants IAM roles automatically.
[CmdletBinding()]
param(
    [string]$ProjectId = "",
    [string]$Region = "us-central1",
    [string]$ServiceName = "imposter-game",
    [switch]$SkipPrompts,
    [string]$RuntimeServiceAccount = "",
    [string]$BuildServiceAccount = "",
    [switch]$OmitLoginUrl
)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# Windows PowerShell does not throw for failed native commands. Check every exit.
function Invoke-Gcloud {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
    $result = & gcloud @Arguments
    if ($LASTEXITCODE -ne 0) { throw "gcloud failed (exit $LASTEXITCODE): $($Arguments[0..([Math]::Min(2, $Arguments.Length - 1))] -join ' '). Deployment stopped." }
    return $result
}
function Get-GcloudText {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
    return ((Invoke-Gcloud @Arguments) -join "`n").Trim()
}
if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) { throw "Install Google Cloud CLI and run gcloud auth login." }
if (-not (Test-Path "Dockerfile") -or -not (Test-Path "package-lock.json")) { throw "Use the deployment script in this project." }
if ([string]::IsNullOrWhiteSpace($ProjectId)) { $ProjectId = Get-GcloudText config get-value project }
if ([string]::IsNullOrWhiteSpace($ProjectId) -or $ProjectId -eq "(unset)") { throw "Pass -ProjectId YOUR_PROJECT_ID." }
if ($ServiceName -notmatch '^[a-z]([a-z0-9-]*[a-z0-9])?$' -or $ServiceName.Length -gt 49) { throw "Use a valid Cloud Run service name (1-49 lowercase letters, numbers, hyphens)." }
Write-Host "Deploying $ServiceName in $ProjectId / $Region from $PSScriptRoot"
Write-Host "Apply the Supabase schema/migration first. Deploy between games; do not rotate SESSION_SECRET during an event."
Invoke-Gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com "--project=$ProjectId" --quiet
$projectNumber = Get-GcloudText projects describe $ProjectId '--format=value(projectNumber)'
if ($projectNumber -notmatch '^\d+$') { throw "Could not determine project number." }
if ([string]::IsNullOrWhiteSpace($RuntimeServiceAccount)) {
    $RuntimeServiceAccount = Get-GcloudText run services list "--region=$Region" --platform=managed "--project=$ProjectId" "--filter=metadata.name=$ServiceName" '--format=value(spec.template.spec.serviceAccountName)'
    if ([string]::IsNullOrWhiteSpace($RuntimeServiceAccount)) { $RuntimeServiceAccount = "$projectNumber-compute@developer.gserviceaccount.com" }
}
if ([string]::IsNullOrWhiteSpace($BuildServiceAccount)) {
    $BuildServiceAccount = (Get-GcloudText builds get-default-service-account "--region=$Region" "--project=$ProjectId").Split('/')[-1]
}
foreach ($account in @($RuntimeServiceAccount, $BuildServiceAccount)) {
    if ($account -notmatch '^\S+@\S+$') { throw "Invalid service account email. Pass -RuntimeServiceAccount / -BuildServiceAccount explicitly." }
    if ($account -notmatch '^\d+@cloudbuild\.gserviceaccount\.com$') {
        $disabled = Get-GcloudText iam service-accounts describe $account "--project=$ProjectId" '--format=value(disabled)'
        if ($disabled -eq 'True') { throw "Service account $account is disabled. Ask your administrator to re-enable it." }
    }
}
Write-Host "Runtime service account: $RuntimeServiceAccount"
Write-Host "Build service account: $BuildServiceAccount"
$buildRoles = Get-GcloudText projects get-iam-policy $ProjectId '--flatten=bindings[].members' "--filter=bindings.members=serviceAccount:$BuildServiceAccount" '--format=value(bindings.role)'
if ($buildRoles -notmatch 'roles/(run\.builder|owner|editor|cloudbuild\.builds\.builder)(\s|$)') {
    throw "Build service account needs roles/run.builder. Ask a project IAM administrator to run: gcloud projects add-iam-policy-binding '$ProjectId' --member='serviceAccount:$BuildServiceAccount' --role='roles/run.builder'. For inherited/custom permissions, add this explicit supported role. Allow a few minutes for IAM propagation."
}

# Existing secrets are preserved. Defaults can come from the operator's local env.
$envMap = @{}
foreach ($envFile in @(".env", ".env.local")) {
    if (Test-Path $envFile) {
        foreach ($line in Get-Content $envFile) {
            $line = $line.Trim()
            if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
                $parts = $line.Split('=', 2)
                $envMap[$parts[0].Trim()] = $parts[1].Trim().Trim('"').Trim("'")
            }
        }
    }
}
$secretNames = @((Get-GcloudText secrets list "--project=$ProjectId" '--format=value(name)').Split("`n") | ForEach-Object { $_.Trim().Split('/')[-1] })
function New-GcpSecret {
    param([string]$Name, [string]$Value)
    $secretFile = [System.IO.Path]::GetTempFileName()
    try {
        [System.IO.File]::WriteAllText($secretFile, $Value, [System.Text.UTF8Encoding]::new($false))
        Invoke-Gcloud secrets create $Name "--data-file=$secretFile" --replication-policy=automatic "--project=$ProjectId" --quiet
    } finally { Remove-Item $secretFile -Force -ErrorAction SilentlyContinue }
    $script:secretNames += $Name
}
foreach ($name in @('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_PASSWORD', 'SESSION_SECRET')) {
    if ($secretNames -contains $name) { Write-Host "Preserving existing $name."; continue }
    $value = if ($envMap.ContainsKey($name)) { $envMap[$name] } else { '' }
    if ([string]::IsNullOrWhiteSpace($value) -and -not $SkipPrompts) {
        $secureValue = Read-Host "Enter $name" -AsSecureString
        $value = [System.Net.NetworkCredential]::new('', $secureValue).Password
    }
    if ([string]::IsNullOrWhiteSpace($value)) { throw "Missing $name. Create it in Secret Manager before a noninteractive deployment." }
    if ($name -eq 'SESSION_SECRET' -and $value.Length -lt 32) { throw "SESSION_SECRET must contain at least 32 characters." }
    New-GcpSecret $name $value
    $value = $null
}
# No hardcoded domain: optional LOGIN_URL defaults to the public request host.
if ($secretNames -notcontains 'LOGIN_URL') {
    $loginUrl = if ($envMap.ContainsKey('LOGIN_URL')) { $envMap['LOGIN_URL'] } else { '' }
    if (-not $loginUrl -and -not $SkipPrompts) { $loginUrl = Read-Host 'Optional public player URL (blank = deployed host)' }
    if ($loginUrl) {
        if ($loginUrl -notmatch '^https?://' -or $loginUrl -match '/admin/?$') { throw "LOGIN_URL must be the public player URL, not /admin." }
        New-GcpSecret 'LOGIN_URL' $loginUrl
    }
}
$mounts = @()
$secretsToMount = @('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_PASSWORD', 'SESSION_SECRET')
if (-not $OmitLoginUrl -and $secretNames -contains 'LOGIN_URL') {
    $secretsToMount += 'LOGIN_URL'
}
foreach ($name in $secretsToMount) {
    if ($secretNames -notcontains $name) { continue }
    $version = (Get-GcloudText secrets versions list $name "--project=$ProjectId" '--filter=state=ENABLED' '--sort-by=~createTime' --limit=1 '--format=value(name)').Split('/')[-1]
    if ($version -notmatch '^\d+$') { throw "$name has no enabled numeric version. Add/enable a version before deploying." }
    $mounts += "${name}=${name}:$version"
}
Write-Host "Secrets are pinned to numeric versions for this revision."
Write-Host "Runtime identity needs roles/secretmanager.secretAccessor on each mounted secret. If access is denied, have an administrator run for each secret:"
Write-Host "gcloud secrets add-iam-policy-binding SECRET_NAME --project='$ProjectId' --member='serviceAccount:$RuntimeServiceAccount' --role='roles/secretmanager.secretAccessor'"
Invoke-Gcloud run deploy $ServiceName `
    --source $PSScriptRoot --region $Region --platform managed --project $ProjectId `
    --service-account $RuntimeServiceAccount `
    --build-service-account "projects/$ProjectId/serviceAccounts/$BuildServiceAccount" `
    --clear-base-image '--command=' '--args=' --port=8080 --allow-unauthenticated `
    --cpu=2 --memory=2Gi --concurrency=100 --min-instances=1 --max-instances=5 --timeout=60s `
    "--set-secrets=$($mounts -join ',')" `
    '--remove-env-vars=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,ADMIN_PASSWORD,SESSION_SECRET,LOGIN_URL,GAME_STORAGE,GAME_DATA_FILE,NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY,NEXT_PUBLIC_LOGIN_URL' --quiet

$serviceUrl = Get-GcloudText run services describe $ServiceName --platform=managed "--region=$Region" "--project=$ProjectId" '--format=value(status.url)'
if ($serviceUrl -notmatch '^https://') { throw "Cloud Run did not return a public HTTPS URL." }
# Both requests fail the script on HTTP errors or a missing/malformed response.
$health = Invoke-RestMethod -Uri "$serviceUrl/api/health" -TimeoutSec 30
if ($health.status -ne 'ready') { throw "/api/health did not report ready. Inspect Cloud Run logs and hosting troubleshooting." }
$game = Invoke-RestMethod -Uri "$serviceUrl/api/game?audience=display" -TimeoutSec 30
if ($null -eq $game.state -or $null -eq $game.version) { throw "The public game API did not return a snapshot." }
Write-Host "Deployment passed readiness checks: $serviceUrl" -ForegroundColor Green
Write-Host "Host: $serviceUrl/admin    Display: $serviceUrl/display"
Write-Host "Changing a secret requires rerunning this script to deploy a new revision; existing instances retain their environment secrets."
Write-Host "Complete the phone, QR, clue, vote and recovery rehearsal before admitting students."
