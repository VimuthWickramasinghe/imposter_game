# Google Cloud Deployment & Secret Manager Guide

This guide explains how to host the **Imposter Game** on **Google Cloud Run** with secure secrets managed via **Google Cloud Secret Manager**.

---

## 🎯 Architecture Overview

- **Host Service**: Google Cloud Run (Serverless container autoscaling from 0 to N).
- **Secrets Management**: Google Cloud Secret Manager.
- **Printed Slips Login URL**: Managed strictly via Secret Manager / `.env` (no manual UI input needed).
- **Next.js Engine**: Standalone container with dynamic runtime config (`/api/config`), ensuring secrets mounted by Cloud Run take effect immediately.

---

## 🔑 Secret Names in Google Cloud Secret Manager

| Secret Name | Description | Example Value |
|---|---|---|
| `LOGIN_URL` | Game login portal URL printed on team slips | `https://imposter-game-xyz-uc.a.run.app` or `https://game.yourdomain.com` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | `https://abcdefghijkl.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key | `sbp_...` |

---

## 🚀 Option 1: Automated Script (Recommended)

### On Windows (PowerShell):
```powershell
.\deploy-gcp.ps1
```
Or specify parameters directly:
```powershell
.\deploy-gcp.ps1 -ProjectId "your-gcp-project-id" -Region "us-central1" -ServiceName "imposter-game"
```

### On Google Cloud Shell / Linux / macOS (Bash):
```bash
chmod +x deploy-gcp.sh
./deploy-gcp.sh "your-gcp-project-id" "us-central1" "imposter-game"
```

The script will automatically:
1. Verify `gcloud` CLI.
2. Enable required GCP APIs (`run`, `secretmanager`, `cloudbuild`, `artifactregistry`).
3. Prompt for and create/update secrets in Secret Manager.
4. Grant the Cloud Run Service Account the `secretmanager.secretAccessor` IAM role.
5. Build and deploy the Docker container to Cloud Run mounting all secrets.
6. Print your public Service URL and Admin URL (`/admin`).
7. Optionally update the `LOGIN_URL` secret with your newly deployed Cloud Run URL!

---

## 🛠️ Option 2: Step-by-Step Manual Deployment

If you prefer running commands manually:

### 1. Authenticate and Set Project
```bash
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
```

### 2. Enable Required APIs
```bash
gcloud services enable \
  run.googleapis.com \
  secretmanager.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com
```

### 3. Create Secrets in Secret Manager
```bash
# 1. Login URL for tickets
echo -n "https://your-game-domain.com" | gcloud secrets create LOGIN_URL \
  --data-file=- \
  --replication-policy="automatic"

# 2. Supabase URL
echo -n "https://your-project.supabase.co" | gcloud secrets create NEXT_PUBLIC_SUPABASE_URL \
  --data-file=- \
  --replication-policy="automatic"

# 3. Supabase Publishable Key
echo -n "your-supabase-publishable-key" | gcloud secrets create NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
  --data-file=- \
  --replication-policy="automatic"
```

### 4. Grant Cloud Run Access to Secret Manager
Cloud Run uses your project's Compute Engine service account by default:
```bash
# Get your project number
PROJECT_NUMBER=$(gcloud projects describe YOUR_PROJECT_ID --format="value(projectNumber)")

# Grant Secret Manager Secret Accessor role
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

### 5. Deploy to Google Cloud Run
Deploy the application and mount Secret Manager secrets as environment variables:
```bash
gcloud run deploy imposter-game \
  --source . \
  --region us-central1 \
  --platform managed \
  --allow-unauthenticated \
  --set-secrets="LOGIN_URL=LOGIN_URL:latest,NEXT_PUBLIC_LOGIN_URL=LOGIN_URL:latest,NEXT_PUBLIC_SUPABASE_URL=NEXT_PUBLIC_SUPABASE_URL:latest,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:latest"
```

---

## 🔄 How to Update the Login URL Later

Whenever you change your domain or get a new Cloud Run URL, update the `LOGIN_URL` secret directly without rebuilding your Docker container:

```bash
echo -n "https://new-domain.com" | gcloud secrets versions add LOGIN_URL --data-file=-
```

Because Cloud Run references `LOGIN_URL:latest`, restarts or new instances will automatically fetch the new URL. The Admin panel queries `/api/config` at runtime, so newly generated PDF slips will immediately display the updated URL.

