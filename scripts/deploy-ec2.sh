#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/home/ubuntu/plavist_server"
HEALTH_URL="http://127.0.0.1:8001/"
HEALTH_RETRIES=12
HEALTH_SLEEP=5
MIN_FREE_MB=400

cd "$APP_DIR"

PREV_COMMIT="$(git rev-parse HEAD)"

disk_free_mb() {
  df -m / | awk 'NR==2 {print $4}'
}

cleanup_docker_artifacts() {
  echo "🧹 Pruning unused Docker images and build cache..."
  docker image prune -a -f --filter "until=24h" 2>/dev/null || true
  docker builder prune -a -f --filter "until=24h" 2>/dev/null || true
}

rollback() {
  echo "❌ Deployment failed - Rolling back to ${PREV_COMMIT}"
  git reset --hard "$PREV_COMMIT"
  ln -sf .env.ec2 .env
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

FREE_MB="$(disk_free_mb)"
echo "💾 Disk free: ${FREE_MB}MB"
if [ "$FREE_MB" -lt "$MIN_FREE_MB" ]; then
  echo "⚠️  Low disk — running emergency cleanup..."
  cleanup_docker_artifacts
  sudo journalctl --vacuum-size=100M 2>/dev/null || true
  sudo apt-get clean 2>/dev/null || true
  git gc --prune=now 2>/dev/null || true
  FREE_MB="$(disk_free_mb)"
  echo "💾 Disk free after cleanup: ${FREE_MB}MB"
  if [ "$FREE_MB" -lt "$MIN_FREE_MB" ]; then
    echo "❌ Not enough disk space (${FREE_MB}MB free, need ${MIN_FREE_MB}MB)."
    exit 1
  fi
fi

echo "🔧 Fixing permissions..."
sudo chown -R ubuntu:ubuntu "$APP_DIR"

echo "📥 Pulling latest code..."
git fetch origin main
git reset --hard origin/main
git gc --prune=now 2>/dev/null || true

echo "🔑 Setting up GCP key (Vertex / live interview)..."
mkdir -p gcp
if [ -n "${GCP_SERVICE_ACCOUNT_JSON:-}" ]; then
  echo "$GCP_SERVICE_ACCOUNT_JSON" > gcp/plavist-backend-runner-key.json
  chmod 644 gcp/plavist-backend-runner-key.json
  echo "✅ GCP key injected from GitHub secret"
else
  echo "⚠️  GCP_SERVICE_ACCOUNT_JSON not provided — using existing key file if present"
fi
bash scripts/ensure-gcp-key.sh

# Host scripts read .env; Docker reads .env.ec2 — keep them the same
ln -sf .env.ec2 .env

echo "🔍 Validating environment..."
bash scripts/validate-env-host.sh

cleanup_docker_artifacts

echo "🏗️  Building image..."
docker compose build plavist-server

echo "🚀 Starting Redis + server..."
if ! docker compose up -d; then
  rollback
  exit 1
fi

echo "⏳ Checking if new version is healthy..."
if wait_for_health; then
  cleanup_docker_artifacts
  echo "💾 Disk free after deploy: $(disk_free_mb)MB"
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
