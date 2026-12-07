import {describe, expect, test} from "bun:test";
import {appendCategory, appendClassifiedEntry, correctClassifiedEntry, appendDebt, appendDebtSettlement, debtOutstandingMinor, debtTotals, appendEntry, appendTransfer, assignEntryCategory, correctEntry, correctTransfer, removeTransfer, removeCategory, renameCategory, emptyLedger, ledgerBalances, validateLedger, type LocalCategory, type LocalEntry} from "./ledger";
const stamp = "2026-12-02T00:00:00Z";
const old = () => ({...emptyLedger(),wallets:[{id:"a",name:"A",openingMinor:10001,createdAt:stamp},{id:"b",name:"B",openingMinor:2000,createdAt:stamp}]});
const entry:LocalEntry = {id:"e",walletId:"a",kind:"expense",amountMinor:1234,note:"",date:"2026-12-02",createdAt:stamp};
const category:LocalCategory = {id:"c",name:"Food",kind:"expense",createdAt:stamp};
const transfer = {id:"t",fromWalletId:"a",toWalletId:"b",amountMinor:101,note:"",date:"2026-12-02",createdAt:stamp};
describe("versioned local categories",()=>{
  test("migrates v1 and v2 without changing balances or source data",()=>{
    for (const source of [appendEntry(old(),entry),appendTransfer(appendEntry(old(),entry),transfer)]) {
      const snapshot=JSON.stringify(source);
      const next=appendCategory(source,category);
      expect(next.schema).toBe("rasd-ledger-v3");
      expect(ledgerBalances(next)).toEqual(ledgerBalances(source));
      expect(JSON.stringify(source)).toBe(snapshot);
      expect(validateLedger(JSON.parse(JSON.stringify(next)))).toEqual(next);
    }
  });
  test("rejects duplicate ids and normalized names within a direction; permits same name across directions",()=>{
    const next=appendCategory(old(),category);
    expect(()=>appendCategory(next,{...category,id:"a"})).toThrow();
    expect(()=>appendCategory(next,{...category,id:"c2",name:" food "})).toThrow();
    expect(appendCategory(next,{...category,id:"c2",kind:"income"}).categories?.length).toBe(2);
  });
  test("enforces references and kind, rejects legacy records carrying category metadata",()=>{
    const source=appendEntry(old(),entry);
    const next=appendCategory(source,category);
    expect(()=>assignEntryCategory(next,"e","missing")).toThrow();
    expect(()=>assignEntryCategory(next,"missing","c")).toThrow();
    expect(()=>appendEntry(next,{...entry,id:"i",kind:"income",categoryId:"c"})).toThrow();
    expect(()=>validateLedger({...source,entries:[{...entry,categoryId:"c"}]})).toThrow();
    expect(()=>validateLedger({...source,categories:[]})).toThrow();
    const assigned=assignEntryCategory(next,"e","c");
    expect(assigned.entries[0].categoryId).toBe("c");
    expect(ledgerBalances(assigned)).toEqual(ledgerBalances(next));
    expect(()=>removeCategory(assigned,"c")).toThrow();
    expect(renameCategory(assigned,"c","Groceries").entries[0].categoryId).toBe("c");
    expect(removeCategory(assignEntryCategory(assigned,"e",null),"c").categories).toEqual([]);
  });
  test("entry correction clears incompatible metadata and transfer mutations retain v3",()=>{
    const next=assignEntryCategory(appendCategory(appendEntry(old(),entry),category),"e","c");
    expect(correctEntry(next,"e",{...entry,note:"updated"}).entries[0].categoryId).toBe("c");
    expect(correctEntry(next,"e",{...entry,kind:"income"}).entries[0].categoryId).toBeUndefined();
    const withTransfer=appendTransfer(next,transfer);
    const edited=correctTransfer(withTransfer,"t",{...transfer,amountMinor:102});
    expect(edited.schema).toBe("rasd-ledger-v3");
    const removed=removeTransfer(edited,"t");
    expect(removed.categories).toEqual([category]);
    expect(removed.entries).toEqual(next.entries);
    expect(ledgerBalances(removed)).toEqual(ledgerBalances(next));
  });
});

describe("classified entry save across ledger versions", () => {
  test("v4 creation, reassignment and removal retain settlements and exact balances", () => {
    const source = appendDebtSettlement(
      appendDebt(appendCategory(appendCategory(old(), category), {...category,id:"c2",name:"Travel"}),
        {id:"d",person:"Synthetic",direction:"owed_to_me",amountMinor:500,note:"",dueDate:null,createdAt:stamp}),
      {id:"s",debtId:"d",walletId:"a",amountMinor:100,date:"2026-12-02",note:"",createdAt:stamp});
    const before = JSON.stringify(source);
    const added = appendClassifiedEntry(source,entry,"c");
    expect(added.schema).toBe("rasd-ledger-v4");
    expect(added.entries[0].categoryId).toBe("c");
    expect(ledgerBalances(added).totalMinor).toBe(ledgerBalances(source).totalMinor-entry.amountMinor);
    const changed = correctClassifiedEntry(added,"e",{...entry,note:"updated"},"c2");
    expect(changed.entries[0].categoryId).toBe("c2");
    expect(changed.entries[0].createdAt).toBe(stamp);
    const cleared = correctClassifiedEntry(changed,"e",entry,null);
    expect(cleared.entries[0].categoryId).toBeUndefined();
    expect(cleared.schema).toBe("rasd-ledger-v4");
    expect(cleared.settlements).toEqual(source.settlements);
    expect(debtOutstandingMinor(cleared,"d")).toBe(400);
    expect(debtTotals(cleared)).toEqual(debtTotals(source));
    expect(ledgerBalances(cleared)).toEqual(ledgerBalances(added));
    expect(validateLedger(JSON.parse(JSON.stringify(cleared)))).toEqual(cleared);
    expect(()=>correctClassifiedEntry(added,"e",entry,"missing")).toThrow();
    expect(()=>correctClassifiedEntry(added,"e",{...entry,kind:"income"},"c")).toThrow();
    expect(JSON.stringify(source)).toBe(before);
    expect(added.entries[0].categoryId).toBe("c");
  });
  test("v1 and v2 allow unclassified writes but reject nonexistent categories without mutation", () => {
    for (const source of [old(),appendTransfer(old(),transfer)]) {
      const snapshot = JSON.stringify(source);
      const added = appendClassifiedEntry(source,entry,null);
      expect(added.schema).toBe(source.schema);
      expect(correctClassifiedEntry(added,"e",entry,null)).toEqual(added);
      expect(()=>appendClassifiedEntry(source,entry,"missing")).toThrow();
      expect(()=>correctClassifiedEntry(added,"e",entry,"missing")).toThrow();
      expect(JSON.stringify(source)).toBe(snapshot);
    }
  });
});
