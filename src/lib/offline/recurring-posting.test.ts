import { describe, expect, test } from "bun:test";
import { emptyLedger, ledgerBalances, type LocalLedger } from "./ledger";
import { prepareRecurringPosting, recurringEntryId } from "./recurring-posting";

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
