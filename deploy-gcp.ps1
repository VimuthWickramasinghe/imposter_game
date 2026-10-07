# ==============================================================================
# Google Cloud Run Deployment Script (PowerShell for Windows)
# Imposter Game - With Google Cloud Secret Manager Integration
# ==============================================================================

param(
    [string]$ProjectId = "",
    [string]$Region = "us-central1",
    [string]$ServiceName = "imposter-game",
    [switch]$SkipPrompts
)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   Deploy Imposter Game to Google Cloud Run with Secrets  " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# Parse local .env if available
$envMap = @{}
foreach ($envFile in @(".env", ".env.local")) {
    if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $envMap[$parts[0].Trim()] = $parts[1].Trim().Trim('"').Trim("'")
        }
    }
    }
}

# 1. Verify gcloud CLI
if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Google Cloud SDK ('gcloud') is not found in your PATH." -ForegroundColor Red
    Write-Host "Please install the Google Cloud CLI from https://cloud.google.com/sdk/docs/install and run 'gcloud auth login'."
    exit 1
}

# 2. Set / Validate Project ID
if ([string]::IsNullOrWhiteSpace($ProjectId)) {
    $currentProj = (gcloud config get-value project 2>$null).Trim()
    if (-not [string]::IsNullOrWhiteSpace($currentProj) -and $currentProj -ne "(unset)") {
        $ProjectId = $currentProj
        Write-Host "[INFO] Using active GCP Project: $ProjectId" -ForegroundColor Green
    } else {
        $ProjectId = Read-Host "Enter your Google Cloud Project ID"
        if ([string]::IsNullOrWhiteSpace($ProjectId)) {
            Write-Host "[ERROR] Project ID is required." -ForegroundColor Red
            exit 1
        }
    }
}

gcloud config set project $ProjectId
Write-Host "[INFO] Project set to '$ProjectId'." -ForegroundColor Green

# 3. Enable Required Google Cloud APIs
Write-Host "`n[STEP 1/5] Enabling required Google Cloud APIs (Cloud Run, Secret Manager, Cloud Build, Artifact Registry)..." -ForegroundColor Yellow
gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project=$ProjectId

# 4. Helper Function to Create or Update a Secret in Secret Manager
function Set-GcpSecret {
    param(
        [string]$SecretName,
        [string]$Description,
        [string]$DefaultValue = ""
    )
    
    $secretExists = gcloud secrets describe $SecretName --project=$ProjectId 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  Secret '$SecretName' already exists in Secret Manager." -ForegroundColor Gray
    } else {
        Write-Host "  Creating secret '$SecretName' ($Description)..." -ForegroundColor Cyan
        $val = $DefaultValue
        if ([string]::IsNullOrWhiteSpace($val) -and -not $SkipPrompts) {
            $secureValue = Read-Host "  Enter value for $SecretName" -AsSecureString
            $val = [System.Net.NetworkCredential]::new("", $secureValue).Password
        }
        if ([string]::IsNullOrWhiteSpace($val)) {
            throw "A value is required for $SecretName. No placeholder secret was created."
        }
        $secretFile = [System.IO.Path]::GetTempFileName()
        try {
            [System.IO.File]::WriteAllText($secretFile, $val, [System.Text.UTF8Encoding]::new($false))
            gcloud secrets create $SecretName --data-file=$secretFile --replication-policy="automatic" --project=$ProjectId
            if ($LASTEXITCODE -ne 0) { throw "Could not create secret $SecretName" }
        } finally { Remove-Item $secretFile -Force -ErrorAction SilentlyContinue }
        Write-Host "  [OK] Created secret '$SecretName'." -ForegroundColor Green
    }
}

Write-Host "`n[STEP 2/5] Configuring Google Cloud Secret Manager secrets..." -ForegroundColor Yellow
Write-Host "These values will be stored securely and mounted directly into the Cloud Run container.`n"

# Secret 1: LOGIN_URL (Printed on team slips)
$defaultLoginUrl = if ($envMap.ContainsKey("LOGIN_URL")) { $envMap["LOGIN_URL"] } else { "https://imposter.keyblocks.org" }
Set-GcpSecret -SecretName "LOGIN_URL" -Description "Game Portal URL printed on slips" -DefaultValue $defaultLoginUrl

