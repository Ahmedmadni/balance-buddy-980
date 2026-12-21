#!/usr/bin/env python3
"""CI-only real Android UI test for local debt settlement and v4 restore."""
import importlib.util
import os
import sys
import time
from pathlib import Path

spec=importlib.util.spec_from_file_location("entries",Path(__file__).with_name("android-offline-entries.py"))
e=importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)
t=e.t
p=t.p
RECEIVABLE="OfflineCiReceivable9271"
PAYABLE="OfflineCiPayable9271"

def debts_tab():
    ns=p.nodes()
    node=next((n for n in ns if p.visible(n) and "تبويب الديون" in (n.get("text"),n.get("content-desc"))
               and n.get("clickable")=="true" and n.get("enabled")=="true"),None)
    if node is not None:
        p.tap(node)
    else:
        view=next(n for n in ns if p.visible(n) and n.get("class")=="android.webkit.WebView")
        x1,y1,x2,y2=t.bounds(view)
        p.shell("input","tap",str(x1+round((x2-x1)*.3)),str(y2-round((y2-y1)*.04)))
        time.sleep(.5)
    p.wait_text("الديون والتسويات")

def replace_labeled(label,old_value,new_value):
    t.locate(label)
    def field(ns):
        edits=[n for n in ns if p.visible(n) and n.get("class")=="android.widget.EditText"]
        direct=next((n for n in edits if n.get("text")==old_value),None)
        if direct is not None:
            return direct
        label_node=p.find_text(ns,label)
        if label_node is None:
            return None
        bottom=t.bounds(label_node)[3]
        below=[n for n in edits if t.bounds(n)[1]>=bottom-12]
        return min(below,key=lambda n:t.bounds(n)[1]) if below else None
    node=p.wait_for(field,"field "+label)
    p.tap(node)
    p.shell("input","keyevent","123")
    p.shell("input","keyevent",*["67"]*len(old_value))
    p.shell("input","text",new_value)
    time.sleep(.5)
    if "mInputShown=true" in p.shell("dumpsys","input_method") or "mIsInputViewShown=true" in p.shell("dumpsys","input_method"):
        p.shell("input","keyevent","4")
        time.sleep(.4)

def reopen(expected):
    e.open_vault(expected)
    debts_tab()

def balance(expected):
    p.wallet_tab()
    t.assert_wallet_balance(p.WALLET,expected+" ر.س")
    p.wait_text(expected)

