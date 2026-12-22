#!/usr/bin/env python3
"""CI-only Android installment-plan v5 lifecycle and encrypted restore."""
import importlib.util
import os
import re
import sys
import time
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

SALE = "OfflineSale9271"
CUSTOMER = "OfflineSaleCustomer9271"
MERCHANT = "OfflineSaleMerchant9271"
REGISTERED = "٨٬٥٠٠٫٠٠"

def enter_sale_field(label, value, previous=""):
    # WebView's form may intersect the sticky app header or tab bar.
    def field(nodes):
        edits = [n for n in nodes if p.visible(n) and n.get("class") == "android.widget.EditText"
                 and n.get("enabled") == "true"]
        direct = next((n for n in edits if label in (n.get("text"), n.get("content-desc"))), None)
        if direct is not None:
            return direct
        cap = p.find_text(nodes, label)
        if cap is None:
            return None
        bottom = t.bounds(cap)[3]
        near = [n for n in edits if bottom - 12 <= t.bounds(n)[1] <= bottom + 105]
        return min(near, key=lambda n: t.bounds(n)[1]) if near else None

    for step in range(10):
        nodes = p.nodes()
        view = next(n for n in nodes if p.visible(n) and n.get("class") == "android.webkit.WebView")
        x1, y1, x2, y2 = t.bounds(view)
        h = y2-y1
        edit = field(nodes)
        top, bottom = y1+int(.15*h), y1+int(.85*h)
        if edit is not None and top <= t.bounds(edit)[1] < t.bounds(edit)[3] <= bottom:
            p.tap(edit)
            def focused(current):
                candidate = field(current)
                return candidate if candidate is not None and candidate.get("focused") == "true" else None
            p.wait_for(focused, "focused installment field " + label)
            if previous:
                p.shell("input","keyevent","123")
                p.shell("input","keyevent",*["67"]*len(previous))
            p.shell("input","text",value)
            p.wait_for(lambda current: next((n for n in current if n.get("class")=="android.widget.EditText"
                        and n.get("focused")=="true" and n.get("text")==value),None), "typed installment value " + label)
            keyboard = p.shell("dumpsys","input_method")
            if "mInputShown=true" in keyboard or "mIsInputViewShown=true" in keyboard:
                p.shell("input","keyevent","4")
                time.sleep(.4)
            return
        x = (x1+x2)//2
        a, b = y1+int(.76*h), y1+int(.32*h)
        if (edit is not None and t.bounds(edit)[1] < top) or (edit is None and step < 3):
            a, b = b, a
        p.shell("input","swipe",str(x),str(a),str(x),str(b),"450")
        time.sleep(.4)
    raise AssertionError("Cannot expose installment field " + label)

def ui_label(node):
    # Accessibility may add directional marks to RTL currency formatting.
    raw = node.get("text") or node.get("content-desc") or ""
    return " ".join(re.sub(r"[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", raw).split())


def sale_debt_button(nodes, balance):
    headings = [node for node in nodes if ui_label(node).startswith(CUSTOMER + " ")]
    if not headings:
        return None
    assert len(headings) == 1, "Purchase customer appears more than once"
    heading = headings[0]
    assert ui_label(heading) == f"{CUSTOMER} {balance} ر.س", "Incorrect purchase customer balance"
    parent = {child: node for node in nodes for child in node}
    customer = parent.get(heading)
    section = parent.get(customer)
    if customer is None or section is None:
        return None
    section_labels = [ui_label(node) for node in section.iter("node")]
    if "ذمم أقساط المبيعات" not in section_labels:
        return None
    assert section_labels.count(SALE) == 1, "Sale registration missing or duplicated in Debts"
    assert section_labels.count("تسجيل خطة ·") == 1, "Expected one registration movement"
    labels = [ui_label(node) for node in customer.iter("node")]
    assert labels.index("تسجيل خطة ·") + 1 == labels.index(SALE), "Wrong registration reference"
    assert any(re.fullmatch(r"\d{4}-\d{2}-\d{2}", label) for label in labels), "Missing registration date"
    assert labels.count(f"عند التسجيل: {REGISTERED} ر.س") == 1, "Original registration amount changed"
    assert labels.count(f"المتبقي: {balance} ر.س") == 1, "Incorrect registration remaining balance"
    controls = [node for node in customer.iter("node") if ui_label(node) == "متابعة في الأقساط"]
    assert len(controls) == 1, "Expected exactly one link to the registered sale"
    button = controls[0]
    return button if button.get("clickable") == "true" and button.get("enabled") == "true" else None


