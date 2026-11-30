#!/usr/bin/env python3
"""Real offline transfer UI regression, after all v1 backup tests.
Run only against the disposable CI emulator and its synthetic ledger.
"""
import importlib.util
import os
from pathlib import Path
import re
import time

spec = importlib.util.spec_from_file_location("persistence", Path(__file__).with_name("android-offline-vault-persistence.py"))
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
SECOND = "OfflineCiTransferWallet9271"

def bounds(node):
    return [int(v) for v in re.findall(r"\d+", node.get("bounds", ""))]

def locate(label):
    # Search both directions because a WebView can retain the previous scroll.
    for step in range(24):
        ns = p.nodes()
        view = next(n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView")
        x1,y1,x2,y2 = bounds(view)
        h = y2-y1
        candidates = [n for n in ns if p.visible(n) and label in (n.get("text",""), n.get("content-desc",""))]
        node = next((n for n in candidates if bounds(n)[1]>=y1+.13*h and bounds(n)[3]<=y1+.86*h), None)
        if node is not None:
            return node
        reverse = step < 8
        if candidates:
            reverse = bounds(candidates[0])[1] < y1+.13*h
        x = (x1+x2)//2
        a,b = y1+int(.77*h),y1+int(.3*h)
        if reverse:
            a,b = b,a
        p.shell("input","swipe",str(x),str(a),str(x),str(b),"450")
        time.sleep(.4)
    evidence=Path("android-offline-evidence")
    evidence.mkdir(exist_ok=True)
    (evidence/"transfer-failure.xml").write_text(p.shell("cat","/sdcard/rasd-persistence.xml"),encoding="utf-8")
    raise AssertionError("Cannot locate transfer control: "+label)

def choose(placeholder, option):
    p.tap(locate(placeholder))
    # Require an exact enabled selectable option; avoid clicking a wallet
    # row underneath the native WebView select dialog.
    def selectable(ns):
        matches = [n for n in ns if p.visible(n) and n.get("enabled")=="true"
                   and n.get("text")==option]
        return next((n for n in matches if n.get("class") in
                     ("android.widget.CheckedTextView","android.widget.RadioButton","android.widget.Button")),None)
    p.tap(p.wait_for(selectable,"select option "+option))

def reopen():
    p.start()
    p.wait_text("فتح الخزنة")
    p.enter(0,p.PASS)
    p.tap_text("فتح الخزنة")
    p.wait_text("إجمالي أرصدة المحافظ")
    p.wait_text("1,234.56")

def main():
    assert os.environ.get("GITHUB_ACTIONS")=="true", "CI only"
    assert p.shell("getprop","ro.kernel.qemu").strip()=="1" or p.shell("getprop","ro.boot.qemu").strip()=="1"
    assert p.shell("settings","get","global","wifi_on").strip()=="0"
    assert p.shell("settings","get","global","mobile_data").strip()=="0"
    reopen()
    p.wallet_tab()
    p.wait_text(p.WALLET)
    p.enter(0,SECOND)
    p.tap(locate("إضافة محفظة"))
    p.wait_text(SECOND)
    before=p.envelope()
    p.tap(locate("تحويل بين المحافظ"))
    choose("اختر المصدر",p.WALLET)
    choose("اختر الوجهة",SECOND)
    p.enter_labeled("مبلغ التحويل بالريال","234.56")
    p.tap(locate("حفظ التحويل محليًا"))
    locate("التحويلات الداخلية")
    after=p.envelope()
    assert after!=before, "Transfer did not persist"
    assert SECOND not in after, "Plaintext wallet leaked"
    reopen()
    p.wallet_tab()
    locate("1,000.00 ر.س")
    locate("234.56 ر.س")
    locate("التحويلات الداخلية")
    assert p.envelope()==after, "Reopening changed transfer snapshot"
    reopen()
    p.tap(locate("عرض التقارير المالية"))
    choose("الفترة السابقة المغلقة","الفترة الجارية حتى اليوم")
    locate("لا توجد حركات في الفترة المحددة.")
    assert p.envelope()==after, "Read-only report changed transfer snapshot"
    print("PASS: actual offline wallet transfer preserves total, updates both wallet balances after restart, and does not enter current income/expense report.")

if __name__=="__main__":
    main()
