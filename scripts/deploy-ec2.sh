#!/usr/bin/env bash
# Safe EC2 deploy: never stop the running app until a new image is built.
# On failure after pull, rolls back git and redeploys the previous commit.
set -euo pipefail

APP_DIR="${APP_DIR:-/home/ubuntu/plavist_server}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8001/}"
HEALTH_RETRIES="${HEALTH_RETRIES:-12}"
HEALTH_SLEEP="${HEALTH_SLEEP:-5}"

cd "$APP_DIR"

PREV_COMMIT="$(git rev-parse HEAD)"

rollback() {
  echo "Deploy failed — rolling back to ${PREV_COMMIT}..."
  git reset --hard "$PREV_COMMIT"
  docker compose up -d --build
}

wait_for_health() {
  local i=1
  while [ "$i" -le "$HEALTH_RETRIES" ]; do
    if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
      echo "Health check OK (${HEALTH_URL})"
      return 0
    fi
    echo "Waiting for API (${i}/${HEALTH_RETRIES})..."
    sleep "$HEALTH_SLEEP"
    i=$((i + 1))
  done
  return 1
}

echo "Fixing ownership (Docker/sudo can leave root-owned files)..."
sudo chown -R ubuntu:ubuntu "$APP_DIR"

echo "Pulling latest code from main..."
git fetch origin main
git reset --hard origin/main

echo "Setting up GCP key..."
mkdir -p gcp
if [ -d gcp/plavist-backend-runner-key.json ]; then
  sudo rm -rf gcp/plavist-backend-runner-key.json
fi
if [ -n "${GCP_SERVICE_ACCOUNT_JSON:-}" ]; then
  printf '%s' "$GCP_SERVICE_ACCOUNT_JSON" > gcp/plavist-backend-runner-key.json
  sudo chown 1001:1001 gcp/plavist-backend-runner-key.json
  sudo chmod 644 gcp/plavist-backend-runner-key.json
  echo "GCP key written from deploy secret."
else
  echo "ERROR: GCP_SERVICE_ACCOUNT_JSON is empty."
  exit 1
fi

bash scripts/ensure-gcp-key.sh

echo "Validating .env on host (no Node required)..."
bash scripts/validate-env-host.sh

echo "Building new image (old container keeps running until build succeeds)..."
docker compose build

echo "Validating env inside built image..."
docker compose run --rm --no-deps plavist-server node scripts/validate-env.mjs --docker

echo "Starting updated container..."
if ! docker compose up -d; then
  rollback
  exit 1
fi

if ! wait_for_health; then
  rollback
  if ! wait_for_health; then
    echo "Rollback completed but health check still failing — manual intervention required."
    exit 1
  fi
  echo "Rolled back to previous version; API is healthy again."
  exit 1
fi

docker image prune -f
echo "Deployment completed successfully."
