import { describe, expect, test } from "bun:test";
import { emptyLedger, ledgerBalances, correctEntry, type LocalLedger } from "./ledger";
import { prepareRecurringPosting, recurringEntryId, createRecurringPostingQueue, classifyRecurringOccurrencesFromLedger, prepareDueRecurringPosting, prepareReviewedRecurringPosting } from "./recurring-posting";

import { createVault, sealVault, unlockWithDeviceKey } from "./crypto";
import { projectRecurringEntries, type RecurringTerms } from "./recurring-projection";

const stamp = "2027-01-01T00:00:00Z";
const base: LocalLedger = {...emptyLedger(), wallets:[{id:"w",name:"Synthetic",openingMinor:10000,createdAt:stamp}]};
const row = {templateId:"rent",walletId:"w",kind:"expense" as const,date:"2027-01-01",amountMinor:100,note:"Rent"};

describe("recurring posting snapshot", () => {
  test("retries against committed snapshot do not debit twice", async () => {
    const first = await prepareRecurringPosting(base,row,stamp);
    const retry = await prepareRecurringPosting(first.ledger,{...row,amountMinor:200},stamp);
    expect(first.alreadyPosted).toBe(false);
    expect(retry.alreadyPosted).toBe(true);
    expect(retry.ledger.entries.length).toBe(1);
    expect(ledgerBalances(retry.ledger)).toEqual(ledgerBalances(first.ledger));
    expect(base.entries).toEqual([]);
  });
  test("stable bounded entry IDs distinguish dates", async () => {
    const id = await recurringEntryId(row);
    expect(id.length).toBe(68);
    expect(await recurringEntryId({...row,date:"2027-02-01"})).not.toBe(id);
  });
  test("invalid wallet rejects without mutating original", async () => {
    await expect(prepareRecurringPosting(base,{...row,walletId:"missing"},stamp)).rejects.toThrow();
    expect(base.entries).toEqual([]);
  });
});

test("concurrent retries commit once and a failed write does not poison queue", async () => {
  let current = base;
  let writes = 0;
  let fail = true;
  const post = createRecurringPostingQueue(() => current, async (expected,next) => {
    if (expected !== current) throw new Error("stale");
    if (fail) { fail = false; throw new Error("disk"); }
    current = next;
    writes++;
  });
  await expect(post(row,stamp)).rejects.toThrow("disk");
  expect(current.entries.length).toBe(0);
  expect(await Promise.all([post(row,stamp),post(row,stamp)])).toEqual([false,true]);
  expect(writes).toBe(1);
  expect(current.entries.length).toBe(1);
});

