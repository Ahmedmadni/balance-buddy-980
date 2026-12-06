import { debtOutstandingMinor, validateLedger, type LocalLedger } from "./ledger";

/** Pure planning only: no saved schedule, cash movement, or new vault schema.
 * Monthly due dates retain the original day, clamped to each month's end.
 * Existing net settlements are allocated oldest installment first for display. */
export function projectDebtInstallments(ledger: LocalLedger, debtId: string, count: number, firstDue: string, asOf: string) {
  const current = validateLedger(ledger);
  const debt = current.debts.find(d => d.id === debtId);
  if (!debt) throw new Error("الدين المطلوب غير موجود.");
  const date = (s: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("تاريخ غير صحيح.");
    const d = new Date(s + "T00:00:00Z");
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== s || d.getUTCFullYear() < 1000)
      throw new Error("تاريخ غير صحيح.");
    return d;
  };
  const start = date(firstDue);
  date(asOf);
  if (!Number.isSafeInteger(count) || count < 1 || count > 600 || count > debt.amountMinor)
    throw new Error("عدد الأقساط غير صحيح.");
  const total = BigInt(debt.amountMinor), n = BigInt(count);
  const base = total / n, remainder = total % n;
  let paid = total - BigInt(debtOutstandingMinor(current, debtId));
  return Array.from({length: count}, (_, i) => {
    const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth()+i, 1));
    const year = month.getUTCFullYear();
    if (year > 9999) throw new Error("تاريخ خارج الحدود.");
    const lastDay = new Date(Date.UTC(year, month.getUTCMonth()+1, 0)).getUTCDate();
    month.setUTCDate(Math.min(start.getUTCDate(), lastDay));
    const dueDate = month.toISOString().slice(0,10);
    const amount = base + (BigInt(i) < remainder ? 1n : 0n);
    const allocated = paid < amount ? paid : amount;
    paid -= allocated;
    const remainingMinor = Number(amount - allocated);
    const status = remainingMinor === 0 ? "paid" : dueDate < asOf ? "overdue" : allocated > 0n ? "partial" : "pending";
    return {number: i+1, dueDate, amountMinor: Number(amount), paidMinor: Number(allocated), remainingMinor, status};
  });
}
