# ==============================================================================
# Google Cloud Run Deployment Script (PowerShell for Windows)
# Imposter Game - With Google Cloud Secret Manager Integration
# ==============================================================================

param(
    [string]$ProjectId = "",
    [string]$Region = "us-central1",
    [string]$ServiceName = "imposter-game"
)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   Deploy Imposter Game to Google Cloud Run with Secrets  " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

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
Write-Host "`n[STEP 1/5] Enabling required Google Cloud APIs (Cloud Run, Secret Manager, Cloud Build)..." -ForegroundColor Yellow
gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# 4. Helper Function to Create or Update a Secret in Secret Manager
function Set-GcpSecret {
    param(
        [string]$SecretName,
        [string]$Description
    )
    
    $secretExists = gcloud secrets describe $SecretName --project=$ProjectId 2>$null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "  Secret '$SecretName' already exists in Secret Manager." -ForegroundColor Gray
        $update = Read-Host "  Do you want to update the value for '$SecretName'? (y/N)"
        if ($update -eq 'y' -or $update -eq 'Y') {
            $val = Read-Host "  Enter new value for $SecretName"
            if (-not [string]::IsNullOrWhiteSpace($val)) {
                $val | gcloud secrets versions add $SecretName --data-file=- --project=$ProjectId
                Write-Host "  [OK] Updated secret '$SecretName'." -ForegroundColor Green
            }
        }
    } else {
        Write-Host "  Creating secret '$SecretName' ($Description)..." -ForegroundColor Cyan
        $val = Read-Host "  Enter value for $SecretName"
        if (-not [string]::IsNullOrWhiteSpace($val)) {
            $val | gcloud secrets create $SecretName --data-file=- --replication-policy="automatic" --project=$ProjectId
            Write-Host "  [OK] Created secret '$SecretName'." -ForegroundColor Green
        } else {
            # Create a placeholder if skipped
            "placeholder" | gcloud secrets create $SecretName --data-file=- --replication-policy="automatic" --project=$ProjectId
            Write-Host "  [WARN] Placeholder created for '$SecretName'. Remember to update it later." -ForegroundColor Yellow
        }
    }
}

Write-Host "`n[STEP 2/5] Configuring Google Cloud Secret Manager secrets..." -ForegroundColor Yellow
Write-Host "These values will be stored securely and mounted directly into the Cloud Run container.`n"

# Secret 1: LOGIN_URL (Printed on team slips)
Set-GcpSecret -SecretName "LOGIN_URL" -Description "Game Portal URL printed on slips (e.g. https://your-domain.com)"

# Secret 2: NEXT_PUBLIC_SUPABASE_URL
Set-GcpSecret -SecretName "NEXT_PUBLIC_SUPABASE_URL" -Description "Supabase project URL (e.g. https://xyz.supabase.co)"

# Secret 3: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
Set-GcpSecret -SecretName "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" -Description "Supabase publishable key"

# 5. Grant Secret Manager Access to Cloud Run Service Account
Write-Host "`n[STEP 3/5] Granting Cloud Run service account permissions to read secrets..." -ForegroundColor Yellow
$projectNumber = (gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
$computeServiceAccount = "$projectNumber-compute@developer.gserviceaccount.com"

Write-Host "  Granting 'roles/secretmanager.secretAccessor' to $computeServiceAccount..." -ForegroundColor Gray
gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:$computeServiceAccount" `
    --role="roles/secretmanager.secretAccessor" `
    --condition=None 2>$null

# 6. Deploy Container to Cloud Run
Write-Host "`n[STEP 4/5] Building and Deploying to Google Cloud Run..." -ForegroundColor Yellow
Write-Host "  This compiles the Next.js container using Cloud Build and mounts Secret Manager secrets." -ForegroundColor Gray

gcloud run deploy $ServiceName `
    --source . `
    --region $Region `
    --platform managed `
    --allow-unauthenticated `
    --set-secrets="LOGIN_URL=LOGIN_URL:latest,NEXT_PUBLIC_LOGIN_URL=LOGIN_URL:latest,NEXT_PUBLIC_SUPABASE_URL=NEXT_PUBLIC_SUPABASE_URL:latest,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:latest" `
    --project=$ProjectId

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
        $serviceUrl | gcloud secrets versions add LOGIN_URL --data-file=- --project=$ProjectId
        Write-Host "  [OK] Updated LOGIN_URL secret to: $serviceUrl" -ForegroundColor Green
        Write-Host "  (Cloud Run will automatically print this URL on all generated team slips)" -ForegroundColor Cyan
    }
}

Write-Host "`nDone!" -ForegroundColor Green

