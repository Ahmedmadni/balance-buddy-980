import { latinDecimalInput } from "../src/lib/number-format";
import "./installment-sales.css";
import { formatInstallmentMinor as sar } from "../src/lib/offline/installment-debt-projection";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { applyInstallmentCommand, createInstallmentPlan, installmentCustomerKey, summarizeInstallmentPlan,
  type InstallmentPlan, type InstallmentTerms } from "../src/lib/offline/installment-contracts";

import type { LocalInstallmentRecord } from "../src/lib/offline/purchase-installment-records";
export type { LocalInstallmentRecord };
type LinkedCustomer = { id: string; name: string };
type Props = { startCreate?: boolean; createOnly?: boolean; linkedCustomer?: LinkedCustomer; onCreated?: (planId: string) => void; records: readonly LocalInstallmentRecord[]; today: string; focusPlanId?: string; allowCreate?: boolean; allowMutations?: boolean;
  save: (change: (records: readonly LocalInstallmentRecord[]) => LocalInstallmentRecord[]) => Promise<void> };
const statusText = { paid: "مسدد", overdue: "متأخر", due: "مستحق اليوم", upcoming: "قادم", cancelled: "ملغى", active: "نشط" };
const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();
type PlanSummary = ReturnType<typeof summarizeInstallmentPlan>;

function PreviewAmounts({ title, amounts }: { title: string; amounts: readonly (readonly [string, number, boolean?])[] }) {
  return <section className="rasd-sales-preview-group">
    <h4>{title}</h4>
    <dl>{amounts.map(([label, value, highlight]) => <div key={label} className={highlight ? "rasd-sales-preview-total" : undefined}>
      <dt>{label}</dt><dd><bdi>{sar(value)}</bdi> <span>ر.س</span></dd>
    </div>)}</dl>
  </section>;
}
function numeric(value: FormDataEntryValue | null, label: string, scale: number) {
  const s = latinDecimalInput(String(value ?? "").trim());
  if (!(scale === 1 ? /^\d{1,10}$/ : /^\d{1,10}(\.\d{1,2})?$/).test(s)) throw new Error("تحقق من " + label);
  const [major, fraction = ""] = s.split(".");
  return Number(major) * scale + (scale === 1 ? 0 : Number(fraction.padEnd(2, "0")));
}

function readTerms(data: FormData, contactId?: string): InstallmentTerms {
  const get = (key: string) => String(data.get(key) ?? "").trim();
  return { ...(contactId ? { customerContactId: contactId } : {}), saleId: get("sale"), customerId: get("customer"), saleMinor: numeric(data.get("salePrice"), "السعر", 100),
    downPaymentMinor: numeric(data.get("down"), "الدفعة المقدمة", 100), markupBps: numeric(data.get("markup"), "النسبة", 100),
    installmentCount: numeric(data.get("n"), "عدد الأقساط", 1), firstDueDate: get("first"),
    cadence: get("cadence") === "weekly" ? "weekly" : "monthly" };
}

function normalizeDecimalField(event: FormEvent<HTMLInputElement>) {
  const field = event.currentTarget;
  const value = latinDecimalInput(field.value);
  if (value !== field.value) field.value = value;
}

