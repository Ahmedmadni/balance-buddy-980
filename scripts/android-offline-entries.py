#!/usr/bin/env python3
"""Synthetic CI only: run after the transfer regression on the same emulator."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import time

spec=importlib.util.spec_from_file_location("transfers",Path(__file__).with_name("android-offline-transfers.py"))
t=importlib.util.module_from_spec(spec)
spec.loader.exec_module(t)
p=t.p

def open_vault(expected):
    p.start()
    p.wait_text("فتح الخزنة")
    p.enter(0,p.PASS)
    p.tap_text("فتح الخزنة")
    p.wait_text("إجمالي أرصدة المحافظ")
    p.wait_text(expected)

def entries_tab():
    # Android API 33 WebView may omit fixed bottom-tab buttons from
    # UIAutomator's accessibility dump. Prefer the accessible control, but
    # use the center tab's measured WebView bounds as the documented fallback.
    ns=p.nodes()
    node=next((n for n in ns if p.visible(n)
        and n.get("text")=="تبويب الحركات" and n.get("clickable")=="true"
        and n.get("enabled")=="true"),None)
    if node is not None:
        p.tap(node)
    else:
        view=next(n for n in ns if p.visible(n)
            and n.get("class")=="android.webkit.WebView")
        x1,y1,x2,y2=t.bounds(view)
        p.shell("input","tap",str((x1+x2)//2),str(y2-round((y2-y1)*.04)))
        time.sleep(.5)
    p.wait_text("الحركات المالية")


def wait_envelope_change(previous, operation, timeout=45):
    """Wait for an actual encrypted-vault write, not a transient UI toast."""
    deadline = time.monotonic() + timeout
    last_error = None
    while time.monotonic() < deadline:
        try:
            current = p.envelope()
            if current != previous:
                return current
        except (OSError, subprocess.SubprocessError) as error:
            last_error = error
        time.sleep(1)
    detail = f" (last read error: {last_error})" if last_error else ""
    raise AssertionError(operation + " did not update the encrypted local vault" + detail)

def balance(expected):
    p.wallet_tab()
    t.assert_wallet_balance(p.WALLET,expected+" ر.س")
    t.assert_wallet_balance(t.SECOND,"0.00 ر.س")

def main():
    assert os.environ.get("GITHUB_ACTIONS")=="true", "CI only"
    assert p.shell("getprop","ro.kernel.qemu").strip()=="1" or p.shell("getprop","ro.boot.qemu").strip()=="1"
    assert p.shell("settings","get","global","wifi_on").strip()=="0"
    assert p.shell("settings","get","global","mobile_data").strip()=="0"
    open_vault("1,234.56")
    before=p.envelope()
    entries_tab()
    t.choose("المحفظة",p.WALLET)
    p.enter_labeled("المبلغ بالريال","34.56")
    p.tap(t.locate("حفظ الحركة محليًا",control=True))
    original=wait_envelope_change(before, "إنشاء الحركة")
    t.locate("تعديل الحركة",control=True)
    open_vault("1,200.00")
    balance("1,200.00")
    assert p.envelope()==original
    entries_tab()
    p.tap(t.locate("تعديل الحركة",control=True))
    cancel_edit=t.locate("إلغاء تعديل الحركة",control=True)
    assert p.envelope()==original, "Edit selection changed the vault"
    p.tap(cancel_edit)
    t.locate("تعديل الحركة",control=True)
    assert p.envelope()==original, "Cancelling edit changed the vault"
    p.tap(t.locate("تعديل الحركة",control=True))
    t.choose("النوع","إيراد")
    t.locate("المبلغ بالريال")
    edits=[n for n in p.nodes() if p.visible(n) and n.get("class")=="android.widget.EditText" and n.get("text")=="34.56"]
    assert len(edits)==1, "Expected one prefilled entry amount"
    p.tap(edits[0])
    p.shell("input","keyevent","123")
    p.shell("input","keyevent",*["67"]*5)
    p.shell("input","text","10.25")
    time.sleep(.5)
    if re.search(r"mInputShown=true|mIsInputViewShown=true",p.shell("dumpsys","input_method")):
        p.shell("input","keyevent","4")
    p.tap(t.locate("حفظ تعديل الحركة",control=True))
    corrected=wait_envelope_change(original, "تصحيح الحركة")
    t.locate("تعديل الحركة",control=True)
    open_vault("1,244.81")
    balance("1,244.81")
    assert p.envelope()==corrected
    entries_tab()
    p.tap(t.locate("حذف الحركة",control=True))
    cancel=t.locate("إلغاء حذف الحركة",control=True)
    assert p.envelope()==corrected
    p.tap(cancel)
    t.locate("حذف الحركة",control=True)
    assert p.envelope()==corrected
    p.tap(t.locate("حذف الحركة",control=True))
    t.locate("إلغاء حذف الحركة",control=True)
    confirm=t.locate("تأكيد حذف الحركة",control=True)
    assert p.envelope()==corrected, "Deletion committed before confirmation"
    p.tap(confirm)
    removed=wait_envelope_change(corrected, "الحذف المؤكد")
    open_vault("1,234.56")
    balance("1,234.56")
    assert p.envelope()==removed, "Confirmed deletion did not survive durable restart"
    entries_tab()
    assert not any(n.get("text")=="سجل الحركات المالية" for n in p.nodes()), "Entry history remains"
    assert p.envelope()==removed
    print("PASS: offline expense creation, correction to income, edit/delete cancellation, exact balances and durable restart.")

if __name__=="__main__":
    main()
