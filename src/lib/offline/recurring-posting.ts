import { appendEntry, validateLedger, type LocalLedger } from "./ledger";
import { recurringOccurrenceKey, type RecurringOccurrence } from "./recurring-occurrence";

export async function recurringEntryId(row: RecurringOccurrence): Promise<string> {
  const bytes = new TextEncoder().encode(recurringOccurrenceKey(row));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "rec:" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

/** Pure snapshot preparation. Caller must serialize and commit against the latest vault revision. */
export async function prepareRecurringPosting(
  ledger: LocalLedger,
  row: RecurringOccurrence & { note: string; categoryId?: string },
  createdAt: string,
): Promise<{ ledger: LocalLedger; alreadyPosted: boolean }> {
  const current = validateLedger(ledger);
  const id = await recurringEntryId(row);
  const existing = current.entries.find(entry => entry.id === id);
  if (existing) {
    if (existing.walletId !== row.walletId || existing.kind !== row.kind || existing.date !== row.date)
      throw new Error("تعارض معرّف الاستحقاق الدوري.");
    return { ledger: current, alreadyPosted: true };
  }
  return {
    ledger: appendEntry(current, {
      id, walletId: row.walletId, kind: row.kind, date: row.date,
      amountMinor: row.amountMinor, note: row.note, createdAt,
      ...(row.categoryId === undefined ? {} : { categoryId: row.categoryId }),
    }),
    alreadyPosted: false,
  };
}
