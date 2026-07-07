#!/usr/bin/env bash
# Weekly disk maintenance for Plavist EC2. Install via cron:
#   0 3 * * 0 /home/ubuntu/plavist_server/scripts/ec2-disk-maintenance.sh >> /var/log/plavist-disk-maintenance.log 2>&1

set -euo pipefail

echo "=== Disk maintenance $(date -Is) ==="
df -h /

docker image prune -a -f --filter "until=168h" 2>/dev/null || true
docker builder prune -a -f --filter "until=168h" 2>/dev/null || true
docker container prune -f 2>/dev/null || true

sudo journalctl --vacuum-size=200M 2>/dev/null || true
sudo apt-get clean 2>/dev/null || true

if [ -d /home/ubuntu/plavist_server/.git ]; then
  git -C /home/ubuntu/plavist_server gc --prune=now 2>/dev/null || true
fi

FREE_MB="$(df -m / | awk 'NR==2 {print $4}')"
echo "Free after maintenance: ${FREE_MB}MB"
df -h /

if [ "$FREE_MB" -lt 500 ]; then
  echo "WARNING: disk still low (${FREE_MB}MB). Consider resizing the EBS volume."
fi
