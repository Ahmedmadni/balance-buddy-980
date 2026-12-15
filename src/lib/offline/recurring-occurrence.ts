import type { RecurringTerms } from "./recurring-projection";

export interface RecurringOccurrence {
  templateId: string;
  date: string;
  walletId: string;
  kind: "income" | "expense";
  amountMinor: number;
}

function isValidCivilDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
}

/**
 * Stable, local-only identity for one projected occurrence.
 * It intentionally excludes mutable note/category text so editing metadata
 * cannot create a second occurrence for the same template/date.
 */
export function recurringOccurrenceKey(row: RecurringOccurrence): string {
  if (!row.templateId.trim() || !isValidCivilDate(row.date) ||
      !row.walletId.trim() || !Number.isSafeInteger(row.amountMinor) ||
      row.amountMinor < 1 || (row.kind !== "income" && row.kind !== "expense")) {
    throw new Error("معرّف الاستحقاق الدوري غير صالح.");
  }
  const encode = (value: string) => encodeURIComponent(value.trim());
  return ["rasd-recurring-v1", encode(row.templateId), row.date, encode(row.walletId), row.kind].join("|");
}

export function recurringOccurrenceKeyFromTerms(
  terms: Pick<RecurringTerms, "id" | "walletId" | "kind">,
  date: string,
): string {
  return recurringOccurrenceKey({
    templateId: terms.id,
    date,
    walletId: terms.walletId,
    kind: terms.kind,
    amountMinor: 1,
  });
}

export function filterUnpostedOccurrences<T extends RecurringOccurrence>(
  rows: readonly T[],
  postedKeys: ReadonlySet<string>,
): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = recurringOccurrenceKey(row);
    if (postedKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type RecurringOccurrenceStatus = "posted" | "overdue" | "due" | "upcoming";

/** Read-only classification; never posts or modifies a wallet. */
export function classifyRecurringOccurrences<T extends RecurringOccurrence>(
  rows: readonly T[],
  postedKeys: ReadonlySet<string>,
  asOf: string,
): { row: T; key: string; status: RecurringOccurrenceStatus }[] {
  if (!isValidCivilDate(asOf)) throw new Error("تاريخ الاستحقاق المرجعي غير صالح.");
  const seen = new Set<string>();
  const result: { row: T; key: string; status: RecurringOccurrenceStatus }[] = [];
  for (const row of rows) {
    const key = recurringOccurrenceKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    const status = postedKeys.has(key) ? "posted" : row.date < asOf ? "overdue" : row.date === asOf ? "due" : "upcoming";
    result.push({ row, key, status });
  }
  return result;
}
