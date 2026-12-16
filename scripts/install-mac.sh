#!/bin/bash
# Installs HQ as a Mac app: builds it, then runs it in the background at every login on
# http://localhost:3000 (this Mac only). Re-run after `git pull` to rebuild and restart.
set -euo pipefail

WEB="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.github.hq-web"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/hq-web.log"
NODE="$(command -v node || true)"

if [ -z "$NODE" ]; then
  echo "Node.js isn't installed. Install it from https://nodejs.org (LTS) or with 'brew install node', then re-run." >&2
  exit 1
fi

cd "$WEB"
echo "→ installing packages"
npm install --no-audit --no-fund
echo "→ building"
npm run build

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$NODE</string><string>$WEB/scripts/local.mjs</string></array>
  <key>WorkingDirectory</key><string>$WEB</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$(dirname "$NODE"):/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
for _ in $(seq 1 20); do
  sleep 1
  if curl -fsS -o /dev/null http://localhost:3000/; then
    echo "✓ HQ is running at http://localhost:3000"
    echo "  Safari → open it → File → Add to Dock… (once) to get the HQ app icon."
    exit 0
  fi
done
echo "HQ didn't answer within 20 seconds. The last lines of its log ($LOG):" >&2
tail -n 20 "$LOG" >&2 || true
exit 1
