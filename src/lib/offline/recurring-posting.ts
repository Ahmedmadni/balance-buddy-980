import { appendEntry, validateLedger, type LocalLedger } from "./ledger";
import { classifyRecurringOccurrences, recurringOccurrenceKey, type RecurringOccurrence } from "./recurring-occurrence";
import { projectRecurringEntries, type RecurringTerms } from "./recurring-projection";
import { installmentCivilDate } from "./installment-terms";

export async function recurringEntryId(row: RecurringOccurrence): Promise<string> {
  const bytes = new TextEncoder().encode(recurringOccurrenceKey(row));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "rec:" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

/** Match the same deterministic ID used by posting, directly against the
 * authenticated ledger snapshot. A conflicting imported/corrected entry must
 * block the preview rather than advertise another payable occurrence. */
function assertMatchingEntry(entry: LocalLedger["entries"][number], row: RecurringOccurrence) {
  if (entry.walletId !== row.walletId || entry.kind !== row.kind || entry.date !== row.date)
    throw new Error("تعارض معرّف الاستحقاق الدوري.");
}

export async function classifyRecurringOccurrencesFromLedger<T extends RecurringOccurrence>(
  ledger: LocalLedger, rows: readonly T[], asOf: string,
) {
  const current = validateLedger(ledger);
  // Capture the input before any digest awaits, and validate every row even
  // when it repeats an earlier occurrence key.
  const captured = rows.map(row => ({ ...row }));
  const classified = classifyRecurringOccurrences(captured, new Set(), asOf);
  const walletIds = new Set(current.wallets.map(wallet => wallet.id));
  const entries = new Map(current.entries.map(entry => [entry.id, { ...entry }]));
  const postedKeys = new Set<string>();
  const walletByKey = new Map<string, string>();
  for (const row of captured) {
    if (!walletIds.has(row.walletId)) throw new Error("المحفظة المرتبطة بالاستحقاق غير موجودة.");
    const key = recurringOccurrenceKey(row);
    const previous = walletByKey.get(key);
    if (previous !== undefined && previous !== row.walletId)
      throw new Error("تعارض معرّف الاستحقاق الدوري.");
    walletByKey.set(key, row.walletId);
  }
  for (const { row, key } of classified) {
    const existing = entries.get(await recurringEntryId(row));
    if (!existing) continue;
    assertMatchingEntry(existing, row);
    postedKeys.add(key);
  }
  return classifyRecurringOccurrences(captured, postedKeys, asOf);
}

/** Manual confirmation boundary: derive the requested occurrence anew from
 * current terms, never trust a displayed row with an edited amount or date.
 * This prepares a snapshot only; the caller still owns the session write lock. */
export async function prepareDueRecurringPosting(
  ledger: LocalLedger, terms: RecurringTerms, dueDate: string, asOf: string, createdAt: string,
) {
  const current = projectDueRecurringOccurrence(ledger, terms, dueDate, asOf);
  if (!current) throw new Error("لم يعد هذا التاريخ استحقاقًا دوريًا صالحًا.");
  return prepareRecurringPosting(ledger, current, createdAt);
}

function projectDueRecurringOccurrence(
  ledger: LocalLedger, terms: RecurringTerms, dueDate: string, asOf: string,
) {
  const due = installmentCivilDate(dueDate);
  const today = installmentCivilDate(asOf);
  if (due.getTime() > today.getTime()) throw new Error("لم يحن موعد الاستحقاق الدوري.");
  const rows = projectRecurringEntries(ledger, terms, dueDate, dueDate);
  return rows.length === 1 ? rows[0] : undefined;
}

export type ReviewedRecurringOccurrence = RecurringOccurrence & { note: string; categoryId?: string };

/** At the UI confirmation boundary, require the latest projected occurrence to
 * still match what the owner reviewed. An edit never silently changes the
 * amount, wallet, direction, category or description that will be posted.
 * Invoke inside the vault's normal write lock using its latest ledger/terms. */
export function prepareReviewedRecurringPosting(
  ledger: LocalLedger, terms: RecurringTerms, review: ReviewedRecurringOccurrence,
  asOf: string, createdAt: string,
) {
  const reviewed = { ...review };
  const current = projectDueRecurringOccurrence(ledger, terms, reviewed.date, asOf);
  if (!current || current.templateId !== reviewed.templateId || current.walletId !== reviewed.walletId ||
      current.kind !== reviewed.kind || current.amountMinor !== reviewed.amountMinor ||
      current.note !== reviewed.note || current.categoryId !== reviewed.categoryId)
    throw new Error("تغيّر الاستحقاق الدوري. راجع بياناته ثم أعد التأكيد.");
  return prepareRecurringPosting(ledger, current, createdAt);
}

/** Pure snapshot preparation. Caller must serialize and commit against the latest vault revision. */
export async function prepareRecurringPosting(
  ledger: LocalLedger,
  row: RecurringOccurrence & { note: string; categoryId?: string },
  createdAt: string,
): Promise<{ ledger: LocalLedger; alreadyPosted: boolean }> {
  const current = validateLedger(ledger);
  const request = { ...row };
  const id = await recurringEntryId(request);
  const existing = current.entries.find(entry => entry.id === id);
  if (existing) {
    assertMatchingEntry(existing, request);
    return { ledger: current, alreadyPosted: true };
  }
  return {
    ledger: appendEntry(current, {
      id, walletId: request.walletId, kind: request.kind, date: request.date,
      amountMinor: request.amountMinor, note: request.note, createdAt,
      ...(request.categoryId === undefined ? {} : { categoryId: request.categoryId }),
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
