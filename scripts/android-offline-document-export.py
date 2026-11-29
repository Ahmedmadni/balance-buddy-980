#!/usr/bin/env python3
"""Verify actual SAF export of the synthetic wallet after persistence smoke."""
import importlib.util
import json
import os
from pathlib import Path
import re
import time

spec = importlib.util.spec_from_file_location("persistence", Path(__file__).with_name("android-offline-vault-persistence.py"))
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)

def main():
    assert os.environ.get("GITHUB_ACTIONS") == "true", "CI-only test"
    assert p.shell("getprop", "ro.kernel.qemu").strip() == "1" or p.shell("getprop", "ro.boot.qemu").strip() == "1"
    p.wait_text("1,234.56")
    saved = p.envelope()
    ns = p.nodes()
    tab = p.find_text(ns, "تبويب النسخ")
    if tab is not None:
        p.tap(tab)
    else:
        view = next((n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView"), None)
        assert view is not None, "No app WebView"
        x1,y1,x2,y2 = [int(v) for v in re.findall(r"\d+", view.get("bounds", ""))]
        p.shell("input", "tap", str(x1 + round((x2-x1)*0.1)), str(y2-round((y2-y1)*0.04)))
        time.sleep(.5)
    # Accessibility can report controls underneath fixed header/footer.
    # Only tap the exact export button when its entire bounds fit in the
    # central unobstructed region; otherwise scroll it into that region.
    for _ in range(12):
        ns = p.nodes()
        view = next((n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView"), None)
        assert view is not None, "No WebView on backup screen"
        x1,y1,x2,y2 = [int(v) for v in re.findall(r"\d+", view.get("bounds", ""))]
        h = y2-y1
        node = next((n for n in ns if p.visible(n) and n.get("class") == "android.widget.Button"
                     and n.get("text") == "حفظ نسخة مشفرة مباشرة"), None)
        direction = 1
        if node is not None:
            _,top,_,bottom = [int(v) for v in re.findall(r"\d+", node.get("bounds", ""))]
            if top >= y1 + .16*h and bottom <= y1 + .84*h:
                p.tap(node)
                break
            if top < y1 + .16*h:
                direction = -1
        x = (x1+x2)//2
        low, high = y1+int(.75*h), y1+int(.43*h)
        if direction < 0:
            low, high = high, low
        p.shell("input", "swipe", str(x), str(low), str(x), str(high), "500")
        time.sleep(.5)
    else:
        raise AssertionError("Export button never entered unobstructed backup viewport")
    def roots(ns):
        for label in ("Show roots", "Show navigation drawer", "Open from"):
            node = p.find_text(ns, label)
            if node is not None:
                return node
        return None
    p.tap(p.wait_for(roots, "Android document picker roots"))
    p.tap_text("Downloads")
    def filename(ns):
        return next((n for n in ns if p.visible(n) and n.get("class") == "android.widget.EditText"
            and re.fullmatch(r"rasd-backup-[a-f0-9-]+\.rasd", n.get("text", ""))), None)
    name = p.wait_for(filename, "generated backup filename").get("text")
    def save(ns):
        return next((n for n in ns if p.visible(n) and n.get("clickable") == "true"
            and (n.get("text","").casefold()=="save" or n.get("content-desc","").casefold()=="save")), None)
    p.tap(p.wait_for(save, "Android document Save button"))
    # The success banner sits above the scrolled backup form. Confirm the
    # app has returned, then scroll to the banner instead of treating an
    # off-screen accessibility node as a failed export.
    p.wait_text("حفظ نسخة مشفرة مباشرة")
    for _ in range(8):
        ns = p.nodes()
        if p.find_text(ns, "تمت كتابة النسخة المشفرة والتحقق من قراءتها") is not None:
            break
        view = next((n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView"), None)
        assert view is not None, "Expected app WebView after export"
        x1,y1,x2,y2 = [int(v) for v in re.findall(r"\d+", view.get("bounds", ""))]
        x = (x1+x2)//2
        p.shell("input", "swipe", str(x), str(y1+int((y2-y1)*.24)),
                str(x), str(y1+int((y2-y1)*.76)), "450")
        time.sleep(.5)
    p.wait_text("تمت كتابة النسخة المشفرة والتحقق من قراءتها")
    exported = p.adb("exec-out", "cat", "/sdcard/Download/" + name)
    assert json.loads(exported) == json.loads(saved), "Export differs from committed synthetic snapshot"
    assert p.WALLET not in exported and p.PASS not in exported
    assert p.envelope() == saved, "Export rewrote vault"
    print("PASS: actual SAF export and provider readback matched the synthetic encrypted snapshot.")

if __name__ == "__main__":
    main()
