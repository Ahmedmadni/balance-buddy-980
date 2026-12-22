#!/usr/bin/env bash
# Disposable emulator, no account login and no real financial data.
# Fail if Android itself is unhealthy OR the app does not expose login UI.
set -euo pipefail
APP="app.lovable.rasd"
APK="${1:-android-apk/app-debug.apk}"
EVIDENCE="android-smoke-evidence"
mkdir -p "$EVIDENCE"

collect_diagnostics() {
  adb devices -l > "$EVIDENCE/adb-devices.txt" 2>&1 || true
  adb shell dumpsys activity activities > "$EVIDENCE/activity.txt" 2>&1 || true
  adb shell dumpsys window > "$EVIDENCE/windows.txt" 2>&1 || true
  adb shell dumpsys webviewupdate > "$EVIDENCE/webview-provider.txt" 2>&1 || true
  adb logcat -d -b crash > "$EVIDENCE/crash-log.txt" 2>&1 || true
  adb logcat -d -b main -b system -t 1200 > "$EVIDENCE/system-log.txt" 2>&1 || true
  adb exec-out screencap -p > "$EVIDENCE/last-screen.png" 2>/dev/null || true
}
trap 'collect_diagnostics' EXIT

adb wait-for-device
ready=""
for attempt in $(seq 1 50); do
  if [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then ready=1; break; fi
  sleep 3
done
if [ -z "$ready" ]; then
  echo "::error::Android emulator OS did not finish booting; this is an infrastructure failure."
  exit 1
fi
adb shell input keyevent KEYCODE_WAKEUP || true
adb shell wm dismiss-keyguard || true
adb shell input keyevent KEYCODE_MENU || true

# Non-streaming installation avoids occasional ADB broken pipes in CI.
for attempt in 1 2 3; do
  if adb install --no-streaming -r "$APK" > "$EVIDENCE/install.txt" 2>&1; then break; fi
  if [ "$attempt" = 3 ]; then
    cat "$EVIDENCE/install.txt"
    echo "::error::APK installation failed; inspect ADB and emulator logs."
    exit 1
  fi
  sleep 5
done
adb shell pm path "$APP" | tee "$EVIDENCE/package-path.txt"
adb shell am start -W -n "$APP/.MainActivity" | tee "$EVIDENCE/launch.txt"

# Confirm Android's OS resolver actually returns an external browser callback
# to our installed activity (no OAuth request; code is a disposable fake).
# The app MUST refuse it without a prior PKCE attempt. We only validate routing.
if ! adb shell am start -W \
    -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE \
    -d "app.lovable.rasd://auth/callback?code=synthetic-ci-no-auth" \
    -p "$APP" > "$EVIDENCE/deep-link-return.txt" 2>&1; then
  cat "$EVIDENCE/deep-link-return.txt"
  echo "::error::Android OS did not route the registered OAuth deep link back to Rasd."
  exit 1
fi
if ! grep -Fq "$APP/.MainActivity" "$EVIDENCE/deep-link-return.txt"; then
  cat "$EVIDENCE/deep-link-return.txt"
  echo "::error::Deep link did not resolve to the Rasd native MainActivity."
  exit 1
fi
echo "PASS: OS deep link resolves to Rasd; no test account or real provider involved."



# Android may paint the hosted button before WebView publishes its AX tree.
# Keep polling fresh XML on the same launch while it hydrates. A cold retry is
# useful on the confirmed connection-error screen, not on a label-free tree.
has_rasd_label() {
  python3 - "$EVIDENCE/portrait-ui.xml" "$APP" "$1" <<'PYAX'
import sys
import xml.etree.ElementTree as ET

path, package, label = sys.argv[1:]
try:
    root = ET.parse(path).getroot()
except (OSError, ET.ParseError):
    sys.exit(1)
sys.exit(not any(
    node.get("package") == package and label in (node.get("text"), node.get("content-desc"))
    for node in root.iter("node")
))
PYAX
}
login_detected=""
login_mode=""
attempt=0
deadline=$((SECONDS + 135))
while [ "$SECONDS" -lt "$deadline" ]; do
  attempt=$((attempt + 1))
  # Never match stale XML, including on an unsuccessful UiAutomator command.
  adb shell rm -f /data/local/tmp/rasd-window.xml
  timeout 15s adb shell uiautomator dump /data/local/tmp/rasd-window.xml > "$EVIDENCE/uiautomator-$attempt.log" 2>&1 || true
  adb exec-out cat /data/local/tmp/rasd-window.xml > "$EVIDENCE/portrait-$attempt.xml" 2>/dev/null || true
  adb exec-out screencap -p > "$EVIDENCE/portrait-$attempt.png" 2>/dev/null || true
  cp "$EVIDENCE/portrait-$attempt.xml" "$EVIDENCE/portrait-ui.xml"
  if has_rasd_label 'تعذر الاتصال برصد'; then
    if has_rasd_label 'استرداد النسخة المشفرة'; then
      login_detected=1
      login_mode="offline-recovery"
      break
    fi
    if [ "${last_cold_retry:--30}" -le "$((SECONDS - 30))" ]; then
      echo "::warning::Hosted WebView connection failed on attempt $attempt; retrying cold launch."
      last_cold_retry=$SECONDS
      adb shell am force-stop "$APP"
      adb shell am start -W -n "$APP/.MainActivity" > "$EVIDENCE/relaunch-$attempt.txt"
    fi
  elif has_rasd_label 'فتح حساب رصد في المتصفح'; then
    login_detected=1
    login_mode="hosted-login"
    break
  fi
  sleep 3
done
if [ -z "$login_detected" ]; then
  if grep -Flq 'تعذر الاتصال برصد' "$EVIDENCE"/portrait-*.xml; then
    echo "::error::Android hosted login did not become accessible; a connection error was observed. Inspect screenshots and logs."
  else
    echo "::error::Hosted Android-safe login screen not observed after polling; inspect screenshots and logs."
  fi
  exit 1
fi

# A provider badge must not occupy the native Android login viewport.
# UiAutomator's accessibility tree may omit WebView shadow DOM, so keep the
# screenshot evidence as well; this check does not replace visual inspection.
if grep -Eiq 'Edit with Lovable|lovable-badge' "$EVIDENCE/portrait-ui.xml"; then
  echo "::error::Lovable badge exposed on the native login screen."
  exit 1
fi

# Exercise native application lifecycle; no Google auth involved.
adb shell input keyevent KEYCODE_HOME
sleep 2
adb shell am start -W -n "$APP/.MainActivity" | tee "$EVIDENCE/resume.txt"
sleep 3
adb shell pidof "$APP" | tee "$EVIDENCE/pid.txt"

# Restore emulator display settings even if the screenshot step fails.
adb shell wm size 360x800
adb shell wm density 320
adb exec-out screencap -p > "$EVIDENCE/compact.png" 2>/dev/null || true
adb shell wm size reset
adb shell wm density reset
adb logcat -d -b crash > "$EVIDENCE/crash-log.txt" 2>&1 || true
if grep -Fq 'Process: app.lovable.rasd' "$EVIDENCE/crash-log.txt"; then
  echo "::error::Rasd Android process crashed; see crash-log.txt."
  exit 1
fi
echo "PASS: Android entry UI observed ($login_mode), lifecycle survived background, compact screenshot captured."
