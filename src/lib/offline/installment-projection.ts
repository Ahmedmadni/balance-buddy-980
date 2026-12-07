import { debtOutstandingMinor, validateLedger, type LocalLedger } from "./ledger";
import { buildInstallmentSchedule, installmentCivilDate } from "./installment-terms";

/** Pure projection: no cash movement or storage writes.
 * Monthly due dates retain the original day, clamped to each month's end.
 * Existing net settlements are allocated oldest installment first for display.
 * asOf classifies due dates against the current ledger, not a historical balance. */
export function projectDebtInstallments(ledger: LocalLedger, debtId: string, count: number, firstDue: string, asOf: string) {
  const current = validateLedger(ledger);
  const debt = current.debts.find(d => d.id === debtId);
  if (!debt) throw new Error("الدين المطلوب غير موجود.");
  installmentCivilDate(asOf);
  const schedule = buildInstallmentSchedule(debt.amountMinor, count, firstDue);
  let paid = BigInt(debt.amountMinor) - BigInt(debtOutstandingMinor(current, debtId));
  return schedule.map(item => {
    const amount = BigInt(item.amountMinor);
    const allocated = paid < amount ? paid : amount;
    paid -= allocated;
    const remainingMinor = Number(amount - allocated);
    const status = remainingMinor === 0 ? "paid" : item.dueDate < asOf ? "overdue" : allocated > 0n ? "partial" : "pending";
    return { ...item, paidMinor: Number(allocated), remainingMinor, status };
  });
}

/** Recompute from the stored terms and current net settlements, not cached amounts. */
export function projectSavedInstallments(ledger: LocalLedger, debtId: string, asOf: string) {
  const current = validateLedger(ledger);
  const plan = current.installmentPlans?.find(item=>item.debtId===debtId);
  if (!plan) throw new Error("خطة الأقساط غير موجودة.");
  return projectDebtInstallments(current, debtId, plan.count, plan.firstDue, asOf);
}