def enter_debt_party(person):
    """Tap only the debt party field, fully clear of the fixed UI overlays."""
    label = "اسم الطرف"
    def party_field(ns):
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

    for _ in range(8):
        ns = p.nodes()
        view = next(n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView")
        x1,y1,x2,y2 = t.bounds(view)
        height = y2-y1
        field = party_field(ns)
        top, bottom = y1+int(.15*height), y1+int(.85*height)
        if field is not None and top <= t.bounds(field)[1] < t.bounds(field)[3] <= bottom:
            p.tap(field)
            def focused_party(current):
                candidate = party_field(current)
                return candidate if candidate is not None and candidate.get("focused") == "true" else None
            p.wait_for(focused_party, "focused debt party field")
            p.shell("input","text",person)
            p.wait_for(lambda current: next((n for n in current if n.get("class") == "android.widget.EditText"
                       and n.get("text") == person and n.get("focused") == "true"), None), "typed debt party in field")
            if "mInputShown=true" in p.shell("dumpsys","input_method") or "mIsInputViewShown=true" in p.shell("dumpsys","input_method"):
                p.shell("input","keyevent","4")
                time.sleep(.4)
            return
        x = (x1+x2)//2
        a,b = y1+int(.76*height), y1+int(.32*height)
        if field is not None and t.bounds(field)[1] < top:
            a,b = b,a
        p.shell("input","swipe",str(x),str(a),str(x),str(b),"450")
        time.sleep(.4)
    raise AssertionError("Cannot expose debt party field between fixed header and tabs")

def add_debt(person,kind,amount,note):
    before=p.envelope()
    p.wait_text("الديون والتسويات")
    enter_debt_party(person)
    t.locate("إقرار دين جديد.")
    t.choose("نوع الدين",kind)
    p.enter_labeled("المبلغ الأصلي بالريال",amount)
    p.enter_labeled("ملاحظات",note)
    p.tap(t.locate("حفظ الدين",control=True))
    after=e.wait_envelope_change(before,"create debt "+person)
    assert person not in after and p.PASS not in after
    return after

def settle(button,wallet_label,old_amount,amount,note,operation):
    before=p.envelope()
    p.tap(t.locate(button,control=True))
    t.choose(wallet_label,p.WALLET)
    replace_labeled("مبلغ السداد بالريال",old_amount,amount)
    t.locate("ملاحظة التسوية")
    p.enter_labeled("ملاحظة التسوية",note)
    p.tap(t.locate("تسجيل السداد محليًا",control=True))
    return e.wait_envelope_change(before,operation)

def reverse_payment(amount,reason,operation):
    label="عكس التسوية بالكامل "+amount+" ر.س"
    before=p.envelope()
    p.tap(t.locate(label,control=True))
    p.tap(t.locate("إلغاء العكس",control=True))
    assert p.envelope()==before,"Cancelling reversal changed the vault"
    p.tap(t.locate(label,control=True))
    t.locate("سبب عكس التسوية")
    p.enter_labeled("سبب عكس التسوية",reason)
    p.tap(t.locate("تأكيد عكس التسوية وإضافة سجل",control=True))
    return e.wait_envelope_change(before,operation)

def reports_are_read_only(snapshot):
    e.open_vault("1,234.56")
    p.tap(t.locate("عرض التقارير المالية",control=True))
    p.wait_text("التقارير المالية المحلية")
    t.choose("حالة الفترة","الفترة الجارية حتى اليوم")
    # CI XML showed the zero totals on screen but the empty-message
    # and count below the viewport. Match each amount to its actual row.
    for label in ("الإيرادات","المصروفات","صافي الحركات"):
        t.locate(label)
        def zero_on_row(ns):
            heading=next((n for n in ns if p.visible(n) and n.get("text")==label),None)
            if heading is None:
                return None
            _,top,_,bottom=t.bounds(heading)
            return next((n for n in ns if p.visible(n) and n.get("text")=="0.00 ر.س"
                         and t.bounds(n)[1]<bottom and t.bounds(n)[3]>top),None)
        p.wait_for(zero_on_row,"zero report amount for "+label)
    t.locate("عدد الحركات: 0")
    t.locate("لا توجد حركات في الفترة المحددة.")
    p.scroll_find("تحصيلها وسدادها")
    assert p.envelope()==snapshot,"Debt settlements leaked into or rewrote income/expense report"
    e.open_vault("1,234.56")
    debts_tab()

def main(apk):
    assert os.environ.get("GITHUB_ACTIONS")=="true","CI only"
    assert p.shell("getprop","ro.kernel.qemu").strip()=="1" or p.shell("getprop","ro.boot.qemu").strip()=="1"
    assert p.shell("settings","get","global","wifi_on").strip()=="0"
    assert p.shell("settings","get","global","mobile_data").strip()=="0"
    e.open_vault("1,234.56")
    debts_tab()

    # Receivable: partial receipt, full receipt, then two audited full reversals.
    add_debt(RECEIVABLE,"مستحق لي","100.00","Synthetic_CI_receivable")
    before=p.envelope()
    settle("تسجيل تحصيل","المحفظة المستلمة","100.00","40.25","CI_partial_receipt","partial receivable")
    reopen("1,274.81")
    t.locate("المتبقي 59.75 ر.س")
    before_overpay=p.envelope()
    p.tap(t.locate("تسجيل تحصيل",control=True))
    t.choose("المحفظة المستلمة",p.WALLET)
    replace_labeled("مبلغ السداد بالريال","59.75","60.00")
    p.enter_labeled("ملاحظة التسوية","CI_overpayment_must_fail")
    p.tap(t.locate("تسجيل السداد محليًا",control=True))
    t.locate("قيمة السداد تتجاوز المتبقي من الدين.")
    assert p.envelope()==before_overpay,"Overpayment attempt changed encrypted vault"
    replace_labeled("مبلغ السداد بالريال","60.00","59.75")
    replace_labeled("ملاحظة التسوية","CI_overpayment_must_fail","CI_final_receipt")
    p.tap(t.locate("تسجيل السداد محليًا",control=True))
    after_full=e.wait_envelope_change(before_overpay,"full receivable settlement")
    assert after_full!=before_overpay
    reopen("1,334.56")
    t.locate("مسدد بالكامل")
    reverse_payment("40.25","CI_reverse_partial_receipt","reverse partial receivable")
    reopen("1,294.31")
    t.locate("المتبقي 40.25 ر.س")
    reverse_payment("59.75","CI_reverse_final_receipt","reverse full receivable")
    reopen("1,234.56")
    t.locate("المتبقي 100.00 ر.س")
    delete=t.locate("حذف الدين")
    assert delete.get("enabled")=="false","Debt with settlement history can be deleted"
    assert p.envelope()!=before

    # Payable: cash outflow, then a linked reversal restores the exact wallet amount.
    reopen("1,234.56")
    add_debt(PAYABLE,"مستحق عليّ","50.00","Synthetic_CI_payable")
    settle("تسجيل سداد","المحفظة التي سيتم السداد منها","50.00","20.00","CI_partial_payment","partial payable")
    reopen("1,214.56")
    t.locate("المتبقي 30.00 ر.س")
    reverse_payment("20.00","CI_reverse_payable","reverse payable")
    reopen("1,234.56")
    t.locate("المتبقي 50.00 ر.س")

    saved=p.envelope()
    for secret in [RECEIVABLE,PAYABLE,"Synthetic_CI_receivable","Synthetic_CI_payable",
                   "CI_partial_receipt","CI_final_receipt","CI_reverse_partial_receipt",
                   "CI_reverse_final_receipt","CI_partial_payment","CI_reverse_payable"]:
        assert secret not in saved,"Plaintext debt or settlement data leaked into encrypted envelope"
    reports_are_read_only(saved)
    p.reinstall_restore(apk,saved,expected_preview="6 تسويات")
    debts_tab()
    t.locate(RECEIVABLE)
    t.locate(PAYABLE)
    t.locate("المتبقي 100.00 ر.س")
    t.locate("المتبقي 50.00 ر.س")
    p.scroll_find("عكس تسوية")
    assert p.envelope()==saved,"v4 encrypted debt history changed after reinstall restore"
    balance("1,234.56")
    print("PASS: actual offline receivable/payable partial and full settlements, wallet cash effects, full reversal audit records, report isolation, protected debt history, encrypted v4 preview, reinstall restore and durable restart.")

if __name__=="__main__":
    main(sys.argv[1])
