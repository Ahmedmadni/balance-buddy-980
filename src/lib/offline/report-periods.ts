import type { LocalEntry } from "./ledger";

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
