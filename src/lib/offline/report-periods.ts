import type { LocalEntry, LocalCategory } from "./ledger";

export type ReportPeriod = "weekly" | "monthly" | "annual";
export type DateRange = { start: string; endExclusive: string };
const DAY = 86_400_000;
function dateNumber(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("تاريخ التقرير غير صالح.");
  const n = Date.parse(value + "T00:00:00.000Z");
  if (!Number.isFinite(n) || new Date(n).toISOString().slice(0, 10) !== value)
    throw new Error("تاريخ التقرير غير صالح.");
  return n;
}
function dayString(n: number): string {
  const value = new Date(n).toISOString().slice(0, 10);
  dateNumber(value);
  return value;
}

/** Date-only civil arithmetic, independent of UTC offset or DST.
 * asOf is the user's local calendar date, not a timestamp.
 * The exclusive end avoids overlapping financial periods.
 */
export function reportPeriod(asOf: string, period: ReportPeriod,
  previous = false, weekStartsOn = 0): DateRange {
  const n = dateNumber(asOf);
  if (!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6)
    throw new Error("بداية الأسبوع غير صالحة.");
  let start: number, end: number;
  if (period === "weekly") {
    start = n - ((new Date(n).getUTCDay() - weekStartsOn + 7) % 7) * DAY;
    end = start + 7 * DAY;
    if (previous) { end = start; start -= 7 * DAY; }
  } else if (period === "monthly" || period === "annual") {
    const d = new Date(n);
    d.setUTCDate(1);
    if (period === "annual") d.setUTCMonth(0);
    const months = period === "annual" ? 12 : 1;
    if (previous) d.setUTCMonth(d.getUTCMonth() - months);
    start = d.getTime();
    d.setUTCMonth(d.getUTCMonth() + months);
    end = d.getTime();
  } else throw new Error("فترة التقرير غير صالحة.");
  return { start: dayString(start), endExclusive: dayString(end) };
}

function safeMinor(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER))
    throw new Error("إجمالي التقرير يتجاوز نطاق الدقة الحسابية.");
  return Number(value);
}

/** Current ledger income and expense only; opening balances and debts
 * are not cash movements. Future transfer support must exclude internal transfers.
 */
export function summarizeReport(entries: readonly LocalEntry[], range: DateRange) {
  const start = dateNumber(range.start), end = dateNumber(range.endExclusive);
  if (start >= end) throw new Error("نطاق التقرير غير صالح.");
  let income = 0n, expense = 0n, count = 0;
  for (const entry of entries) {
    const day = dateNumber(entry.date);
    if (day < start || day >= end) continue;
    if (!Number.isSafeInteger(entry.amountMinor) || entry.amountMinor <= 0)
      throw new Error("مبلغ العملية غير صالح.");
    if (entry.kind === "income") income += BigInt(entry.amountMinor);
    else if (entry.kind === "expense") expense += BigInt(entry.amountMinor);
    else throw new Error("نوع العملية غير صالح.");
    count++;
  }
  return { incomeMinor: safeMinor(income), expenseMinor: safeMinor(expense),
    netMinor: safeMinor(income - expense), count };
}

/** Local device calendar date, including around midnight in non-UTC zones. */
export function localCivilDate(date: Date): string {
  const value = [String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  dateNumber(value);
  return value;
}

/** An ongoing period is only a preview through the selected civil day. */
export function reportPreviewRange(asOf: string, period: ReportPeriod,
  previous = false, weekStartsOn = 0): DateRange {
  const range = reportPeriod(asOf, period, previous, weekStartsOn);
  return previous ? range : {
    start: range.start,
    endExclusive: dayString(Math.min(dateNumber(range.endExclusive), dateNumber(asOf) + DAY)),
  };
}

export function inclusiveReportEnd(range: DateRange): string {
  const start = dateNumber(range.start), end = dateNumber(range.endExclusive);
  if (start >= end) throw new Error("نطاق التقرير غير صالح.");
  return dayString(end - DAY);
}

/** Exact decimal formatting even near the safe integer limit. */
export function formatReportMinor(amount: number): string {
  if (!Number.isSafeInteger(amount)) throw new Error("مبلغ التقرير غير صالح.");
  const n = BigInt(amount), absolute = n < 0n ? -n : n;
  return (n < 0n ? "-" : "") + (absolute / 100n).toLocaleString("en-US")
    + "." + (absolute % 100n).toString().padStart(2, "0") + " ر.س";
}

export type CategoryReportRow = {
  categoryId: string | null; name: string; kind: LocalEntry["kind"];
  amountMinor: number; count: number;
};
/** Partition the same civil period into mutually exclusive category buckets.
 * Unclassified entries remain visible, separately for income and expense.
 * Invalid references fail closed rather than disappearing into another bucket. */
export function summarizeCategories(entries: readonly LocalEntry[], categories: readonly LocalCategory[], range: DateRange): CategoryReportRow[] {
  const totals = summarizeReport(entries, range);
  const start = dateNumber(range.start), end = dateNumber(range.endExclusive);
  const lookup = new Map<string, LocalCategory>();
  for (const category of categories) {
    if (!category.id || lookup.has(category.id) || !category.name.trim() ||
        (category.kind !== "income" && category.kind !== "expense"))
      throw new Error("تصنيف التقرير غير صالح.");
    lookup.set(category.id, category);
  }
  type Bucket = Omit<CategoryReportRow,"amountMinor"> & {amount: bigint};
  const buckets = new Map<string, Bucket>();
  for (const entry of entries) {
    const day = dateNumber(entry.date);
    if (day < start || day >= end) continue;
    const category = entry.categoryId === undefined ? undefined : lookup.get(entry.categoryId);
    if (entry.categoryId !== undefined && (!category || category.kind !== entry.kind))
      throw new Error("ارتباط التصنيف بالحركة غير صالح.");
    const key = category ? "category:" + category.id : "unclassified:" + entry.kind;
    const bucket = buckets.get(key) ?? {categoryId:category?.id ?? null,
      name:category?.name ?? "غير مصنف",kind:entry.kind,amount:0n,count:0};
    bucket.amount += BigInt(entry.amountMinor);
    bucket.count++;
    buckets.set(key,bucket);
  }
  const rows = [...buckets.values()].map(({amount,...row})=>({...row,amountMinor:safeMinor(amount)}));
  const sum = (kind: LocalEntry["kind"]) => rows.filter(r=>r.kind===kind).reduce((n,r)=>n+BigInt(r.amountMinor),0n);
  if (sum("income") !== BigInt(totals.incomeMinor) || sum("expense") !== BigInt(totals.expenseMinor) ||
      rows.reduce((n,r)=>n+r.count,0) !== totals.count) throw new Error("إجماليات التصنيفات غير متطابقة.");
  return rows.sort((a,b)=>a.kind===b.kind
    ? (b.amountMinor>a.amountMinor?1:b.amountMinor<a.amountMinor?-1:0) ||
      (a.categoryId??"").localeCompare(b.categoryId??"")
    : a.kind==="income"?-1:1);
}