function TermsForm({ submit, terms, merchant, today, busy, linkedCustomer }: { linkedCustomer?: LinkedCustomer; submit: (e: FormEvent<HTMLFormElement>) => void;
  terms?: InstallmentTerms; merchant?: string; today: string; busy: boolean }) {
  return <form onSubmit={submit}><fieldset disabled={busy}>
    <label>مرجع البيع الفريد <input name="sale" required maxLength={64} defaultValue={terms?.saleId} readOnly={!!terms} /></label>
    <label>العميل <input name="customer" required maxLength={80} defaultValue={terms?.customerId ?? linkedCustomer?.name} readOnly={!!linkedCustomer || !!terms?.customerContactId} /></label>
    <label>التاجر <input name="merchant" required maxLength={80} defaultValue={merchant} readOnly={!!terms} /></label>
    <label>السعر النقدي (ر.س) <input name="salePrice" required inputMode="decimal" onInput={normalizeDecimalField} defaultValue={terms && terms.saleMinor / 100} /></label>
    <label>الدفعة المقدمة (ر.س) <input name="down" required inputMode="decimal" onInput={normalizeDecimalField} defaultValue={terms ? terms.downPaymentMinor / 100 : 0} /></label>
    <label>زيادة متفق عليها (%) <input name="markup" required inputMode="decimal" onInput={normalizeDecimalField} defaultValue={terms ? terms.markupBps / 100 : 0} /></label>
    <label>عدد الأقساط <input name="n" type="number" min={1} max={60} required defaultValue={terms?.installmentCount ?? 6} /></label>
    <label>الدورية <select name="cadence" defaultValue={terms?.cadence ?? "monthly"}><option value="monthly">شهري</option><option value="weekly">أسبوعي</option></select></label>
    <label>أول استحقاق <input name="first" type="date" min={today} required defaultValue={terms?.firstDueDate ?? today} /></label>
    <button type="submit">معاينة الجدول</button>
  </fieldset></form>;
}

