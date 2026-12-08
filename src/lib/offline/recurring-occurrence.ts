import type { RecurringTerms } from "./recurring-projection";

export interface RecurringOccurrence {
  templateId: string;
  date: string;
  walletId: string;
  kind: "income" | "expense";
  amountMinor: number;
}

/**
 * Stable, local-only identity for one projected occurrence.
 * It intentionally excludes mutable note/category text so editing metadata
 * cannot create a second occurrence for the same template/date.
 */
export function recurringOccurrenceKey(row: RecurringOccurrence): string {
  if (!row.templateId.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !row.walletId.trim() || !Number.isSafeInteger(row.amountMinor) ||
      row.amountMinor < 1 || (row.kind !== "income" && row.kind !== "expense")) {
    throw new Error("معرّف الاستحقاق الدوري غير صالح.");
  }
  return ["rasd-recurring-v1", row.templateId, row.date, row.walletId, row.kind].join("|");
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