# Server-only credentials shared by every Cloud Run instance.
foreach ($name in @("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_PASSWORD", "SESSION_SECRET")) {
    $defaultValue = if ($envMap.ContainsKey($name)) { $envMap[$name] } else { "" }
    Set-GcpSecret -SecretName $name -Description "Server configuration: $name" -DefaultValue $defaultValue
}

# 5. Grant Permissions to Cloud Run / Build Service Account
Write-Host "`n[STEP 3/5] Granting service account permissions to read secrets, storage, and build artifacts..." -ForegroundColor Yellow
$projectNumber = (gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
$computeServiceAccount = "$projectNumber-compute@developer.gserviceaccount.com"

Write-Host "  Granting required roles to $computeServiceAccount..." -ForegroundColor Gray
$rolesToGrant = @(
    "roles/secretmanager.secretAccessor",
    "roles/storage.admin",
    "roles/logging.logWriter",
    "roles/artifactregistry.writer"
)
foreach ($r in $rolesToGrant) {
    gcloud projects add-iam-policy-binding $ProjectId `
        --member="serviceAccount:$computeServiceAccount" `
        --role=$r `
        --condition=None 2>$null | Out-Null
}

Write-Host "Apply supabase/migrations/202610070001_reliable_game_state.sql in Supabase before deploying." -ForegroundColor Yellow

# 6. Deploy Container to Cloud Run
Write-Host "`n[STEP 4/5] Building and Deploying to Google Cloud Run..." -ForegroundColor Yellow
Write-Host "  Configuration: 2 vCPU, 2 GiB RAM, 1 Warm Instance, Request Concurrency 100, Shared Supabase State" -ForegroundColor Gray

gcloud run deploy $ServiceName `
    --source . `
    --region $Region `
    --platform managed `
    --allow-unauthenticated `
    --cpu=2 `
    --memory=2Gi `
    --concurrency=100 `
    --min-instances=1 `
    --max-instances=5 `
    --timeout=60s `
    --set-secrets="LOGIN_URL=LOGIN_URL:latest,SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,ADMIN_PASSWORD=ADMIN_PASSWORD:latest,SESSION_SECRET=SESSION_SECRET:latest" `
    --project=$ProjectId `
    --quiet

if ($LASTEXITCODE -ne 0) {
    Write-Host "`n[ERROR] Cloud Run deployment failed. Check the error output above." -ForegroundColor Red
    exit 1
}

# 7. Retrieve Deployed URL
Write-Host "`n[STEP 5/5] Deployment Successful! 🎉" -ForegroundColor Green
$serviceUrl = (gcloud run services describe $ServiceName --platform managed --region $Region --project=$ProjectId --format="value(status.url)").Trim()

Write-Host "`n==========================================================" -ForegroundColor Cyan
Write-Host "Service URL: $serviceUrl" -ForegroundColor Green
Write-Host "Admin Panel: $serviceUrl/admin" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan

# Prompt to update LOGIN_URL if needed
$currentLoginSecret = (gcloud secrets versions access latest --secret="LOGIN_URL" --project=$ProjectId 2>$null).Trim()
if ($currentLoginSecret -eq "placeholder" -or [string]::IsNullOrWhiteSpace($currentLoginSecret) -or $currentLoginSecret -eq "https://your-game-domain.com") {
    $updateSlipUrl = Read-Host "`nWould you like to set '$serviceUrl' as the LOGIN_URL for printed slips in Secret Manager? (Y/n)"
    if ($updateSlipUrl -ne 'n' -and $updateSlipUrl -ne 'N') {
        $urlFile = [System.IO.Path]::GetTempFileName()
        try {
            [System.IO.File]::WriteAllText($urlFile, $serviceUrl, [System.Text.UTF8Encoding]::new($false))
            gcloud secrets versions add LOGIN_URL --data-file=$urlFile --project=$ProjectId
        } finally { Remove-Item $urlFile -Force -ErrorAction SilentlyContinue }
        Write-Host "  [OK] Updated LOGIN_URL secret to: $serviceUrl" -ForegroundColor Green
        Write-Host "  (Cloud Run will automatically print this URL on all generated team slips)" -ForegroundColor Cyan
    }
}

Write-Host "`nDone!" -ForegroundColor Green

