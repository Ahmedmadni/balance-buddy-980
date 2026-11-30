import { describe, expect, test } from "bun:test";
import { appendTransfer, correctTransfer, removeTransfer, emptyLedger, ledgerBalances, validateLedger, type LocalTransfer } from "./ledger";
import { summarizeReport, reportPeriod } from "./report-periods";
import { createVault, sealVault, unlockWithPassword } from "./crypto";
import { previewEncryptedBackup } from "./backup-restore";

const stamp = "2026-11-30T04:00:00Z";
const wallet = (id: string, openingMinor: number) => ({id, name:id, openingMinor, createdAt:stamp});
const legacy = () => ({...emptyLedger(), wallets:[wallet("a", 10001), wallet("b", 2000)]});
const transfer = (changes: Partial<LocalTransfer> = {}): LocalTransfer =>
  ({id:"t",fromWalletId:"a",toWalletId:"b",amountMinor:1234,date:"2026-11-30",note:"",createdAt:stamp,...changes});

describe("atomic local transfers", () => {
  test("migrates on first transfer without mutating v1 or creating income/expense", () => {
    const old = legacy();
    const next = appendTransfer(old, transfer());
    expect(old.schema).toBe("rasd-ledger-v1");
    expect(old.transfers).toBeUndefined();
    expect(next.schema).toBe("rasd-ledger-v2");
    expect(next.entries).toEqual([]);
    expect(ledgerBalances(next).walletMinor.get("a")).toBe(8767);
    expect(ledgerBalances(next).walletMinor.get("b")).toBe(3234);
    expect(ledgerBalances(next).totalMinor).toBe(12001);
    expect(summarizeReport(next.entries,reportPeriod("2026-11-30","monthly"))).toEqual({incomeMinor:0,expenseMinor:0,netMinor:0,count:0});
  });
  test("consecutive opposite transfers preserve total, even for negative balances", () => {
    const first=appendTransfer(legacy(),transfer({amountMinor:11000}));
    const second=appendTransfer(first,transfer({id:"t2",fromWalletId:"b",toWalletId:"a",amountMinor:1}));
    expect(ledgerBalances(second).walletMinor.get("a")).toBe(-998);
    expect(ledgerBalances(second).walletMinor.get("b")).toBe(12999);
    expect(ledgerBalances(second).totalMinor).toBe(12001);
  });
  test("rejects invalid date, duplicate identifiers, missing or identical wallets and invalid amounts", () => {
    for(const changes of [{id:"a"},{toWalletId:"a"},{toWalletId:"missing"},{amountMinor:0},{amountMinor:1.5},{date:"2026-02-29"}])
      expect(()=>appendTransfer(legacy(),transfer(changes))).toThrow();
    const first=appendTransfer(legacy(),transfer());
    expect(()=>appendTransfer(first,transfer())).toThrow();
  });
  test("rejects malformed versions so old clients cannot silently ignore transfers", () => {
    expect(()=>validateLedger({...legacy(),transfers:[transfer()]})).toThrow();
    expect(()=>validateLedger({...legacy(),schema:"rasd-ledger-v2"})).toThrow();
    expect(validateLedger(legacy())).toEqual(legacy());
  });
  test("rejects unsafe aggregate balance on migration rather than rounding", () => {
    const old={...legacy(),wallets:Array.from({length:1000},(_,i)=>wallet(String(i),10_000_000_000_000))};
    expect(()=>appendTransfer(old,transfer({fromWalletId:"0",toWalletId:"1"}))).toThrow();
  });
  test("encrypted v2 round trip, legacy compatibility and backup preview", async () => {
    const password="Synthetic-transfer-password-2026";
    const created=await createVault(password);
    try {
      const old=await sealVault(created.file,created.keyBytes,legacy());
      const unlockedOld=await unlockWithPassword(old,password);
      try {expect(unlockedOld.ledger.schema).toBe("rasd-ledger-v1");} finally {unlockedOld.keyBytes.fill(0);}
      const next=appendTransfer(legacy(),transfer());
      const sealed=await sealVault(created.file,created.keyBytes,next);
      const reopened=await unlockWithPassword(sealed,password);
      try {expect(reopened.ledger).toEqual(next);expect(ledgerBalances(reopened.ledger).totalMinor).toBe(12001);}
      finally {reopened.keyBytes.fill(0);}
      const preview=await previewEncryptedBackup(sealed,{kind:"password",secret:password});
      expect(preview.summary).toEqual({wallets:2,entries:0,debts:0,transfers:1,balanceMinor:12001,currency:"SAR"});
    } finally {created.keyBytes.fill(0);}
  });
});

describe("transfer corrections", () => {
  test("corrects both sides and preserves identity, timestamp, other records and total", () => {
    const first=appendTransfer(legacy(),transfer());
    const second=appendTransfer(first,transfer({id:"other",amountMinor:10}));
    const corrected=correctTransfer(second,"t",{fromWalletId:"b",toWalletId:"a",amountMinor:100,note:"corrected",date:"2026-11-29"});
    expect(corrected.transfers?.[0]).toEqual({...transfer(),fromWalletId:"b",toWalletId:"a",amountMinor:100,note:"corrected",date:"2026-11-29"});
    expect(corrected.transfers?.[1]).toEqual(second.transfers?.[1]);
    expect(second.transfers?.[0]).toEqual(transfer());
    expect(ledgerBalances(corrected).walletMinor.get("a")).toBe(10091);
    expect(ledgerBalances(corrected).walletMinor.get("b")).toBe(1910);
    expect(ledgerBalances(corrected).totalMinor).toBe(12001);
    expect(corrected.entries).toEqual([]);
  });
  test("deletion reverses the financial effect once and retains v2 even when empty", () => {
    const original=appendTransfer(legacy(),transfer());
    const removed=removeTransfer(original,"t");
    expect(removed.schema).toBe("rasd-ledger-v2");
    expect(removed.transfers).toEqual([]);
    expect(original.transfers).toEqual([transfer()]);
    expect(ledgerBalances(removed)).toEqual(ledgerBalances(legacy()));
    expect(()=>removeTransfer(removed,"t")).toThrow();
  });
  test("rejects stale IDs and invalid corrections without mutating original snapshot", () => {
    const old=legacy(), next=appendTransfer(old,transfer());
    expect(()=>correctTransfer(old,"t",transfer())).toThrow();
    expect(()=>removeTransfer(old,"t")).toThrow();
    expect(()=>correctTransfer(next,"missing",transfer())).toThrow();
    expect(()=>correctTransfer(next,"t",transfer({toWalletId:"a"}))).toThrow();
    expect(()=>correctTransfer(next,"t",transfer({amountMinor:0}))).toThrow();
    expect(()=>correctTransfer(next,"t",transfer({date:"2026-02-29"}))).toThrow();
    expect(next.transfers).toEqual([transfer()]);
  });
});
