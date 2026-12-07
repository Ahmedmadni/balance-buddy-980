#!/usr/bin/env python3
"""Real offline transfer UI regression, after all v1 backup tests.
Run only against the disposable CI emulator and its synthetic ledger.
"""
import importlib.util
import os
from pathlib import Path
import re
import time
import sys

spec = importlib.util.spec_from_file_location("persistence", Path(__file__).with_name("android-offline-vault-persistence.py"))
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
SECOND = "OfflineCiTransferWallet9271"

def bounds(node):
    return [int(v) for v in re.findall(r"\d+", node.get("bounds", ""))]

def locate(label, control=False):
    # Search both directions because a WebView can retain the previous scroll.
    for step in range(24):
        ns = p.nodes()
        view = next(n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView")
        x1,y1,x2,y2 = bounds(view)
        h = y2-y1
        candidates = [n for n in ns if p.visible(n) and label in (n.get("text",""), n.get("content-desc",""))
                      and (not control or (n.get("clickable")=="true" and n.get("enabled")=="true"))]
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

def choose(label, option):
    # WebView exposes the wrapping label as the clickable select name,
    # not the placeholder or currently selected option (CI XML evidence).
    p.tap(locate(label, control=True))
    # Require an exact enabled selectable option; avoid clicking a wallet
    # row underneath the native WebView select dialog.
    def selectable(ns):
        matches = [n for n in ns if p.visible(n) and n.get("enabled")=="true"
                   and n.get("text")==option]
        return next((n for n in matches if n.get("class") in
                     ("android.widget.CheckedTextView","android.widget.RadioButton","android.widget.Button")),None)
    p.tap(p.wait_for(selectable,"select option "+option))

def assert_wallet_balance(wallet, expected):
    # Anchor to the wallet list, not the identically named transfer-history
    # entries. CI XML showed the actual rows off-screen after saving an edit.
    locate("إضافة محفظة", control=True)

    def row_matches(ns):
        # Anchor to the actual accessibility parent of the add-wallet
        # button. The next panel may be entirely omitted from the dump
        # when there is only one wallet (observed after v4 reinstall).
        panel = next((n for n in ns if p.visible(n) and
                      any(c.get("text")=="إضافة محفظة" and
                          c.get("class")=="android.widget.Button" for c in n)), None)
        if panel is None:
            return None
        children = list(panel)
        start = next(i for i,c in enumerate(children)
                     if c.get("text")=="إضافة محفظة" and c.get("class")=="android.widget.Button")
        rows = [n for child in children[start+1:] for n in child.iter("node")]
        for i,name in enumerate(rows[:-1]):
            value = rows[i+1]
            if name.get("text")!=wallet or value.get("text")!=expected:
                continue
            if not p.visible(name) or not p.visible(value):
                continue
            _,top,_,bottom = bounds(name)
            if bounds(value)[1]<bottom and bounds(value)[3]>top:
                return value
        return None

    # The anchor may be near the bottom of the viewport. Scroll a small
    # distance toward the list, keeping its accessibility order intact.
    for _ in range(5):
        ns = p.nodes()
        if row_matches(ns) is not None:
            return
        view = next(n for n in ns if p.visible(n) and n.get("class")=="android.webkit.WebView")
        x1,y1,x2,y2 = bounds(view)
        x=(x1+x2)//2
        h=y2-y1
        p.shell("input","swipe",str(x),str(y1+int(.73*h)),str(x),str(y1+int(.48*h)),"450")
        time.sleep(.4)
    p.wait_for(row_matches, "wallet list balance "+wallet+" = "+expected)

def reopen():
    p.start()
    p.wait_text("فتح الخزنة")
    p.enter(0,p.PASS)
    p.tap_text("فتح الخزنة")
    p.wait_text("إجمالي أرصدة المحافظ")
    p.wait_text("1,234.56")

def main(apk=None):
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
    choose("من محفظة",p.WALLET)
    choose("إلى محفظة",SECOND)
    p.enter_labeled("مبلغ التحويل بالريال","234.56")
    p.tap(locate("حفظ التحويل محليًا",control=True))
    locate("التحويلات الداخلية")
    after=p.envelope()
    assert after!=before, "Transfer did not persist"
    assert SECOND not in after, "Plaintext wallet leaked"
    reopen()
    p.wallet_tab()
    assert_wallet_balance(p.WALLET,"1,000.00 ر.س")
    assert_wallet_balance(SECOND,"234.56 ر.س")
    locate("التحويلات الداخلية")
    assert p.envelope()==after, "Reopening changed transfer snapshot"
    reopen()
    p.tap(locate("عرض التقارير المالية"))
    choose("حالة الفترة","الفترة الجارية حتى اليوم")
    locate("لا توجد حركات في الفترة المحددة.")
    assert p.envelope()==after, "Read-only report changed transfer snapshot"
    print("PASS: actual offline wallet transfer preserves total, updates both wallet balances after restart, and does not enter current income/expense report.")
    # Exercise the real edit/cancel/delete controls on the restored or
    # freshly reopened synthetic vault; never inject ledger records.
    if apk is not None:
        p.reinstall_restore(apk,after,expected_preview="1 تحويلات")
        p.wallet_tab()
        assert_wallet_balance(p.WALLET,"1,000.00 ر.س")
        assert_wallet_balance(SECOND,"234.56 ر.س")
        locate("التحويلات الداخلية")
        assert p.envelope()==after, "Restored v2 ledger changed"
        print("PASS: real Android picker restores encrypted v2 transfer after reinstall, with both balances and exact snapshot preserved.")

    reopen()
    p.wallet_tab()
    p.tap(locate("تعديل التحويل",control=True))
    p.tap(locate("إلغاء تعديل التحويل",control=True))
    assert p.envelope()==after, "Cancel edit changed vault"
    p.tap(locate("تعديل التحويل",control=True))
    # The existing amount is prefilled. Replace it using native key events.
    locate("مبلغ التحويل بالريال")
    edits=[n for n in p.nodes() if p.visible(n) and n.get("class")=="android.widget.EditText"
           and n.get("text")=="234.56"]
    assert len(edits)==1, "Expected one prefilled transfer amount"
    p.tap(edits[0])
    p.shell("input","keyevent","123")
    p.shell("input","keyevent",*["67"]*6)
    p.shell("input","text","100.25")
    time.sleep(.5)
    if re.search(r"mInputShown=true|mIsInputViewShown=true",p.shell("dumpsys","input_method")):
        p.shell("input","keyevent","4")
    p.tap(locate("حفظ تعديل التحويل",control=True))
    assert_wallet_balance(p.WALLET,"1,134.31 ر.س")
    assert_wallet_balance(SECOND,"100.25 ر.س")
    corrected=p.envelope()
    assert corrected!=after, "Edit did not persist"
    reopen()
    p.wallet_tab()
    assert_wallet_balance(p.WALLET,"1,134.31 ر.س")
    assert_wallet_balance(SECOND,"100.25 ر.س")
    assert p.envelope()==corrected, "Restart changed edited snapshot"
    p.tap(locate("حذف التحويل",control=True))
    cancel = locate("إلغاء الحذف",control=True)
    assert p.envelope()==corrected, "Opening confirmation changed vault"
    p.tap(cancel)
    locate("حذف التحويل",control=True)
    assert p.envelope()==corrected, "Cancel delete changed vault"
    p.tap(locate("حذف التحويل",control=True))
    locate("إلغاء الحذف",control=True)
    confirm = locate("تأكيد حذف التحويل",control=True)
    assert p.envelope()==corrected, "Deletion committed before confirmation"
    p.tap(confirm)
    assert_wallet_balance(p.WALLET,"1,234.56 ر.س")
    assert_wallet_balance(SECOND,"0.00 ر.س")
    removed=p.envelope()
    assert removed!=corrected, "Delete did not persist"
    reopen()
    p.wallet_tab()
    assert_wallet_balance(p.WALLET,"1,234.56 ر.س")
    assert_wallet_balance(SECOND,"0.00 ر.س")
    assert p.envelope()==removed, "Restart changed deleted snapshot"
    assert not any(n.get("text")=="التحويلات الداخلية" for n in p.nodes()), "Transfer history remains"
    print("PASS: offline transfer edit and delete, cancellation, exact balances and durable restart.")

if __name__=="__main__":
    main(sys.argv[1] if len(sys.argv)>1 else None)
