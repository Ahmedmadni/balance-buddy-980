import { describe, expect, test } from "bun:test";
import { appendEntry, correctEntry, removeEntry, appendTransfer, emptyLedger, ledgerBalances, type LocalEntry } from "./ledger";
import { summarizeReport, reportPeriod } from "./report-periods";

const stamp = "2026-12-01T06:00:00Z";
const wallet = (id: string, openingMinor: number) => ({id,name:id,openingMinor,createdAt:stamp});
const legacy = () => ({...emptyLedger(),wallets:[wallet("a",10001),wallet("b",2000)]});
const entry = (changes: Partial<LocalEntry> = {}): LocalEntry => ({
  id:"e",walletId:"a",kind:"expense",amountMinor:1234,note:"",date:"2026-12-01",createdAt:stamp,...changes,
});

describe("atomic local income and expense mutations", () => {
  test("records exact amounts in v1 without mutating or migrating the source", () => {
    const old = legacy();
    const next = appendEntry(old,entry());
    const both = appendEntry(next,entry({id:"i",kind:"income",amountMinor:1}));
    expect(old.entries).toEqual([]);
    expect(both.schema).toBe("rasd-ledger-v1");
    expect(both.transfers).toBeUndefined();
    expect(ledgerBalances(both).walletMinor.get("a")).toBe(8768);
    expect(ledgerBalances(both).totalMinor).toBe(10768);
    expect(summarizeReport(both.entries,reportPeriod("2026-12-01","monthly"))).toEqual({
      incomeMinor:1,expenseMinor:1234,netMinor:-1233,count:2,
    });
  });
  test("rejects nonexistent wallets, invalid dates, duplicate IDs and nonpositive or fractional amounts", () => {
    for (const changes of [{walletId:"missing"},{date:"2026-02-29"},{id:"a"},{amountMinor:0},{amountMinor:1.5}])
      expect(()=>appendEntry(legacy(),entry(changes))).toThrow();
    const next=appendEntry(legacy(),entry());
    expect(()=>appendEntry(next,entry())).toThrow();
  });
  test("correction preserves identity and creation time and recalculates both wallet and reports", () => {
    const old=appendEntry(legacy(),entry());
    const corrected=correctEntry(old,"e",{walletId:"b",kind:"income",amountMinor:101,note:"updated",date:"2026-12-02"});
    expect(corrected.entries[0]).toEqual(entry({walletId:"b",kind:"income",amountMinor:101,note:"updated",date:"2026-12-02"}));
    expect(old.entries).toEqual([entry()]);
    expect(ledgerBalances(corrected).walletMinor.get("a")).toBe(10001);
    expect(ledgerBalances(corrected).walletMinor.get("b")).toBe(2101);
    expect(summarizeReport(corrected.entries,reportPeriod("2026-12-02","monthly"))).toEqual({
      incomeMinor:101,expenseMinor:0,netMinor:101,count:1,
    });
  });
  test("removes a movement once, retains v2 transfers, and rejects stale or invalid corrections", () => {
    const initial=appendTransfer(legacy(),{id:"t",fromWalletId:"a",toWalletId:"b",amountMinor:100,date:"2026-12-01",note:"",createdAt:stamp});
    const next=appendEntry(initial,entry());
    const removed=removeEntry(next,"e");
    expect(removed.schema).toBe("rasd-ledger-v2");
    expect(removed.transfers).toEqual(initial.transfers);
    expect(ledgerBalances(removed)).toEqual(ledgerBalances(initial));
    expect(next.entries).toEqual([entry()]);
    expect(()=>removeEntry(removed,"e")).toThrow();
    expect(()=>correctEntry(removed,"e",entry())).toThrow();
    expect(()=>correctEntry(next,"e",entry({date:"2026-04-31"}))).toThrow();
    expect(()=>correctEntry(next,"e",entry({walletId:"missing"}))).toThrow();
  });
  test("rejects unsafe aggregate balances in legacy entry writes", () => {
    const old={...legacy(),wallets:Array.from({length:1000},(_,i)=>wallet(String(i),10_000_000_000_000))};
    expect(()=>appendEntry(old,entry({walletId:"0"}))).toThrow();
  });
});