def sale_detail_heading(nodes):
    expected = f"{SALE} · {MERCHANT}"
    exact = [node for node in nodes if ui_label(node) == expected]
    if exact:
        assert len(exact) == 1, "Ambiguous purchase plan detail title"
        return exact[0]
    # A WebView may expose individual text runs, not the combined heading.
    for node in nodes:
        if [ui_label(child) for child in node] == [SALE, "·", MERCHANT]:
            return node
    return None


def find_sale_ui(match, description):
    # Acknowledged section navigation resets scroll to the top. Offscreen
    # Android nodes have zero bounds, even when the full XML contains them.
    for step in range(20):
        nodes = p.nodes()
        view = next((node for node in nodes if p.visible(node) and node.get("class") == "android.webkit.WebView"), None)
        x1, y1, x2, y2 = t.bounds(view) if view is not None else (0, 0, 0, 0)
        assert y2 > y1, "No Android WebView for purchase installment acceptance"
        h = y2 - y1
        node = match(nodes)
        reverse = step >= 10
        if node is not None and p.visible(node):
            _, top, _, bottom = t.bounds(node)
            if top >= y1 + .13*h and bottom <= y1 + .86*h:
                return node
            reverse = top < y1 + .13*h
        x = (x1 + x2)//2
        a, b = y1 + int(.73*h), y1 + int(.38*h)
        if reverse:
            a, b = b, a
        p.shell("input", "swipe", str(x), str(a), str(x), str(b), "450")
        time.sleep(.4)
    return p.wait_for(lambda _nodes: None, description, timeout=0)


def verify_sale_snapshot(balance):
    d.debts_tab()
    follow = find_sale_ui(lambda nodes: sale_debt_button(nodes, balance), "sale registration and exact customer balance in Debts")
    p.tap(follow)
    p.wait_text("أقساط المبيعات")
    find_sale_ui(sale_detail_heading, "same purchase plan detail title after Debts shortcut")


def check_sales_debt_projection():
    e.open_vault("1,234.56")
    before = p.envelope()
    e.entries_tab()
    tap("بيع بالتقسيط")
    p.wait_text("أقساط المبيعات")
    t.locate("مرجع البيع الفريد")
    tap("العودة إلى الحركات المالية")
    p.wait_text("الحركات المالية")
    assert p.envelope() == before, "Returning from a new sale rewrote the vault"
    tap("بيع بالتقسيط")
    t.locate("مرجع البيع الفريد")
    enter_sale_field("مرجع البيع الفريد","OfflineSale9271")
    enter_sale_field("العميل",CUSTOMER)
    enter_sale_field("التاجر",MERCHANT)
    enter_sale_field("السعر النقدي (ر.س)","10000")
    enter_sale_field("الدفعة المقدمة (ر.س)","2000","0")
    enter_sale_field("زيادة متفق عليها (%)","5","0")
    tap("معاينة الجدول")
    assert p.envelope()==before,"Preview wrote a purchase plan prior to approval"
    created = save("اعتماد وحفظ","create actual sales installment plan")
    assert SALE not in created and CUSTOMER not in created
    verify_sale_snapshot("٨٬٥٠٠٫٠٠")
    assert p.envelope()==created,"Reading debt projection rewrote the vault"
    enter_sale_field("الدفعة (ر.س)","500")
    committed = save("تسجيل الدفعة","collect actual sales installment partial")
    verify_sale_snapshot("٨٬٠٠٠٫٠٠")
    assert p.envelope()==committed
    e.open_vault("1,234.56")
    verify_sale_snapshot("٨٬٠٠٠٫٠٠")
    assert p.envelope()==committed
    d.balance("1,234.56")
    print("PASS: actual offline purchase plan launches from movements, registers in Debts, opens the same schedule, partial 500 changes 8500 to 8000, survives restart and wallet stays unchanged.")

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
    check_sales_debt_projection()

if __name__=="__main__":
    main(sys.argv[1])
