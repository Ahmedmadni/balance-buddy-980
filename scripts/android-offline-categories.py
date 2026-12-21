#!/usr/bin/env python3
"""Synthetic CI-only category lifecycle, reports and encrypted v3 reinstall."""
import importlib.util
import os
from pathlib import Path
import re
import sys
import time

spec=importlib.util.spec_from_file_location("entries",Path(__file__).with_name("android-offline-entries.py"))
e=importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)
p,t=e.p,e.t
NAME="OfflineCiCategory9271"
RENAMED="OfflineCiCategoryEdited9271"

def manage():
    p.tap(t.locate("إدارة التصنيفات المالية"))
    t.locate("اسم التصنيف")

def enter_category_entry_amount(value):
    """Enter the amount only when the whole labeled input clears fixed chrome."""
    label = "المبلغ بالريال"

    def amount_field(ns):
        edits = [n for n in ns if p.visible(n) and n.get("class") == "android.widget.EditText"
                 and n.get("enabled") == "true"]
        direct = next((n for n in edits if label in (n.get("text"), n.get("content-desc"))), None)
        if direct is not None:
            return direct
        caption = next((n for n in ns if p.visible(n) and label in (n.get("text"), n.get("content-desc"))), None)
        if caption is None:
            return None
        bottom = t.bounds(caption)[3]
        nearby = [n for n in edits if bottom - 12 <= t.bounds(n)[1] <= bottom + 96]
        return min(nearby, key=lambda n: t.bounds(n)[1]) if nearby else None

    t.locate(label)
    for _ in range(8):
        ns = p.nodes()
        view = next(n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView")
        x1, y1, x2, y2 = t.bounds(view)
        height = y2 - y1
        top, bottom = y1 + int(.15 * height), y1 + int(.85 * height)
        field = amount_field(ns)
        if field is not None and top <= t.bounds(field)[1] < t.bounds(field)[3] <= bottom:
            p.tap(field)

            def focused_amount(current, expected=None):
                node = amount_field(current)
                if node is None or node.get("focused") != "true":
                    return None
                return node if expected is None or node.get("text") == expected else None

            p.wait_for(focused_amount, "focused categorized-entry amount")
            p.shell("input", "text", value)
            p.wait_for(lambda current: focused_amount(current, value), "typed categorized-entry amount")
            if re.search(r"mInputShown=true|mIsInputViewShown=true", p.shell("dumpsys", "input_method")):
                p.shell("input", "keyevent", "4")
                time.sleep(.4)
            return
        x = (x1 + x2) // 2
        a, b = y1 + int(.76 * height), y1 + int(.32 * height)
        if field is not None and t.bounds(field)[1] < top:
            a, b = b, a
        p.shell("input", "swipe", str(x), str(a), str(x), str(b), "450")
        time.sleep(.4)
    raise AssertionError("Cannot expose categorized-entry amount between fixed header and tabs")


def report(name, snapshot):
    p.tap(t.locate("عرض التقارير المالية",control=True))
    t.choose("حالة الفترة","الفترة الجارية حتى اليوم")
    t.locate("التفصيل حسب التصنيف")
    t.locate(name)
    def row(ns):
        for n in ns:
            if not p.visible(n) or name not in n.get("text",""):
                continue
            _,top,_,bottom=t.bounds(n)
            for value in ns:
                if p.visible(value) and value.get("text")=="34.56 ر.س":
                    _,vt,_,vb=t.bounds(value)
                    if vt<bottom and vb>top:
                        return value
        return None
    p.wait_for(row,"categorized expense 34.56 SAR")
    assert p.envelope()==snapshot,"Read-only category report changed vault"

def main(apk):
    assert os.environ.get("GITHUB_ACTIONS")=="true","CI only"
    assert p.shell("getprop","ro.kernel.qemu").strip()=="1" or p.shell("getprop","ro.boot.qemu").strip()=="1"
    assert p.shell("settings","get","global","wifi_on").strip()=="0"
    assert p.shell("settings","get","global","mobile_data").strip()=="0"
    e.open_vault("1,234.56")
    before=p.envelope()
    e.entries_tab()
    manage()
    p.enter_labeled("اسم التصنيف",NAME)
    p.tap(t.locate("إضافة تصنيف",control=True))
    created=e.wait_envelope_change(before,"create category")
    assert NAME not in created
    e.open_vault("1,234.56")
    assert p.envelope()==created
    e.entries_tab()
    t.choose("المحفظة",p.WALLET)
    t.choose("التصنيف (اختياري)",NAME)
    enter_category_entry_amount("34.56")
    p.tap(t.locate("حفظ الحركة محليًا",control=True))
    assigned=e.wait_envelope_change(created,"assign category")
    e.open_vault("1,200.00")
    report(NAME,assigned)
    e.open_vault("1,200.00")
    e.entries_tab()
    manage()
    t.locate("مرتبط بحركات مالية")
    delete=t.locate("حذف التصنيف")
    assert delete.get("enabled")=="false","Referenced category is deletable"
    assert p.envelope()==assigned
    p.tap(t.locate("تعديل التصنيف",control=True))
    t.locate("اسم التصنيف")
    def editor(ns):
        return next((n for n in ns if p.visible(n) and n.get("class")=="android.widget.EditText" and n.get("text")==NAME),None)
    p.tap(p.wait_for(editor,"prefilled category name"))
    p.shell("input","keyevent","123")
    p.shell("input","keyevent",*["67"]*len(NAME))
    p.shell("input","text",RENAMED)
    time.sleep(.5)
    if re.search(r"mInputShown=true|mIsInputViewShown=true",p.shell("dumpsys","input_method")):
        p.shell("input","keyevent","4")
    p.tap(t.locate("حفظ اسم التصنيف",control=True))
    renamed=e.wait_envelope_change(assigned,"rename category")
    assert RENAMED not in renamed
    e.open_vault("1,200.00")
    report(RENAMED,renamed)
    p.reinstall_restore(apk,renamed,expected_preview="1 تصنيفات",expected_balance="1,200.00")
    report(RENAMED,renamed)
    e.open_vault("1,200.00")
    e.entries_tab()
    p.tap(t.locate("تعديل الحركة",control=True))
    t.choose("التصنيف (اختياري)","غير مصنف")
    p.tap(t.locate("حفظ تعديل الحركة",control=True))
    detached=e.wait_envelope_change(renamed,"detach category")
    e.open_vault("1,200.00")
    e.entries_tab()
    manage()
    p.tap(t.locate("حذف التصنيف",control=True))
    cancel=t.locate("إلغاء حذف التصنيف",control=True)
    assert p.envelope()==detached,"Category deletion committed without confirmation"
    p.tap(cancel)
    t.locate("حذف التصنيف",control=True)
    assert p.envelope()==detached,"Cancellation changed vault"
    p.tap(t.locate("حذف التصنيف",control=True))
    p.tap(t.locate("تأكيد حذف التصنيف",control=True))
    removed=e.wait_envelope_change(detached,"confirmed category deletion")
    e.open_vault("1,200.00")
    report("غير مصنف",removed)  # UI accessibility tree exposes the base label separately from its suffix.
    print("PASS: offline v3 category creation, assignment, protected deletion, rename, exact report, encrypted reinstall restore, detach and confirmed deletion.")
    
if __name__=="__main__":
    main(sys.argv[1])
