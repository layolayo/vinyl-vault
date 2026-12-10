#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE_HOST="${DEPLOY_HOST:?Set DEPLOY_HOST (e.g. DEPLOY_HOST=myserver ./scripts/deploy.sh)}"
REMOTE_DIR="${DEPLOY_DIR:-/opt/vinyl-vault}"

echo "==> Building React PWA frontend..."
cd "$ROOT_DIR/frontend"
npm run build

echo "==> Building Go backend binary (linux/amd64)..."
cd "$ROOT_DIR/backend"
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o "$ROOT_DIR/vinyl-vault-server" .

echo "==> Uploading binary and static assets to $REMOTE_HOST:$REMOTE_DIR..."
ssh "$REMOTE_HOST" "mkdir -p $REMOTE_DIR/static"
scp "$ROOT_DIR/vinyl-vault-server" "$REMOTE_HOST:$REMOTE_DIR/vinyl-vault-server.tmp"
rsync -az --delete "$ROOT_DIR/frontend/dist/" "$REMOTE_HOST:$REMOTE_DIR/static/"

echo "==> Restarting vinyl-vault-server on $REMOTE_HOST..."
ssh "$REMOTE_HOST" "
  set -e
  mv $REMOTE_DIR/vinyl-vault-server.tmp $REMOTE_DIR/vinyl-vault-server
  chmod +x $REMOTE_DIR/vinyl-vault-server
  if systemctl is-active --quiet vinyl-vault 2>/dev/null; then
    # Service runs as the deploy user with Restart=always, so killing the process cleanly triggers systemd restart
    PID=\$(systemctl show -p MainPID --value vinyl-vault)
    if [ -n "\$PID" ] && [ "\$PID" != "0" ]; then
      kill "\$PID" || true
      sleep 4
    fi
  else
    if [ -f $REMOTE_DIR/vinyl-vault.pid ]; then
      kill \$(cat $REMOTE_DIR/vinyl-vault.pid) 2>/dev/null || true
      rm -f $REMOTE_DIR/vinyl-vault.pid
      sleep 1
    fi
    cd $REMOTE_DIR
    nohup $REMOTE_DIR/vinyl-vault-server > $REMOTE_DIR/vinyl-vault.log 2>&1 </dev/null &
    echo \$! > $REMOTE_DIR/vinyl-vault.pid
    sleep 2
  fi
  curl -sf http://127.0.0.1:8092/api/health
  echo ''
"
echo "==> Deploy complete!"
