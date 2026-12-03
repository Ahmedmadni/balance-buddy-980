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
    p.enter_labeled("المبلغ بالريال","34.56")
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
    print("PASS: offline v3 category creation, assignment, protected deletion, rename, exact categorized report and encrypted reinstall restore.")
    
if __name__=="__main__":
    main(sys.argv[1])
