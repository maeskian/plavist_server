#!/usr/bin/env bash
# Validate ~/plavist_server/.env on EC2 without requiring Node on the host.
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
ENV_FILE="${APP_DIR}/.env"

errors=()
warnings=()

if [ ! -f "$ENV_FILE" ]; then
  echo "[validate-env] FAILED: missing $ENV_FILE"
  exit 1
fi

# shellcheck disable=SC1090
set -a
source "$ENV_FILE"
set +a

require_var() {
  local name="$1"
  local val="${!name:-}"
  if [ -z "${val// }" ]; then
    errors+=("$name is missing or empty")
  fi
}

require_var MONGODB_URI
require_var JWT_SECRET
require_var PORT

if [ "${PORT:-}" != "8001" ]; then
  warnings+=("PORT=${PORT:-?} — nginx/Docker expect 8001")
fi

key_id="${RAZORPAY_KEY_ID:-}"
if [ -z "$key_id" ]; then
  warnings+=("RAZORPAY_KEY_ID is not set (payments will fail)")
elif [[ "$key_id" == rzp_test_* ]]; then
  errors+=("RAZORPAY_KEY_ID is rzp_test_* — use rzp_live_* on production EC2")
elif [[ "$key_id" != rzp_live_* ]]; then
  errors+=("RAZORPAY_KEY_ID must start with rzp_live_ on production EC2")
fi

if [ -z "${RAZORPAY_KEY_SECRET:-}" ]; then
  errors+=("RAZORPAY_KEY_SECRET is required on production")
fi

gcp_key="${APP_DIR}/gcp/plavist-backend-runner-key.json"
if [ ! -f "$gcp_key" ]; then
  errors+=("Missing $gcp_key — run deploy or scripts/ensure-gcp-key.sh")
fi

webhook="${RAZORPAY_WEBHOOK_SECRET:-}"
if [[ "$webhook" == \"*\" || "$webhook" == \'*\' ]]; then
  warnings+=("RAZORPAY_WEBHOOK_SECRET has extra quotes — remove them in .env")
fi

if [ "${#warnings[@]}" -gt 0 ]; then
  echo "[validate-env] Warnings:"
  printf '  - %s\n' "${warnings[@]}"
fi

if [ "${#errors[@]}" -gt 0 ]; then
  echo "[validate-env] FAILED — fix .env before restarting Docker:"
  printf '  - %s\n' "${errors[@]}"
  exit 1
fi

echo "[validate-env] OK (host check, PORT=${PORT})"
