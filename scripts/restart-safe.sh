#!/usr/bin/env bash
# Restart API on EC2 only after .env passes validation (avoids 502 from bad env).
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8001/}"

cd "$APP_DIR"

echo "Backing up .env..."
cp .env ".env.backup.$(date +%Y%m%d_%H%M%S)"

echo "Validating .env for Docker production..."
node scripts/validate-env.mjs --docker

echo "Restarting container (no rebuild unless you pass --build)..."
if [ "${1:-}" = "--build" ]; then
  docker compose up -d --build
else
  docker compose up -d
fi

for i in $(seq 1 15); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    echo "API is up: $HEALTH_URL"
    exit 0
  fi
  echo "Waiting for health ($i/15)..."
  sleep 3
done

echo "Health check failed. Last container logs:"
docker compose logs --tail=80 plavist-server
echo ""
echo "To restore previous .env: ls -lt .env.backup.* | head -1"
exit 1