// The preview reads actual encrypted ledger entries, not a separate in-memory
// list of raw occurrence keys that would be lost after app restart.
describe("recurring ledger-backed status and confirmation", () => {
  const terms: RecurringTerms = { id: "rent", walletId: "w", kind: "expense", amountMinor: 100,
    note: "Synthetic rent", firstDue: "2027-01-01", frequency: "monthly" };

  test("posted status survives encryption, reopening and a changed projected amount", async () => {
    const created = await createVault("synthetic-test-password");
    try {
      const snapshot = await prepareDueRecurringPosting(base, terms, "2027-01-01", "2027-01-01", stamp);
      const file = await sealVault(created.file, created.keyBytes, snapshot.ledger);
      const reopened = await unlockWithDeviceKey(file, created.keyBytes);
      try {
        const rows = projectRecurringEntries(reopened.ledger, { ...terms, amountMinor: 200 }, "2027-01-01", "2027-04-01");
        const statuses = await classifyRecurringOccurrencesFromLedger(reopened.ledger, [...rows, rows[0]], "2027-03-01");
        expect(statuses.map(item => item.status)).toEqual(["posted", "overdue", "due", "upcoming"]);
        expect(ledgerBalances(reopened.ledger).totalMinor).toBe(9900);
        const retry = await prepareDueRecurringPosting(reopened.ledger, { ...terms, amountMinor: 200 }, "2027-01-01", "2027-03-01", stamp);
        expect(retry.alreadyPosted).toBe(true);
        expect(retry.ledger.entries).toHaveLength(1);
      } finally { reopened.keyBytes.fill(0); }
    } finally { created.keyBytes.fill(0); }
  });

  test("future, paused, off-schedule and exhausted requests cannot create a movement", async () => {
    await expect(prepareDueRecurringPosting(base, terms, "2027-02-01", "2027-01-31", stamp)).rejects.toThrow();
    await expect(prepareDueRecurringPosting(base, terms, "2027-01-02", "2027-02-01", stamp)).rejects.toThrow();
    await expect(prepareDueRecurringPosting(base, { ...terms, pauses: [{ from: "2027-01-01" }] }, "2027-01-01", "2027-02-01", stamp)).rejects.toThrow();
    await expect(prepareDueRecurringPosting(base, { ...terms, maxOccurrences: 1 }, "2027-02-01", "2027-02-01", stamp)).rejects.toThrow();
    expect(base.entries).toHaveLength(0);
  });

  test("rejects a corrected entry that conflicts with the deterministic identity", async () => {
    const prepared = await prepareRecurringPosting(base, row, stamp);
    const conflicted = correctEntry(prepared.ledger, prepared.ledger.entries[0].id, {
      ...row, date: "2027-01-02",
    });
    await expect(classifyRecurringOccurrencesFromLedger(conflicted, [row], "2027-01-01")).rejects.toThrow();
    await expect(prepareRecurringPosting(conflicted, row, stamp)).rejects.toThrow();
  });

  test("rejects ambiguous normalized wallet identifiers instead of collapsing distinct wallets", async () => {
    const another = { ...base, wallets: [...base.wallets, { ...base.wallets[0], id: " w " }] };
    await expect(classifyRecurringOccurrencesFromLedger(another, [row, { ...row, walletId: " w " }], "2027-01-01")).rejects.toThrow();
  });

  test("captures the request before asynchronous hashing", async () => {
    const mutable = { ...row };
    const pending = prepareRecurringPosting(base, mutable, stamp);
    mutable.amountMinor = 9000;
    mutable.date = "2027-02-01";
    const prepared = await pending;
    expect(prepared.ledger.entries[0].amountMinor).toBe(row.amountMinor);
    expect(prepared.ledger.entries[0].date).toBe(row.date);
    expect(prepared.ledger.entries[0].id).toBe(await recurringEntryId(row));
  });

  test("does not silently label missing-wallet rows or malformed duplicate rows payable", async () => {
    await expect(classifyRecurringOccurrencesFromLedger(base, [{ ...row, walletId: "missing" }], "2027-01-01")).rejects.toThrow();
    await expect(classifyRecurringOccurrencesFromLedger(base, [row, { ...row, amountMinor: 0 }], "2027-01-01")).rejects.toThrow();
  });
});

describe("recurring confirmation binds the reviewed occurrence", () => {
  const terms: RecurringTerms = { id: "rent", walletId: "w", kind: "expense", amountMinor: 100,
    note: "Synthetic rent", firstDue: row.date, frequency: "monthly" };

  test("rejects stale edits to amount, direction, wallet, category and note", () => {
    const withWallet = { ...base, wallets: [...base.wallets, { ...base.wallets[0], id: "w2" }] };
    const ledger: LocalLedger = { ...withWallet, schema: "rasd-ledger-v3", transfers: [],
      categories: [{ id: "c", name: "Rent", kind: "expense", createdAt: stamp }] };
    const review = projectRecurringEntries(ledger, terms, row.date, row.date)[0];
    const edits: Partial<RecurringTerms>[] = [
      { amountMinor: 200 }, { kind: "income" }, { walletId: "w2" },
      { categoryId: "c" }, { note: "Changed rent" }, { id: "replacement" },
      { firstDue: "2027-02-01" }, { pauses: [{ from: row.date }] },
    ];
    for (const edit of edits) {
      expect(() => prepareReviewedRecurringPosting(ledger, { ...terms, ...edit }, review, row.date, stamp))
        .toThrow("راجع بياناته");
    }
    expect(ledger.entries).toHaveLength(0);
    expect(ledgerBalances(ledger).totalMinor).toBe(20000);
  });

  test("rejects future dates and posts a matching review only once", async () => {
    const review = projectRecurringEntries(base, terms, row.date, row.date)[0];
    expect(() => prepareReviewedRecurringPosting(base, terms, review, "2026-12-31", stamp))
      .toThrow("لم يحن");
    const first = await prepareReviewedRecurringPosting(base, terms, review, row.date, stamp);
    const retry = await prepareReviewedRecurringPosting(first.ledger, terms, review, row.date, stamp);
    expect(first.alreadyPosted).toBe(false);
    expect(retry.alreadyPosted).toBe(true);
    expect(retry.ledger.entries).toHaveLength(1);
    expect(ledgerBalances(retry.ledger).totalMinor).toBe(9900);
  });
});
