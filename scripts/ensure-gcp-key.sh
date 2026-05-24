#!/usr/bin/env bash
# Run on EC2 before docker compose up. Fails fast if the GCP key is missing or a directory.
set -euo pipefail

KEY_PATH="gcp/plavist-backend-runner-key.json"

if [ -d "$KEY_PATH" ]; then
  echo "ERROR: $KEY_PATH is a directory (Docker bug from an old bad mount)."
  echo "Fix:"
  echo "  sudo rm -rf $KEY_PATH"
  echo "  # then scp the real JSON file from your Mac into gcp/"
  exit 1
fi

if [ ! -f "$KEY_PATH" ]; then
  echo "ERROR: $KEY_PATH not found."
  echo "Fix (pick one):"
  echo "  A) GitHub → Settings → Secrets → add GCP_SERVICE_ACCOUNT_JSON (full JSON file contents)"
  echo "  B) From Mac: scp plavist-backend-runner-key.json ubuntu@EC2:~/plavist_server/gcp/"
  exit 1
fi

if ! head -1 "$KEY_PATH" | grep -q '{'; then
  echo "ERROR: $KEY_PATH does not look like JSON."
  exit 1
fi

sudo chown 1001:1001 "$KEY_PATH"
sudo chmod 400 "$KEY_PATH"
echo "OK: GCP key is a valid file at $KEY_PATH"
