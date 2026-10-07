#!/usr/bin/env bash
# ==============================================================================
# Google Cloud Run Deployment Script (Bash for Cloud Shell / Linux / macOS)
# Imposter Game - With Google Cloud Secret Manager Integration
# ==============================================================================

set -euo pipefail

PROJECT_ID="${1:-}"
REGION="${2:-us-central1}"
SERVICE_NAME="${3:-imposter-game}"

echo -e "\033[1;36m==========================================================\033[0m"
echo -e "\033[1;36m   Deploy Imposter Game to Google Cloud Run with Secrets  \033[0m"
echo -e "\033[1;36m==========================================================\033[0m"

# 1. Verify gcloud CLI
if ! command -v gcloud &> /dev/null; then
    echo -e "\033[1;31m[ERROR] Google Cloud SDK ('gcloud') is not installed.\033[0m"
    echo "Install gcloud from https://cloud.google.com/sdk/docs/install and run 'gcloud auth login'."
    exit 1
fi

# 2. Set / Validate Project ID
if [ -z "$PROJECT_ID" ]; then
    CURRENT_PROJECT=$(gcloud config get-value project 2>/dev/null || true)
    if [ -n "$CURRENT_PROJECT" ] && [ "$CURRENT_PROJECT" != "(unset)" ]; then
        PROJECT_ID="$CURRENT_PROJECT"
        echo -e "\033[1;32m[INFO] Using active GCP Project: $PROJECT_ID\033[0m"
    else
        read -p "Enter your Google Cloud Project ID: " PROJECT_ID
        if [ -z "$PROJECT_ID" ]; then
            echo -e "\033[1;31m[ERROR] Project ID is required.\033[0m"
            exit 1
        fi
    fi
fi

gcloud config set project "$PROJECT_ID"
echo -e "\033[1;32m[INFO] Project set to '$PROJECT_ID'.\033[0m"

# 3. Enable Required Google Cloud APIs
echo -e "\n\033[1;33m[STEP 1/5] Enabling required APIs (Cloud Run, Secret Manager, Cloud Build)...\033[0m"
gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# 4. Helper Function to Create or Update Secrets in Secret Manager
set_secret() {
    local secret_name="$1"
    local description="$2"

    if gcloud secrets describe "$secret_name" --project="$PROJECT_ID" &>/dev/null; then
        echo "  Secret '$secret_name' already exists in Secret Manager."
        read -p "  Do you want to update the value for '$secret_name'? (y/N): " update_ans
        if [[ "$update_ans" =~ ^[Yy]$ ]]; then
            read -r -s -p "  Enter new value for $secret_name: " secret_val
            echo
            if [ -n "$secret_val" ]; then
                printf '%s' "$secret_val" | gcloud secrets versions add "$secret_name" --data-file=- --project="$PROJECT_ID"
                echo -e "  \033[1;32m[OK] Updated secret '$secret_name'.\033[0m"
            fi
        fi
    else
        echo -e "  \033[1;36mCreating secret '$secret_name' ($description)...\033[0m"
        read -r -s -p "  Enter value for $secret_name: " secret_val
        echo
        if [ -n "$secret_val" ]; then
            printf '%s' "$secret_val" | gcloud secrets create "$secret_name" --data-file=- --replication-policy="automatic" --project="$PROJECT_ID"
            echo -e "  \033[1;32m[OK] Created secret '$secret_name'.\033[0m"
        else
            echo "[ERROR] A value is required for '$secret_name'. No placeholder secret was created."
            exit 1
        fi
    fi
}

echo -e "\n\033[1;33m[STEP 2/5] Configuring Google Cloud Secret Manager secrets...\033[0m"
echo -e "These values will be stored securely and mounted directly into the Cloud Run container.\n"

# Secret 1: LOGIN_URL (Printed on team slips)
set_secret "LOGIN_URL" "Game Portal URL printed on slips (e.g. https://your-domain.com)"

# Server-only credentials; these are never compiled into browser bundles.
set_secret "SUPABASE_URL" "Supabase project URL"
set_secret "SUPABASE_SERVICE_ROLE_KEY" "Server-only Supabase service role key"
set_secret "ADMIN_PASSWORD" "Host sign-in password"
set_secret "SESSION_SECRET" "Shared random signing secret (at least 32 characters)"

# 5. Grant Secret Manager Access to Cloud Run Service Account
echo -e "\n\033[1;33m[STEP 3/5] Granting Cloud Run service account permissions to read secrets...\033[0m"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format="value(projectNumber)")
COMPUTE_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

echo "  Granting 'roles/secretmanager.secretAccessor' to $COMPUTE_SA..."
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:$COMPUTE_SA" \
    --role="roles/secretmanager.secretAccessor" \
    --condition=None 2>/dev/null || true

# The SQL migration must be applied before starting the updated service.
echo "Apply supabase/migrations/202610070001_reliable_game_state.sql in Supabase before deploying."

# 6. Deploy Container to Cloud Run
echo -e "\n\033[1;33m[STEP 4/5] Building and Deploying to Google Cloud Run...\033[0m"
echo "  This compiles the Next.js container using Cloud Build and mounts Secret Manager secrets."

gcloud run deploy "$SERVICE_NAME" \
    --source . \
    --region "$REGION" \
    --platform managed \
    --allow-unauthenticated \
    --cpu=2 \
    --memory=2Gi \
    --concurrency=100 \
    --min-instances=1 \
    --max-instances=5 \
    --timeout=60s \
    --set-secrets="LOGIN_URL=LOGIN_URL:latest,SUPABASE_URL=SUPABASE_URL:latest,SUPABASE_SERVICE_ROLE_KEY=SUPABASE_SERVICE_ROLE_KEY:latest,ADMIN_PASSWORD=ADMIN_PASSWORD:latest,SESSION_SECRET=SESSION_SECRET:latest" \
    --project="$PROJECT_ID"

# 7. Retrieve Deployed URL
echo -e "\n\033[1;32m[STEP 5/5] Deployment Successful! 🎉\033[0m"
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" --platform managed --region "$REGION" --project="$PROJECT_ID" --format="value(status.url)")

echo -e "\n\033[1;36m==========================================================\033[0m"
echo -e "\033[1;32mService URL: $SERVICE_URL\033[0m"
echo -e "\033[1;32mAdmin Panel: $SERVICE_URL/admin\033[0m"
echo -e "\033[1;36m==========================================================\033[0m"

CURRENT_LOGIN_SECRET=$(gcloud secrets versions access latest --secret="LOGIN_URL" --project="$PROJECT_ID" 2>/dev/null || true)
if [ "$CURRENT_LOGIN_SECRET" = "placeholder" ] || [ -z "$CURRENT_LOGIN_SECRET" ] || [ "$CURRENT_LOGIN_SECRET" = "https://your-game-domain.com" ]; then
    read -p "Would you like to set '$SERVICE_URL' as the LOGIN_URL for printed slips in Secret Manager? (Y/n): " update_slip_url
    if [[ ! "$update_slip_url" =~ ^[Nn]$ ]]; then
        printf '%s' "$SERVICE_URL" | gcloud secrets versions add LOGIN_URL --data-file=- --project="$PROJECT_ID"
        echo -e "  \033[1;32m[OK] Updated LOGIN_URL secret to: $SERVICE_URL\033[0m"
        echo -e "  \033[1;36m(Cloud Run will automatically print this URL on all generated team slips)\033[0m"
    fi
fi

echo -e "\n\033[1;32mDone!\033[0m"

