set -euo pipefail
zip=$(find "$AGENT_DOWNLOADS" -name Ardia.zip -type f | sed -n 1p)
[ -n "$zip" ]
for app in "" "$zip" "" "$zip"; do APP_ZIP="$app" bash wake-probe/dock.sh || echo "CHECK FAILED $?"; done
