#!/usr/bin/env bash
# Usage: bash deploy-gcp.sh [PROJECT_ID] [REGION] [SERVICE_NAME] [RUNTIME_SA] [BUILD_SA]
# Run only between games. This script never grants IAM roles automatically.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
PROJECT_ID="${1:-}"
REGION="${2:-us-central1}"
SERVICE_NAME="${3:-imposter-game}"
RUNTIME_SA="${4:-${RUNTIME_SERVICE_ACCOUNT:-}}"
BUILD_SA="${5:-${BUILD_SERVICE_ACCOUNT:-}}"
STAGE="preflight"
trap 'echo "[ERROR] Deployment stopped during $STAGE. Fix the error above before retrying." >&2' ERR
fail() { echo "[ERROR] $*" >&2; exit 1; }
command -v gcloud >/dev/null || fail "Install the Google Cloud CLI and run gcloud auth login."
command -v curl >/dev/null || fail "curl is required to verify the deployed service."
[[ -f Dockerfile && -f package-lock.json ]] || fail "Run the checked-in deployment script from this project."

if [[ -z "$PROJECT_ID" ]]; then
    PROJECT_ID="$(gcloud config get-value project)"
    [[ -n "$PROJECT_ID" && "$PROJECT_ID" != '(unset)' ]] || fail "Pass your Google Cloud project ID as the first argument."
