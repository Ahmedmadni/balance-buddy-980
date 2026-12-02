import {describe, expect, test} from "bun:test";
import {appendCategory, appendEntry, appendTransfer, assignEntryCategory, correctEntry, correctTransfer, removeTransfer, removeCategory, renameCategory, emptyLedger, ledgerBalances, validateLedger, type LocalCategory, type LocalEntry} from "./ledger";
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
