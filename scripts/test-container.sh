#!/usr/bin/env bash
# Smoke-test the actual standalone Linux image without credentials or a database.
# Usage: bash scripts/test-container.sh [IMAGE_TAG]
set -euo pipefail

IMAGE_TAG="${1:-imposter-game:ci}"
CONTAINER_ID=''
CONTAINER_NAME=''
SMOKE_DIR=''
fail() { echo "[FAIL] $*" >&2; exit 1; }
cleanup() {
    local result=$?
    trap - EXIT
    if [[ -n "$CONTAINER_NAME" ]]; then
        if [[ "$result" != 0 ]]; then docker logs "$CONTAINER_NAME" >&2 || true; fi
        docker rm --force "$CONTAINER_NAME" >/dev/null 2>&1 || true
    fi
    if [[ -n "$SMOKE_DIR" ]]; then rm -rf -- "$SMOKE_DIR"; fi
    exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for command in docker curl grep; do command -v "$command" >/dev/null || fail "$command is required."; done
docker info >/dev/null 2>&1 || fail 'A running Docker daemon is required. No container smoke test was performed.'
SMOKE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/imposter-container-smoke.XXXXXX")"
CONTAINER_NAME="imposter-smoke-${SMOKE_DIR##*/}"

# Clear every credential source explicitly. /api/health rejects this configuration
# before constructing a Supabase client. The other requests below are pages,
# bundled files and locally generated QR SVGs; none reads/writes a game database.
CONTAINER_ID="$(docker run --detach --name "$CONTAINER_NAME" --publish 127.0.0.1::8080 \
    --env K_SERVICE=imposter-container-ci-fixture \
    --env NODE_ENV=production --env PORT=8080 --env HOSTNAME=0.0.0.0 \
    --env SUPABASE_URL= --env NEXT_PUBLIC_SUPABASE_URL= \
    --env SUPABASE_SERVICE_ROLE_KEY= --env ADMIN_PASSWORD= --env SESSION_SECRET= \
    --env GAME_STORAGE= --env LOGIN_URL= \
    "$IMAGE_TAG")"
[[ -n "$CONTAINER_ID" ]] || fail 'Docker did not return a container ID.'
UID_VALUE="$(docker exec "$CONTAINER_ID" id -u)"
[[ "$UID_VALUE" =~ ^[0-9]+$ && "$UID_VALUE" != 0 ]] || fail 'The deployed image must run as a non-root user.'
PUBLISHED_PORT="$(docker port "$CONTAINER_ID" 8080/tcp)"
[[ "$PUBLISHED_PORT" =~ ^127\.0\.0\.1:[0-9]+$ ]] || fail 'Expected one randomly assigned loopback port for container port 8080.'
BASE_URL="http://$PUBLISHED_PORT"

# An intentional missing-configuration 503 proves that Node bound the requested
# port and the real health route ran, rather than crashing during startup.
HEALTH_STATUS='000'
for attempt in {1..60}; do
    HEALTH_STATUS="$(curl --silent --connect-timeout 2 --max-time 3 \
        --output "$SMOKE_DIR/health.json" --write-out '%{http_code}' "$BASE_URL/api/health")" || HEALTH_STATUS='000'
    [[ "$HEALTH_STATUS" == '000' ]] || break
    [[ "$(docker inspect --format '{{.State.Running}}' "$CONTAINER_ID")" == 'true' ]] || fail 'The standalone server exited before binding its port.'
    sleep 1
done
[[ "$HEALTH_STATUS" == 503 ]] || fail "Expected safe configuration HTTP 503, received $HEALTH_STATUS."
grep -Eq '"status"[[:space:]]*:[[:space:]]*"not_ready"' "$SMOKE_DIR/health.json" || fail 'Health response did not report not_ready.'
for code in SUPABASE_URL_MISSING SUPABASE_SERVER_KEY_MISSING ADMIN_PASSWORD_MISSING SESSION_SECRET_INVALID; do
    grep -Fq "\"$code\"" "$SMOKE_DIR/health.json" || fail "Health response did not include safe issue $code."
done

for route in / /admin /display /participants; do
    name="${route//\//_}"
    HTTP_STATUS="$(curl --silent --show-error --connect-timeout 5 --max-time 15 \
        --output "$SMOKE_DIR/page${name}.html" --write-out '%{http_code}' "$BASE_URL$route")"
    [[ "$HTTP_STATUS" == 200 ]] || fail "Page $route returned HTTP $HTTP_STATUS."
done
INDEX_HTML="$SMOKE_DIR/page_.html"
FONT_PATHS="$(grep -oE '/_next/static/[^"[:space:]]+[.]woff2' "$INDEX_HTML")" || fail 'The built HTML does not reference a bundled font.'
FONT_PATH="${FONT_PATHS%%$'\n'*}"
curl --fail --silent --show-error --max-time 15 "$BASE_URL$FONT_PATH" --output "$SMOKE_DIR/font.woff2"
[[ "$(head -c 4 "$SMOKE_DIR/font.woff2")" == 'wOF2' ]] || fail 'The bundled font route did not return a WOFF2 file.'
CSS_PATHS="$(grep -oE '/_next/static/[^"[:space:]]+[.]css' "$INDEX_HTML")" || fail 'The built HTML does not reference bundled CSS.'
CSS_PATH="${CSS_PATHS%%$'\n'*}"
curl --fail --silent --show-error --max-time 15 "$BASE_URL$CSS_PATH" --output "$SMOKE_DIR/styles.css"
[[ -s "$SMOKE_DIR/styles.css" ]] || fail 'The CSS asset is empty.'
curl --fail --silent --show-error --max-time 15 "$BASE_URL/file.svg" --output "$SMOKE_DIR/public.svg"
grep -Fq '<svg' "$SMOKE_DIR/public.svg" || fail 'The copied public SVG is not served correctly.'

curl --fail --silent --show-error --max-time 15 --dump-header "$SMOKE_DIR/qr.headers" \
    "$BASE_URL/api/qr?url=https%3A%2F%2Fgame.example.org&download=1" --output "$SMOKE_DIR/qr.svg"
grep -Fq '<svg' "$SMOKE_DIR/qr.svg" || fail 'The custom-domain QR route did not return SVG.'
grep -Fiq 'content-type: image/svg+xml' "$SMOKE_DIR/qr.headers" || fail 'QR response has the wrong content type.'
grep -Fiq 'attachment; filename="imposter-game-qr.svg"' "$SMOKE_DIR/qr.headers" || fail 'QR download filename is missing.'

echo "Container smoke passed: non-root standalone server, safe readiness, four pages, bundled font/CSS, public asset and QR export ($IMAGE_TAG)."
echo 'No database credentials, Supabase calls or live cloud services were used.'