export function LocalInstallments({ records, today, focusPlanId, allowCreate = true, allowMutations = true, createOnly = false, startCreate = false, linkedCustomer, onCreated, save }: Props) {
  const [selected, select] = useState(focusPlanId);
  const selectedPanel = useRef<HTMLElement>(null);
  const createPanel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (startCreate && createPanel.current) {
      createPanel.current.open = true;
      createPanel.current.querySelector("input")?.focus();
    }
  }, [startCreate]);
  useEffect(() => {
    if (focusPlanId) { select(focusPlanId); selectedPanel.current?.focus(); }
  }, [focusPlanId]);
  const [query, search] = useState("");
  const [filter, setFilter] = useState("all");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [amount, setAmount] = useState("");
  const pendingPayment = useRef<{ key: string; id: string } | undefined>(undefined);
  const [editing, edit] = useState(false);
  const [cancelPending, setCancelPending] = useState(false);
  const [preview, setPreview] = useState<{ record: LocalInstallmentRecord; old?: InstallmentPlan; commandId: string }>();
  const rows = records.map(record => ({ ...record, summary: summarizeInstallmentPlan(record.plan,
    record.plan.createdDate > today ? record.plan.createdDate : today) }));
  const futureCount = rows.filter(row => row.plan.createdDate > today).length;
  const active = rows.find(x => x.plan.id === selected);
  const alertCount = rows.filter(x => x.plan.createdDate <= today && x.summary.dueMinor > 0).length;
  const outstanding = rows.filter(x => x.plan.createdDate <= today && x.summary.status === "active" &&
    normalize([x.merchant, x.summary.terms.customerId, x.summary.terms.saleId].join(" ")).includes(normalize(query)));
  const groups = (side: "merchant" | "customer") => {
    const totals = new Map<string, { name: string; balance: bigint }>();
    for (const x of outstanding) {
      const name = side === "merchant" ? x.merchant : x.summary.terms.customerId;
      const key = side === "merchant" ? name : installmentCustomerKey(x.summary.terms);
      totals.set(key, { name, balance: (totals.get(key)?.balance ?? 0n) + BigInt(x.summary.balanceMinor) });
    }
    return [...totals].sort(([, a], [, b]) => a.name.localeCompare(b.name, "ar"));
  };

  async function action(fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMessage("");
    try { await fn(); } catch (error) { setMessage(error instanceof Error ? error.message : "تعذر الحفظ."); }
    finally { busyRef.current = false; setBusy(false); }
  }
  function previewTerms(e: FormEvent<HTMLFormElement>, old?: typeof active) {
    e.preventDefault();
    setPreview(undefined);
    try {
      const data = new FormData(e.currentTarget), terms = readTerms(data, old ? old.summary.terms.customerContactId : linkedCustomer?.id);
      if (linkedCustomer && !old) terms.customerId = linkedCustomer.name;
      if (terms.installmentCount > 60) throw new Error("الحد الأقصى 60 قسطًا.");
      const merchant = old?.merchant ?? String(data.get("merchant") ?? "").trim(), commandId = crypto.randomUUID();
      if (!merchant) throw new Error("أدخل التاجر.");
      const plan = old
        ? applyInstallmentCommand(old.plan, { id: commandId, kind: "edit", date: today, terms })
        : createInstallmentPlan({ id: crypto.randomUUID(), createdDate: today, ...terms }, commandId);
      setPreview({ record: { merchant, plan }, old: old?.plan, commandId });
      setMessage("");
    } catch (error) { setMessage((error as Error).message); }
  }
  function savePreview() {
    if (!preview) return;
    void action(async () => {
      const { record, old } = preview;
      await save(latest => {
        if (latest.some(x => x.plan.id === record.plan.id && JSON.stringify(x) === JSON.stringify(record))) return [...latest];
        const sale = normalize(record.plan.terms.saleId);
        if (latest.some(x => x.plan.id !== record.plan.id && normalize(x.plan.terms.saleId) === sale))
          throw new Error("مرجع البيع مسجل بالفعل.");
        if (!old) return [...latest, record];
        const current = latest.find(x => x.plan.id === old.id);
        if (!current || JSON.stringify(current.plan) !== JSON.stringify(old)) throw new Error("تغيرت الخطة. راجع جدولًا محدثًا.");
        return latest.map(x => x.plan.id === old.id ? record : x);
      });
      select(record.plan.id); setPreview(undefined); edit(false); setMessage("تم حفظ الخطة.");
      if (!old) onCreated?.(record.plan.id);
    });
  }
  function postPayment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!active) return;
    const planId = active.plan.id;
    void action(async () => {
      const amountMinor = numeric(amount, "مبلغ الدفعة", 100);
      if (amountMinor === 0) throw new Error("أدخل مبلغًا أكبر من صفر.");
      const key = [planId, today, amountMinor].join("/");
      if (pendingPayment.current?.key !== key) pendingPayment.current = { key, id: crypto.randomUUID() };
      const id = pendingPayment.current.id;
      await save(latest => {
        if (!latest.some(x => x.plan.id === planId)) throw new Error("الخطة غير موجودة.");
        return latest.map(x => x.plan.id === planId
        ? {...x, plan: applyInstallmentCommand(x.plan, { id, kind: "payment", date: today, amountMinor })} : x); });
      pendingPayment.current = undefined; setAmount(""); setMessage("تم تسجيل الدفعة للأقدم أولًا.");
    });
  }
  function cancel() {
    if (!active || !cancelPending) return;
    const planId = active.plan.id, id = crypto.randomUUID();
    void action(async () => {
      await save(latest => latest.map(x => x.plan.id === planId ? {...x, plan: applyInstallmentCommand(x.plan, { id, kind: "cancel", date: today })} : x));
      setCancelPending(false); setMessage("أُلغيت الخطة مع الاحتفاظ بالسجل.");
    });
  }
  const matching = rows.filter(x => normalize([x.merchant, x.summary.terms.customerId, x.summary.terms.saleId].join(" ")).includes(normalize(query)) &&
    (filter === "all" || x.plan.createdDate <= today && (filter === "due" && x.summary.dueMinor > 0 || filter === "overdue" && x.summary.overdueMinor > 0 || filter === x.summary.status)));

  function schedule(s: PlanSummary, isPreview = false) {
    return <>{isPreview ? <>
      <PreviewAmounts title="ملخص الاتفاق" amounts={[
        ["السعر النقدي (أساس الحساب)", s.terms.saleMinor], ["المقدمة", s.terms.downPaymentMinor],
        ["الأصل بعد المقدمة", s.principalMinor], ["الزيادة الثابتة", s.markupMinor],
        ["إجمالي الاتفاق", s.grossAgreementMinor], ["إجمالي جدول الأقساط", s.totalMinor, true],
      ]} />
      <PreviewAmounts title="حالة السداد" amounts={[
        ["المسدّد", s.paidMinor], ["المتبقي", s.balanceMinor, true],
        ["المستحق", s.dueMinor], ["المتأخر", s.overdueMinor],
      ]} />
      <h4>جدول الأقساط</h4>
    </> : <>
      <p>أساس الحساب (السعر النقدي): {sar(s.terms.saleMinor)} · المقدمة: {sar(s.terms.downPaymentMinor)} · أصل المبلغ بعد المقدمة: {sar(s.principalMinor)} ر.س</p><p>الزيادة الثابتة: {sar(s.markupMinor)} · إجمالي الاتفاق: {sar(s.grossAgreementMinor)} · إجمالي جدول الأقساط: {sar(s.totalMinor)} ر.س</p>
      <p>المسدّد: {sar(s.paidMinor)} · المتبقي: {sar(s.balanceMinor)} · المستحق: {sar(s.dueMinor)} · المتأخر: {sar(s.overdueMinor)} ر.س</p>
    </>}
      <p className="rasd-sales-schedule-hint">حرّك الجدول أفقيًا لعرض باقي الأعمدة.</p>
      <div className="rasd-sales-schedule" role="region" aria-label="جدول الأقساط" tabIndex={0}><table><thead><tr><th>الاستحقاق</th><th>القسط</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th></tr></thead><tbody>
        {s.schedule.map(row => <tr key={row.id}><td><time dateTime={row.dueDate}>{row.dueDate}</time></td>
          <td>{sar(row.amountMinor)}</td><td>{sar(row.paidMinor)}</td><td>{sar(row.balanceMinor)}</td><td>{row.paidMinor > 0 && row.balanceMinor > 0 && row.status !== "cancelled" ? "مسدد جزئيًا · " : ""}{statusText[row.status]}</td></tr>)}
      </tbody></table></div></>;
  }
  return <section className="rasd-sales" dir="rtl" lang="ar" aria-labelledby="local-installments-heading">
    {!createOnly && <><header className="rasd-sales-heading">
      <div><h2 id="local-installments-heading">أقساط المبيعات</h2>
      <p>سجّل خطة، وتابع الاستحقاقات والدفعات من مكان واحد.</p></div>
      {allowCreate && <a className="rasd-sales-control" href="#rasd-sales-create" onClick={e => {
        e.preventDefault();
        const target = e.currentTarget.closest("section")?.querySelector<HTMLDetailsElement>("#rasd-sales-create");
        if (target) { target.open = true; target.scrollIntoView({ block: "start" }); target.querySelector("input")?.focus(); }
      }}>+ خطة جديدة</a>}
    </header>
    <div className="rasd-sales-metrics">
      <div><small>المتبقي حسب البحث</small><strong>{sar(outstanding.reduce((n, row) => n + BigInt(row.summary.balanceMinor), 0n))} ر.س</strong></div>
      <div><small>خطط لها مستحق حتى {today}</small><strong>{alertCount}</strong></div>
    </div>
    {futureCount > 0 && <p>هناك {futureCount} خطط بتاريخ تسجيل لاحق. المعاينة متاحة، والحركة لا تُحسب ضمن رصيد اليوم.</p>}
    <p className="rasd-sales-hint">الزيادة تُحسب مرة واحدة على كامل السعر النقدي قبل المقدمة. لا تتحرك أرصدة المحافظ.</p>
    </>}<p role="status">{message}</p>
    {!createOnly && <>
    <div className="rasd-sales-filters">
    <label>بحث بالمرجع أو العميل أو التاجر <input value={query} onChange={e => search(e.target.value)} /></label>
    <label>فلتر الخطط <select value={filter} onChange={e => setFilter(e.target.value)}>
      <option value="all">الكل</option><option value="due">لها مستحق</option><option value="overdue">متأخرة</option>
      <option value="active">نشطة</option><option value="paid">مسددة</option><option value="cancelled">ملغاة</option>
    </select></label></div>
    {!matching.length && <p>لا توجد خطط مطابقة.</p>}
    <ul className="rasd-sales-cards">{matching.map(x => <li key={x.plan.id}><button type="button" aria-pressed={x.plan.id === selected} disabled={busy} onClick={() => {
      select(x.plan.id); edit(false); setCancelPending(false); setPreview(undefined); setAmount(""); setMessage("");
    }}><span><strong><bdi>{x.summary.terms.customerId}</bdi></strong><small><bdi>{x.summary.terms.saleId}</bdi> · {x.merchant}</small></span><span><strong>{sar(x.summary.balanceMinor)} ر.س</strong><small>{x.plan.createdDate > today ? "لاحقة" : statusText[x.summary.status]}</small></span></button></li>)}</ul>
    <details><summary>الأرصدة حسب العميل والتاجر</summary><h3>حسب العميل</h3><ul>{groups("customer").map(([k,v]) => <li key={k}>{v.name}: {sar(v.balance)} ر.س</li>)}</ul>
      <h3>حسب التاجر</h3><ul>{groups("merchant").map(([k,v]) => <li key={k}>{v.name}: {sar(v.balance)} ر.س</li>)}</ul></details>
    {active && <article className="rasd-sales-detail" key={active.plan.id} ref={selectedPanel} tabIndex={-1}><h3>{active.summary.terms.saleId} · {active.merchant}</h3>{schedule(active.summary)}
      {allowMutations && active.summary.status === "active" && active.plan.createdDate <= today && <>
        <form onSubmit={postPayment}><label>الدفعة (ر.س) <input required value={amount} inputMode="decimal" onChange={e => setAmount(latinDecimalInput(e.target.value))} /></label>
          <button disabled={busy} type="submit">تسجيل الدفعة</button></form>
        <button disabled={busy || active.plan.commands.some(x => x.kind === "payment")} onClick={() => { edit(!editing); setPreview(undefined); }}>تعديل قبل الدفعات</button>
        <button disabled={busy || active.plan.commands.some(x => x.kind === "payment")} onClick={() => setCancelPending(!cancelPending)}>إلغاء الخطة</button>
        {cancelPending && <button disabled={busy} onClick={cancel}>تأكيد الإلغاء مع الاحتفاظ بالسجل</button>}
        {editing && <TermsForm terms={active.summary.terms} merchant={active.merchant} busy={busy} today={today}
          submit={e => previewTerms(e, active)} />}
      </>}
      {!!active.plan.commands.length && <details><summary>سجل عمليات الخطة</summary><ul>
        {active.plan.commands.map(c => <li key={c.id}>{c.date} · {c.kind === "payment" ? "دفعة: " + sar(c.amountMinor) + " ر.س" :
          c.kind === "edit" ? "تعديل" : c.kind === "cancel" ? "إلغاء" : "عكس دفعة"}</li>)}
      </ul></details>}
    </article>}</>}
    {allowCreate && <details id="rasd-sales-create" ref={createPanel} open={createOnly || undefined}><summary id={createOnly ? "local-installments-heading" : undefined}>إنشاء خطة أقساط</summary><TermsForm linkedCustomer={linkedCustomer} today={today} busy={busy} submit={e => previewTerms(e)} /></details>}
    {preview && <article className="rasd-sales-preview" aria-label="معاينة قبل الحفظ"><h3>معاينة قبل الحفظ</h3>{schedule(summarizeInstallmentPlan(preview.record.plan, today), true)}
      <div className="rasd-sales-preview-actions">
        <button disabled={busy} onClick={savePreview}>اعتماد وحفظ</button>
        <button disabled={busy} onClick={() => setPreview(undefined)}>رجوع دون حفظ</button>
      </div>
    </article>}
  </section>;
}
