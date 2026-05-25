#!/usr/bin/env bash
# Restart API on EC2 only after .env passes validation (avoids 502 from bad env).
#
# Usage:
#   bash scripts/restart-safe.sh           # recreate container with new .env
#   bash scripts/restart-safe.sh --full    # docker compose down, then up (full stop)
#   bash scripts/restart-safe.sh --build   # rebuild image + start
#   bash scripts/restart-safe.sh --full --build
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:8001/}"

FULL=false
BUILD=false
for arg in "$@"; do
  case "$arg" in
    --full) FULL=true ;;
    --build) BUILD=true ;;
    *)
      echo "Unknown option: $arg (try --full and/or --build)"
      exit 1
      ;;
  esac
done

cd "$APP_DIR"

echo "Backing up .env..."
cp .env ".env.backup.$(date +%Y%m%d_%H%M%S)"

echo "Validating .env for Docker production..."
bash scripts/validate-env-host.sh

if [ "$FULL" = true ]; then
  echo "Stopping containers completely (docker compose down)..."
  docker compose down
fi

echo "Starting with updated environment..."
if [ "$BUILD" = true ]; then
  docker compose up -d --build --force-recreate
else
  docker compose up -d --force-recreate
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
