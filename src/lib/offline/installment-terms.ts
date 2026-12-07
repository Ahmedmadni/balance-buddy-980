/** Pure installment terms, shared by projections and future vault validation.
 * No ledger mutation, cash movement, or storage dependency.
 */
export function installmentCivilDate(value: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error("تاريخ غير صحيح.");
  const date = new Date(value + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < 1000)
    throw new Error("تاريخ غير صحيح.");
  return date;
}

export function validateInstallmentTerms(amountMinor: number, count: number, firstDue: string): Date {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1)
    throw new Error("مبلغ الأقساط غير صحيح.");
  const start = installmentCivilDate(firstDue);
  if (!Number.isSafeInteger(count) || count < 1 || count > 600 || count > amountMinor)
    throw new Error("عدد الأقساط غير صحيح.");
  if (start.getUTCFullYear() * 12 + start.getUTCMonth() + count - 1 > 9999 * 12 + 11)
    throw new Error("تاريخ خارج الحدود.");
  return start;
}

export function buildInstallmentSchedule(amountMinor: number, count: number, firstDue: string) {
  const start = validateInstallmentTerms(amountMinor, count, firstDue);
  const total = BigInt(amountMinor), n = BigInt(count);
  const base = total / n, remainder = total % n;
  return Array.from({ length: count }, (_, i) => {
    const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const lastDay = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    month.setUTCDate(Math.min(start.getUTCDate(), lastDay));
    return {
      number: i + 1,
      dueDate: month.toISOString().slice(0, 10),
      amountMinor: Number(base + (BigInt(i) < remainder ? 1n : 0n)),
    };
  });
}