fi
[[ "$SERVICE_NAME" =~ ^[a-z]([a-z0-9-]*[a-z0-9])?$ && ${#SERVICE_NAME} -le 49 ]] || fail "Use a valid Cloud Run service name (1–49 lowercase letters, numbers, hyphens)."
echo "Deploying $SERVICE_NAME in $PROJECT_ID / $REGION from $SCRIPT_DIR"
echo "Apply the Supabase schema/migration first. Deploy between games; do not rotate SESSION_SECRET during an event."

STAGE="API setup"
gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project="$PROJECT_ID" --quiet
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
[[ "$PROJECT_NUMBER" =~ ^[0-9]+$ ]] || fail "Could not determine the project number."
if [[ -z "$RUNTIME_SA" ]]; then
    RUNTIME_SA="$(gcloud run services list --region="$REGION" --platform=managed --project="$PROJECT_ID" --filter="metadata.name=$SERVICE_NAME" --format='value(spec.template.spec.serviceAccountName)')"
    RUNTIME_SA="${RUNTIME_SA:-${PROJECT_NUMBER}-compute@developer.gserviceaccount.com}"
fi
if [[ -z "$BUILD_SA" ]]; then
    BUILD_SA="$(gcloud builds get-default-service-account --region="$REGION" --project="$PROJECT_ID")"
    BUILD_SA="${BUILD_SA##*/}"
fi
[[ "$RUNTIME_SA" == *@* && "$RUNTIME_SA" != *[[:space:]]* ]] || fail "Invalid runtime service account. Pass its email as argument 4."
[[ "$BUILD_SA" == *@* && "$BUILD_SA" != *[[:space:]]* ]] || fail "Could not determine the build service account. Pass its email as argument 5."
echo "Runtime service account: $RUNTIME_SA"
echo "Build service account: $BUILD_SA"

STAGE="service account and build IAM preflight"
check_account() {
    local disabled
    disabled="$(gcloud iam service-accounts describe "$1" --project="$PROJECT_ID" --format='value(disabled)')"
    [[ "$disabled" != 'True' && "$disabled" != 'true' ]] || fail "Service account $1 is disabled. Have your administrator re-enable it."
}
check_account "$RUNTIME_SA"
# The legacy Cloud Build account is Google-managed and cannot be described via IAM.
[[ "$BUILD_SA" =~ ^[0-9]+@cloudbuild\.gserviceaccount\.com$ ]] || check_account "$BUILD_SA"
BUILD_ROLES="$(gcloud projects get-iam-policy "$PROJECT_ID" --flatten='bindings[].members' --filter="bindings.members=serviceAccount:$BUILD_SA" --format='value(bindings.role)')"
if [[ "$BUILD_ROLES" != *'roles/run.builder'* && "$BUILD_ROLES" != *'roles/owner'* && "$BUILD_ROLES" != *'roles/editor'* && "$BUILD_ROLES" != *'roles/cloudbuild.builds.builder'* ]]; then
    fail "Build service account needs roles/run.builder. Ask a project IAM administrator to run:
gcloud projects add-iam-policy-binding '$PROJECT_ID' --member='serviceAccount:$BUILD_SA' --role='roles/run.builder'
If your organization grants equivalent inherited/custom permissions, have the administrator add this explicit supported role for source deployment. Allow a few minutes for IAM propagation."
fi

STAGE="Secret Manager setup"
SECRET_NAMES="$(gcloud secrets list --project="$PROJECT_ID" --format='value(name)')"
has_secret() {
    local name
    while IFS= read -r name; do [[ "${name##*/}" != "$1" ]] || return 0; done <<< "$SECRET_NAMES"
    return 1
}
create_secret() {
    local name="$1" value=''
    if has_secret "$name"; then echo "Preserving existing $name."; return; fi
    [[ -t 0 ]] || fail "Missing $name. Create it in Secret Manager before a noninteractive deployment."
    read -r -s -p "Enter $name (input hidden): " value
    echo
    [[ -n "$value" ]] || fail "$name cannot be empty."
    [[ "$name" != 'SESSION_SECRET' || ${#value} -ge 32 ]] || fail "SESSION_SECRET must contain at least 32 characters."
    printf '%s' "$value" | gcloud secrets create "$name" --data-file=- --replication-policy=automatic --project="$PROJECT_ID" --quiet
    SECRET_NAMES="${SECRET_NAMES}"$'\n'"$name"
    unset value
}
for name in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY ADMIN_PASSWORD SESSION_SECRET; do create_secret "$name"; done
# No domain is assumed. Without LOGIN_URL the app uses the public request host.
if ! has_secret LOGIN_URL && [[ -t 0 ]]; then
    read -r -p 'Optional public player URL (https://your-domain, blank = deployed host): ' login_url
    if [[ -n "$login_url" ]]; then
        [[ "$login_url" =~ ^https?:// && ! "$login_url" =~ /admin/?$ ]] || fail "LOGIN_URL must be the public player URL, not /admin."
        printf '%s' "$login_url" | gcloud secrets create LOGIN_URL --data-file=- --replication-policy=automatic --project="$PROJECT_ID" --quiet
        SECRET_NAMES="${SECRET_NAMES}"$'\n''LOGIN_URL'
    fi
fi
SECRET_MOUNTS=''
for name in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY ADMIN_PASSWORD SESSION_SECRET LOGIN_URL; do
    has_secret "$name" || continue
    version="$(gcloud secrets versions list "$name" --project="$PROJECT_ID" --filter='state=ENABLED' --sort-by='~createTime' --limit=1 --format='value(name)')"
    version="${version##*/}"
    [[ "$version" =~ ^[0-9]+$ ]] || fail "$name has no enabled numeric secret version. Add/enable a version before deploying."
    SECRET_MOUNTS="${SECRET_MOUNTS:+${SECRET_MOUNTS},}${name}=${name}:${version}"
done
echo 'Secrets are pinned to enabled numeric versions for this revision.'
echo "Runtime identity needs roles/secretmanager.secretAccessor on each mounted secret. If deployment denies secret access, have an administrator run for each secret:"
echo "gcloud secrets add-iam-policy-binding SECRET_NAME --project='$PROJECT_ID' --member='serviceAccount:$RUNTIME_SA' --role='roles/secretmanager.secretAccessor'"

STAGE="Cloud Build / Cloud Run deployment"
gcloud run deploy "$SERVICE_NAME" \
    --source "$SCRIPT_DIR" \
    --region "$REGION" \
    --platform managed \
    --project "$PROJECT_ID" \
    --service-account "$RUNTIME_SA" \
    --build-service-account "projects/$PROJECT_ID/serviceAccounts/$BUILD_SA" \
    --clear-base-image \
    --command= --args= --port=8080 \
    --allow-unauthenticated \
    --cpu=2 --memory=2Gi --concurrency=100 \
    --min-instances=1 --max-instances=5 --timeout=60s \
    --set-secrets="$SECRET_MOUNTS" \
    --remove-env-vars=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,ADMIN_PASSWORD,SESSION_SECRET,LOGIN_URL,GAME_STORAGE,GAME_DATA_FILE,NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY,NEXT_PUBLIC_LOGIN_URL \
    --quiet

STAGE="live readiness verification"
SERVICE_URL="$(gcloud run services describe "$SERVICE_NAME" --platform=managed --region="$REGION" --project="$PROJECT_ID" --format='value(status.url)')"
[[ "$SERVICE_URL" == https://* ]] || fail "Cloud Run did not return a public HTTPS service URL."
health="$(curl --fail --silent --show-error --retry 3 --retry-delay 2 --connect-timeout 10 --max-time 30 "$SERVICE_URL/api/health")"
[[ "$health" =~ \"status\"[[:space:]]*:[[:space:]]*\"ready\" ]] || fail "/api/health did not report ready. Check the hosting troubleshooting guide and Cloud Run logs."
game="$(curl --fail --silent --show-error --retry 3 --retry-delay 2 --connect-timeout 10 --max-time 30 "$SERVICE_URL/api/game?audience=display")"
[[ "$game" =~ \"state\"[[:space:]]*: && "$game" =~ \"version\"[[:space:]]*: ]] || fail "The public game API did not return a game snapshot."
echo "Deployment passed readiness checks: $SERVICE_URL"
echo "Host: $SERVICE_URL/admin    Display: $SERVICE_URL/display"
echo 'Changing a secret requires rerunning this script to deploy a new revision. Existing instances do not reload environment secrets.'
echo 'Complete the phone, QR, clue, vote and recovery rehearsal before admitting students.'
