#!/usr/bin/env python3
"""CI-only Android installment-plan v5 lifecycle and encrypted restore."""
import importlib.util
import os
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location("debts", Path(__file__).with_name("android-offline-debts.py"))
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)
e, t, p = d.e, d.t, d.p
PERSON = "OfflineCiInstallment9271"
COUNT = "عدد الأقساط الشهرية (1–600)"

def tap(label):
    p.tap(t.locate(label, control=True))

def plan(count):
    tap("إدارة الأقساط (" + str(count) + ")")
    t.locate("الجدول المحفوظ (" + str(count) + ")")

def check_amounts(*amounts):
    for amount in amounts:
        t.locate("المتبقي " + amount + " ر.س")

def save(label, operation):
    before = p.envelope()
    tap(label)
    return e.wait_envelope_change(before, operation)

def main(apk):
    assert os.environ.get("GITHUB_ACTIONS") == "true", "CI only"
    assert p.shell("getprop","ro.kernel.qemu").strip()=="1" or p.shell("getprop","ro.boot.qemu").strip()=="1"
    assert p.shell("settings","get","global","wifi_on").strip()=="0"
    assert p.shell("settings","get","global","mobile_data").strip()=="0"
    # Purchase plans have their own Home shortcut; they are not debt plans.
    # Read-only reachability must leave the encrypted snapshot unchanged.
    e.open_vault("1,234.56")
    before = p.envelope()
    tap("أقساط المبيعات")
    p.wait_text("أقساط المبيعات")
    p.wait_text("العودة إلى الرئيسية")
    tap("العودة إلى الرئيسية")
    p.wait_text("إجمالي أرصدة المحافظ")
    assert p.envelope() == before, "Reading purchase plans rewrote the vault"
    print("PASS: purchase-installments Home shortcut opens the native section and returns without writing.")
    d.debts_tab()
    d.add_debt(PERSON,"مستحق لي","100.00","Synthetic_CI_installment")
    tap("إنشاء خطة أقساط")
    p.enter_labeled(COUNT,"3")
    initial = save("حفظ خطة الأقساط","create v5 installment terms")
    assert PERSON not in initial and p.PASS not in initial

    d.reopen("1,234.56")
    assert t.locate("حذف الدين").get("enabled")=="false","Debt linked to plan can be deleted"
    plan(3)
    check_amounts("33.34","33.33")
    assert p.envelope()==initial,"Reading installment schedule rewrote the vault"
    tap("العودة إلى الديون")
    d.settle("تسجيل تحصيل","المحفظة المستلمة","100.00","40.25","CI_installment_receipt","partial installment collection")
    d.reopen("1,274.81")
    t.locate("المتبقي 59.75 ر.س")
    plan(3)
    check_amounts("0.00","26.42","33.33")

    d.replace_labeled(COUNT,"3","4")
    edited=save("حفظ تعديل خطة الأقساط","edit v5 installment terms")
    d.reopen("1,274.81")
    plan(4)
    check_amounts("0.00","9.75","25.00")
    assert p.envelope()==edited,"Plan projection or restart rewrote encrypted terms"

    # A draft abandoned by a process restart must not become a durable change.
    d.replace_labeled(COUNT,"4","5")
    d.reopen("1,274.81")
    plan(4)
    assert p.envelope()==edited,"Unsaved plan draft persisted"
    tap("إزالة خطة الأقساط")
    tap("إلغاء الإزالة")
    assert p.envelope()==edited,"Cancelled removal rewrote the vault"

    # Actual file picker, clean installation, preview count, exact envelope and restart.
    assert "CI_installment_receipt" not in edited
    p.reinstall_restore(apk,edited,expected_preview="1 خطط أقساط",expected_balance="1,274.81")
    d.debts_tab()
    plan(4)
    check_amounts("0.00","9.75","25.00")
    assert p.envelope()==edited
    tap("العودة إلى الديون")
    d.reverse_payment("40.25","CI_reverse_installment_receipt","reverse installment receipt")
    d.reopen("1,234.56")
    plan(4)
    check_amounts("25.00")
    tap("إزالة خطة الأقساط")
    removed=save("تأكيد إزالة خطة الأقساط","remove plan without deleting settlement history")
    d.reopen("1,234.56")
    t.locate(PERSON)
    t.locate("المتبقي 100.00 ر.س")
    t.locate("إنشاء خطة أقساط",control=True)
    assert t.locate("حذف الدين").get("enabled")=="false","Removal erased protection for settlement history"
    p.scroll_find("عكس تسوية")
    assert p.envelope()==removed
    d.balance("1,234.56")
    print("PASS: actual offline v5 installment create/edit, allocation, protected debt, unsaved draft, cancelled removal, encrypted reinstall restore, reversal, removal and exact wallet balance.")

if __name__=="__main__":
    main(sys.argv[1])
