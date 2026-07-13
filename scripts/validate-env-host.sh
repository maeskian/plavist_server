#!/usr/bin/env bash
# Validate production env on EC2 (reads .env.ec2 via .env symlink).
# Does NOT source the file — values with spaces/special chars stay safe.
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
ENV_FILE="${APP_DIR}/.env"

errors=()
warnings=()

if [ ! -f "$ENV_FILE" ]; then
  echo "[validate-env] FAILED: missing $ENV_FILE (symlink to .env.ec2)"
  exit 1
fi

# Load KEY=VALUE lines without executing them as shell
while IFS= read -r line || [ -n "$line" ]; do
  # skip blank / comments
  case "$line" in
    "" | \#*) continue ;;
  esac
  # only KEY=VALUE
  if [[ "$line" != *=* ]]; then
    continue
  fi
  key="${line%%=*}"
  val="${line#*=}"
  # strip surrounding quotes
  if [[ "$val" == \"*\" && "$val" == *\" ]]; then
    val="${val:1:${#val}-2}"
  elif [[ "$val" == \'*\' && "$val" == *\' ]]; then
    val="${val:1:${#val}-2}"
  fi
  # export for later checks
  printf -v "$key" '%s' "$val"
  export "$key"
done < "$ENV_FILE"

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
require_var GCP_PROJECT_ID
require_var GCP_LOCATION

if [ "${PORT:-}" != "8001" ]; then
  warnings+=("PORT=${PORT:-?} — nginx/Docker expect 8001")
fi

if [ "${NODE_ENV:-}" = "productioon" ]; then
  errors+=("NODE_ENV typo: productioon → set NODE_ENV=production in .env.ec2")
fi

if [ -z "${REDIS_URL:-}" ] && [ -z "${REDIS_HOST:-}" ]; then
  errors+=("Set REDIS_HOST=redis (same EC2) or REDIS_URL (external)")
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
  errors+=("Missing $gcp_key — GitHub secret GCP_SERVICE_ACCOUNT_JSON must be set")
fi

webhook="${RAZORPAY_WEBHOOK_SECRET:-}"
if [[ "$webhook" == \"*\" || "$webhook" == \'*\' ]]; then
  warnings+=("RAZORPAY_WEBHOOK_SECRET has extra quotes — remove them in .env.ec2")
fi

if [ "${#warnings[@]}" -gt 0 ]; then
  echo "[validate-env] Warnings:"
  printf '  - %s\n' "${warnings[@]}"
fi

if [ "${#errors[@]}" -gt 0 ]; then
  echo "[validate-env] FAILED — fix .env.ec2 before restarting Docker:"
  printf '  - %s\n' "${errors[@]}"
  exit 1
fi

echo "[validate-env] OK (PORT=${PORT}, GCP=${GCP_PROJECT_ID}/${GCP_LOCATION}, Redis=${REDIS_HOST:-url})"
