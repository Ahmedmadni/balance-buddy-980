import { describe, expect, test } from "bun:test";
import {
  appendCategory, appendDebt, appendDebtSettlement, appendEntry, appendTransfer, assignEntryCategory, correctDebt,
  debtOutstandingMinor, debtTotals, emptyLedger, ledgerBalances, removeCategory, removeDebt, renameCategory,
  reverseDebtSettlement, validateLedger, type LocalDebt, type LocalDebtSettlement,
} from "./ledger";
import { reportPeriod, summarizeReport } from "./report-periods";

const stamp="2026-12-03T05:00:00Z";
const start=()=>({...emptyLedger(),wallets:[
  {id:"cash",name:"Cash",openingMinor:100000,createdAt:stamp},
  {id:"bank",name:"Bank",openingMinor:50000,createdAt:stamp},
]});
const debt=(id:string,direction:LocalDebt["direction"],amountMinor:number):LocalDebt=>({
  id,person:"Synthetic",direction,amountMinor,note:"",dueDate:null,createdAt:stamp,
});
const payment=(id:string,debtId:string,walletId:string,amountMinor:number):LocalDebtSettlement=>({
  id,debtId,walletId,amountMinor,date:"2026-12-03",note:"Synthetic settlement",createdAt:stamp,
});
describe("atomic offline debt settlements",()=>{
  test("partial receivable and payable settlements update wallet cash exactly once, not income or expense",()=>{
    const old=appendDebt(appendDebt(start(),debt("r","owed_to_me",10000)),debt("p","i_owe",20000));
    const before=ledgerBalances(old);
    const one=appendDebtSettlement(old,payment("s1","r","cash",4000));
    const two=appendDebtSettlement(one,payment("s2","p","bank",5000));
    expect(two.schema).toBe("rasd-ledger-v4");
    expect(ledgerBalances(two).walletMinor.get("cash")).toBe(104000);
    expect(ledgerBalances(two).walletMinor.get("bank")).toBe(45000);
    expect(debtOutstandingMinor(two,"r")).toBe(6000);
    expect(debtOutstandingMinor(two,"p")).toBe(15000);
    expect(debtTotals(two)).toEqual({receivableMinor:6000,payableMinor:15000,netMinor:-9000});
    expect(old.debts).toHaveLength(2);
    expect(before.walletMinor.get("cash")).toBe(100000);
    const range=reportPeriod("2026-12-03","monthly");
    expect(summarizeReport(two.entries,range)).toEqual(summarizeReport(old.entries,range));
    expect(summarizeReport(two.entries,range)).toEqual({incomeMinor:0,expenseMinor:0,netMinor:0,count:0});
    expect(validateLedger(JSON.parse(JSON.stringify(two)))).toEqual(two);
  });
  test("full settlement reaches zero and overpayment is rejected atomically",()=>{
    const old=appendDebt(start(),debt("r","owed_to_me",10001));
    const partial=appendDebtSettlement(old,payment("s1","r","cash",1));
    const full=appendDebtSettlement(partial,payment("s2","r","cash",10000));
    expect(debtOutstandingMinor(full,"r")).toBe(0);
    expect(debtTotals(full).receivableMinor).toBe(0);
    expect(ledgerBalances(full).walletMinor.get("cash")).toBe(110001);
    expect(()=>appendDebtSettlement(full,payment("s3","r","cash",1))).toThrow();
    expect(full.settlements).toHaveLength(2);
    expect(partial.settlements).toHaveLength(1);
  });
  test("rejects missing debt or wallet, duplicate IDs, zero, fractional, invalid dates and notes",()=>{
    const old=appendDebt(start(),debt("r","owed_to_me",10000));
    const invalid=[
      payment("s","missing","cash",1),payment("s","r","missing",1),
      payment("s","r","cash",0),payment("s","r","cash",1.5),
      {...payment("s","r","cash",1),date:"2026-02-29"},
      {...payment("s","r","cash",1),note:"x".repeat(401)},
      {...payment("s","r","cash",1),id:"r"},
    ];
    for(const item of invalid) expect(()=>appendDebtSettlement(old,item)).toThrow();
    const once=appendDebtSettlement(old,payment("s","r","cash",1));
    expect(()=>appendDebtSettlement(once,payment("s","r","cash",1))).toThrow();
    const reversed=reverseDebtSettlement(once,"s",{id:"rev",date:"2026-12-03",note:"Reversal",createdAt:stamp});
    expect(()=>validateLedger({...reversed,settlements:[...reversed.settlements,{...reversed.settlements[1],id:"rev2"}]})).toThrow();
    expect(()=>validateLedger({...reversed,settlements:[reversed.settlements[0],{...reversed.settlements[1],amountMinor:2}]})).toThrow();
    expect(old.schema).toBe("rasd-ledger-v1");
    expect(old.debts[0].amountMinor).toBe(10000);
  });
  test("a settled debt cannot change direction, shrink below settled amount, or be deleted",()=>{
    const old=appendDebt(start(),debt("r","owed_to_me",10000));
    const paid=appendDebtSettlement(old,payment("s","r","cash",3000));
    expect(()=>correctDebt(paid,"r",{person:"Synthetic",direction:"i_owe",amountMinor:10000,note:"",dueDate:null})).toThrow();
    expect(()=>correctDebt(paid,"r",{person:"Synthetic",direction:"owed_to_me",amountMinor:2999,note:"",dueDate:null})).toThrow();
    expect(()=>removeDebt(paid,"r")).toThrow();
    const larger=correctDebt(paid,"r",{person:"Updated",direction:"owed_to_me",amountMinor:12000,note:"Updated",dueDate:null});
    expect(debtOutstandingMinor(larger,"r")).toBe(9000);
    expect(larger.settlements).toEqual(paid.settlements);
  });
  test("reversing one settlement reverses exactly its wallet effect and restores outstanding debt",()=>{
    const old=appendDebt(start(),debt("r","owed_to_me",10000));
    const paid=appendDebtSettlement(old,payment("s","r","cash",2500));
    expect(ledgerBalances(paid).walletMinor.get("cash")).toBe(102500);
    const reversed=reverseDebtSettlement(paid,"s",{id:"rev",date:"2026-12-03",note:"Reversal",createdAt:stamp});
    expect(ledgerBalances(reversed)).toEqual(ledgerBalances(old));
    expect(debtOutstandingMinor(reversed,"r")).toBe(10000);
    expect(reversed.schema).toBe("rasd-ledger-v4");
    expect(reversed.settlements).toHaveLength(2);
    expect(reversed.settlements?.[1]?.reversesId).toBe("s");
    expect(()=>reverseDebtSettlement(reversed,"s",{id:"rev2",date:"2026-12-03",note:"Duplicate",createdAt:stamp})).toThrow();
    expect(()=>removeDebt(reversed,"r")).toThrow();
  });
  test("reversing a payable settlement restores the exact wallet debit",()=>{
    const old=appendDebt(start(),debt("p","i_owe",10000));
    const paid=appendDebtSettlement(old,payment("p1","p","bank",2500));
    expect(ledgerBalances(paid).walletMinor.get("bank")).toBe(47500);
    expect(debtOutstandingMinor(paid,"p")).toBe(7500);
    const reversed=reverseDebtSettlement(paid,"p1",{id:"pr1",date:"2026-12-03",note:"Reversal",createdAt:stamp});
    expect(ledgerBalances(reversed).walletMinor.get("bank")).toBe(50000);
    expect(debtOutstandingMinor(reversed,"p")).toBe(10000);
    expect(debtTotals(reversed).payableMinor).toBe(10000);
  });
  test("multiple payments and one reversal preserve both debt and wallet reconciliation",()=>{
    const old=appendDebt(start(),debt("r","owed_to_me",10000));
    const one=appendDebtSettlement(old,payment("s1","r","cash",4025));
    const full=appendDebtSettlement(one,payment("s2","r","bank",5975));
    const undone=reverseDebtSettlement(full,"s1",{id:"rev1",date:"2026-12-03",note:"Correction",createdAt:stamp});
    expect(ledgerBalances(undone).walletMinor.get("cash")).toBe(100000);
    expect(ledgerBalances(undone).walletMinor.get("bank")).toBe(55975);
    expect(debtOutstandingMinor(undone,"r")).toBe(4025);
    expect(debtTotals(undone).receivableMinor).toBe(4025);
    expect(()=>appendDebtSettlement(undone,{...payment("bad","r","bank",5975),reversesId:"s2"})).toThrow();
    expect(undone.settlements).toHaveLength(3);
    const repaid=appendDebtSettlement(undone,payment("s3","r","cash",4025));
    expect(debtOutstandingMinor(repaid,"r")).toBe(0);
    expect(ledgerBalances(repaid).totalMinor).toBe(160000);
  });
  test("v4 keeps category and transfer operations available without schema downgrade",()=>{
    const old=appendDebtSettlement(appendDebt(start(),debt("r","owed_to_me",5000)),payment("s","r","cash",1000));
    const transferred=appendTransfer(old,{id:"t",fromWalletId:"cash",toWalletId:"bank",amountMinor:100,note:"",date:"2026-12-03",createdAt:stamp});
    const categorized=appendCategory(transferred,{id:"c",name:"Food",kind:"expense",createdAt:stamp});
    const withEntry=appendEntry(categorized,{id:"e",walletId:"cash",kind:"expense",amountMinor:25,note:"",date:"2026-12-03",createdAt:stamp});
    const assigned=assignEntryCategory(withEntry,"e","c");
    const renamed=renameCategory(assigned,"c","Meals");
    expect(renamed.schema).toBe("rasd-ledger-v4");
    expect(renamed.entries[0].categoryId).toBe("c");
    expect(()=>removeCategory(renamed,"c")).toThrow();
    const detached=assignEntryCategory(renamed,"e",null);
    const removed=removeCategory(detached,"c");
    expect(removed.schema).toBe("rasd-ledger-v4");
    expect(removed.settlements).toEqual(old.settlements);
    expect(removed.transfers).toEqual(transferred.transfers);
    expect(ledgerBalances(removed).totalMinor).toBe(150975);
  });
  test("upgrades v1, v2 and v3 without losing transfers, categories, entries or balances",()=>{
    const v1=appendDebt(start(),debt("r","owed_to_me",5000));
    const v2=appendTransfer(v1,{id:"t",fromWalletId:"cash",toWalletId:"bank",amountMinor:100,note:"",date:"2026-12-03",createdAt:stamp});
    const v3=appendCategory(v2,{id:"c",name:"Expense",kind:"expense",createdAt:stamp});
    for(const legacy of [v1,v2,v3]){
      const before=ledgerBalances(legacy);
      const next=appendDebtSettlement(legacy,payment("s"+legacy.schema,"r","cash",1000));
      expect(next.schema).toBe("rasd-ledger-v4");
      expect(next.transfers).toEqual(legacy.transfers??[]);
      expect(next.categories).toEqual(legacy.categories??[]);
      expect(next.entries).toEqual(legacy.entries);
      expect(next.debts).toEqual(legacy.debts);
      expect(ledgerBalances(next).walletMinor.get("cash")).toBe(before.walletMinor.get("cash")!+1000);
      expect(ledgerBalances(next).totalMinor).toBe(before.totalMinor+1000);
    }
  });
});
