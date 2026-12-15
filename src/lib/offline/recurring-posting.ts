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

/** Serialize recurring writes through a single coordinator per vault session.
 * The adapter must share the vault's normal write lock and enforce revision
 * checks on commit; this queue alone cannot coordinate other writers. */
export function createRecurringPostingQueue(
  read: () => LocalLedger,
  commit: (expected: LocalLedger, next: LocalLedger) => Promise<void>,
) {
  let tail: Promise<unknown> = Promise.resolve();
  return (row: RecurringOccurrence & { note: string; categoryId?: string }, createdAt: string) => {
    const request = { ...row };
    const task = tail.then(async () => {
      const expected = read();
      const result = await prepareRecurringPosting(expected, request, createdAt);
      if (!result.alreadyPosted) await commit(expected, result.ledger);
      return result.alreadyPosted;
    });
    tail = task.catch(() => undefined);
    return task;
  };
}
