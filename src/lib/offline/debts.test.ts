import { describe, expect, test } from "bun:test";
import { appendDebt, correctDebt, removeDebt, debtTotals, emptyLedger, ledgerBalances, appendCategory, appendTransfer, type LocalDebt } from "./ledger";
import { summarizeReport, reportPeriod } from "./report-periods";

const stamp="2026-12-03T04:00:00Z";
const initial=()=>({...emptyLedger(),wallets:[{id:"a",name:"A",openingMinor:123456,createdAt:stamp},{id:"b",name:"B",openingMinor:0,createdAt:stamp}]});
const debt=(changes:Partial<LocalDebt>={}):LocalDebt=>({id:"d",person:"Synthetic",direction:"owed_to_me",amountMinor:10001,note:"",dueDate:"2028-02-29",createdAt:stamp,...changes});
describe("local debt declarations",()=>{
  test("separate receivables and payables without cash or report impact",()=>{
    const old=initial();
    const next=appendDebt(appendDebt(old,debt()),debt({id:"p",direction:"i_owe",amountMinor:2002,dueDate:null}));
    expect(debtTotals(next)).toEqual({receivableMinor:10001,payableMinor:2002,netMinor:7999});
    expect(ledgerBalances(next)).toEqual(ledgerBalances(old));
    expect(next.schema).toBe(old.schema);
    expect(old.debts).toEqual([]);
    expect(summarizeReport(next.entries,reportPeriod("2026-12-03","monthly"))).toEqual({incomeMinor:0,expenseMinor:0,netMinor:0,count:0});
  });
  test("reject duplicate identifiers, impossible dates and invalid amounts",()=>{
    for(const change of [{id:"a"},{person:" "},{dueDate:"2026-02-29"},{dueDate:"2026-04-31"},{amountMinor:0},{amountMinor:1.5},{amountMinor:-1}])
      expect(()=>appendDebt(initial(),debt(change))).toThrow();
    const next=appendDebt(initial(),debt());
    expect(()=>appendDebt(next,debt())).toThrow();
    expect(()=>correctDebt(next,"d",debt({dueDate:"2026-13-01"}))).toThrow();
  });
  test("correct and delete one debt preserving identity, v3 metadata and wallet totals",()=>{
    const v2=appendTransfer(initial(),{id:"t",fromWalletId:"a",toWalletId:"b",amountMinor:1,note:"",date:"2026-12-03",createdAt:stamp});
    const v3=appendCategory(v2,{id:"c",name:"Expense",kind:"expense",createdAt:stamp});
    const old=appendDebt(v3,debt());
    const corrected=correctDebt(old,"d",debt({id:"ignored",createdAt:"ignored",direction:"i_owe",amountMinor:1,dueDate:null}));
    expect(corrected.debts).toEqual([debt({direction:"i_owe",amountMinor:1,dueDate:null})]);
    expect(debtTotals(corrected)).toEqual({receivableMinor:0,payableMinor:1,netMinor:-1});
    const removed=removeDebt(corrected,"d");
    expect(removed).toEqual(v3);
    expect(old.debts).toEqual([debt()]);
    expect(ledgerBalances(corrected)).toEqual(ledgerBalances(v3));
    expect(()=>removeDebt(removed,"d")).toThrow();
    expect(()=>correctDebt(removed,"d",debt())).toThrow();
  });
  test("reject unrepresentable aggregate debt even when net cancels",()=>{
    const old={...initial(),debts:Array.from({length:900},(_,i)=>debt({id:"r"+i,amountMinor:10_000_000_000_000}))};
    expect(()=>appendDebt(old,debt({amountMinor:10_000_000_000_000}))).toThrow();
  });
});
