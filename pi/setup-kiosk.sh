#!/usr/bin/env bash
# Turn a Raspberry Pi into a Webgentz terrarium: at login it opens the display
# page full screen and keeps it open. Run it on the Pi (Raspberry Pi OS with
# the desktop, Bookworm or newer), as your normal user:
#
#   bash setup-kiosk.sh "http://ians-mac.local:8765/?display&token=YOUR_VIEW_TOKEN"
#   bash setup-kiosk.sh --uninstall
#
# Add &theme=aquarium to the address for the fish tank. See docs/TERRARIUM.md.
# Untested on real hardware so far: tell us what breaks.
set -euo pipefail

AUTOSTART="$HOME/.config/labwc/autostart"
LAUNCHER="$HOME/.local/bin/webgentz-kiosk"
MARK="# webgentz-kiosk"

if [[ "${1:-}" == "--uninstall" ]]; then
  [[ -f "$AUTOSTART" ]] && sed -i "/$MARK/d" "$AUTOSTART"
  rm -f "$LAUNCHER"
  echo "Removed. The Pi will boot to the normal desktop."
  exit 0
fi

URL="${1:-}"
if [[ -z "$URL" ]]; then
  echo "Usage: bash setup-kiosk.sh \"http://<your-mac>.local:8765/?display&token=<view token>\"" >&2
  exit 1
fi
if [[ "$URL" != *display* && "$URL" != *terrarium* ]]; then
  echo "The address should include ?display (the page made for a screen in a room)." >&2
  exit 1
fi

BROWSER="$(command -v chromium || command -v chromium-browser || true)"
if [[ -z "$BROWSER" ]]; then
  echo "Chromium is not installed. Run: sudo apt install chromium" >&2
  exit 1
fi

mkdir -p "$(dirname "$LAUNCHER")" "$(dirname "$AUTOSTART")"
# The launcher waits for the server, then keeps Chromium open: if it closes or
# crashes it starts again after a few seconds.
cat > "$LAUNCHER" <<LAUNCH
#!/usr/bin/env bash
URL='${URL//\'/\'\\\'\'}'
BASE="\${URL%%\?*}"
until curl -fsS -o /dev/null --max-time 3 "\$BASE"; do sleep 5; done
while true; do
  "$BROWSER" --kiosk --noerrdialogs --disable-infobars --no-first-run \\
    --disable-session-crashed-bubble --autoplay-policy=no-user-gesture-required \\
    --check-for-update-interval=31536000 --start-maximized "\$URL"
  sleep 5
done
LAUNCH
chmod +x "$LAUNCHER"

touch "$AUTOSTART"
sed -i "/$MARK/d" "$AUTOSTART"
echo "$LAUNCHER & $MARK" >> "$AUTOSTART"

# Keep the screen on. raspi-config's 1 means "blanking off".
if command -v raspi-config >/dev/null; then
  sudo raspi-config nonint do_blanking 1 || echo "Could not turn off screen blanking; do it in raspi-config > Display."
fi

echo "Done. Reboot (sudo reboot) and the Pi will open:"
echo "  $URL"
echo "To undo: bash setup-kiosk.sh --uninstall"
