#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/home/ubuntu/plavist_server"
HEALTH_URL="http://127.0.0.1:8001/"
HEALTH_RETRIES=12
HEALTH_SLEEP=5

cd "$APP_DIR"

PREV_COMMIT="$(git rev-parse HEAD)"

rollback() {
  echo "❌ Deployment failed - Rolling back to ${PREV_COMMIT}"
  git reset --hard "$PREV_COMMIT"
  docker compose up -d --build
  echo "✅ Rolled back successfully"
}

wait_for_health() {
  local i=1
  while [ $i -le $HEALTH_RETRIES ]; do
    if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
      echo "✅ Health check passed"
      return 0
    fi
    echo "⏳ Waiting for health check... ($i/$HEALTH_RETRIES)"
    sleep $HEALTH_SLEEP
    i=$((i + 1))
  done
  return 1
}

echo "🔧 Fixing permissions..."
sudo chown -R ubuntu:ubuntu "$APP_DIR"

echo "📥 Pulling latest code..."
git fetch origin main
git reset --hard origin/main

echo "🔑 Setting up GCP key..."
mkdir -p gcp
if [ -n "${GCP_SERVICE_ACCOUNT_JSON:-}" ]; then
  echo "$GCP_SERVICE_ACCOUNT_JSON" > gcp/plavist-backend-runner-key.json
  chmod 644 gcp/plavist-backend-runner-key.json
  echo "✅ GCP key injected"
else
  echo "⚠️  GCP_SERVICE_ACCOUNT_JSON not provided"
fi

echo "🏗️  Building new image..."
docker compose build --no-cache plavist-server

echo "🚀 Starting new container..."
if ! docker compose up -d --no-deps plavist-server; then
  rollback
  exit 1
fi

echo "⏳ Checking if new version is healthy..."
if wait_for_health; then
  docker image prune -f
  echo "🎉 Deployment completed successfully!"
else
  rollback
  if wait_for_health; then
    echo "✅ Rollback successful - old version is running"
  else
    echo "❌ Rollback failed too! Manual intervention required."
    exit 1
  fi
fi