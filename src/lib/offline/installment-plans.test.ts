import {describe,expect,test} from "bun:test";
import {emptyLedger,appendDebt,appendDebtSettlement,reverseDebtSettlement,appendTransfer,appendCategory,appendClassifiedEntry,correctDebt,removeDebt,setInstallmentPlan,removeInstallmentPlan,validateLedger,ledgerBalances,debtTotals,debtOutstandingMinor,type LocalDebt} from "./ledger";
import {projectSavedInstallments} from "./installment-projection";
const stamp="2026-12-07T00:00:00Z";
const debt:LocalDebt={id:"d",person:"Synthetic",direction:"owed_to_me",amountMinor:10001,note:"",dueDate:null,createdAt:stamp};
const plan={debtId:"d",count:3,firstDue:"2027-01-31"};
const source=()=>appendDebt({...emptyLedger(),wallets:[{id:"w",name:"A",openingMinor:5000,createdAt:stamp},{id:"b",name:"B",openingMinor:1000,createdAt:stamp}]},debt);
const pay={id:"s",debtId:"d",walletId:"w",amountMinor:2500,date:"2026-12-07",note:"",createdAt:stamp};
const category={id:"c",name:"Food",kind:"expense" as const,createdAt:stamp};
describe("v5 optional installment terms",()=>{
  test("migrates v1–v4 only on explicit save with identical cash and debt balances",()=>{
    const v1=source(),v2=appendTransfer(v1,{id:"t",fromWalletId:"w",toWalletId:"b",amountMinor:100,note:"",date:"2026-12-07",createdAt:stamp});
    const v3=appendCategory(v2,category),v4=appendDebtSettlement(v3,pay);
    for(const old of [v1,v2,v3,v4]){
      const snapshot=JSON.stringify(old);
      const next=setInstallmentPlan(old,plan);
      expect(next.schema).toBe("rasd-ledger-v5");
      expect(next.installmentPlans).toEqual([plan]);
      expect(ledgerBalances(next)).toEqual(ledgerBalances(old));
      expect(debtTotals(next)).toEqual(debtTotals(old));
      expect(next.settlements).toEqual(old.settlements??[]);
      expect(validateLedger(JSON.parse(JSON.stringify(next)))).toEqual(next);
      expect(JSON.stringify(old)).toBe(snapshot);
      expect(validateLedger(old).schema).toBe(old.schema);
    }
  });
  test("rejects orphans, duplicates, invalid terms and extra derived amounts",()=>{
    const next=setInstallmentPlan(source(),plan);
    for(const invalid of [{...plan,debtId:"missing"},{...plan,count:0},{...plan,count:601},{...plan,firstDue:"2027-02-30"},{...plan,firstDue:"9999-12-31"},{...plan,paidMinor:1}]){
      expect(()=>validateLedger({...next,installmentPlans:[invalid]})).toThrow();
    }
    expect(()=>validateLedger({...next,installmentPlans:[plan,plan]})).toThrow();
    expect(()=>validateLedger({...source(),installmentPlans:[]})).toThrow();
    const {installmentPlans,...missing}=next;
    expect(installmentPlans).toEqual([plan]);
    expect(()=>validateLedger(missing)).toThrow();
  });
  test("settlement, reversal, category and plan changes preserve v5 and compute paid from cash",()=>{
    const initial=setInstallmentPlan(source(),plan);
    const paid=appendDebtSettlement(initial,pay);
    expect(paid.schema).toBe("rasd-ledger-v5");
    expect(projectSavedInstallments(paid,"d","2027-02-01").map(p=>p.paidMinor)).toEqual([2500,0,0]);
    const reversed=reverseDebtSettlement(paid,"s",{id:"r",date:"2026-12-08",note:"",createdAt:stamp});
    expect(debtOutstandingMinor(reversed,"d")).toBe(10001);
    expect(ledgerBalances(reversed)).toEqual(ledgerBalances(initial));
    const classified=appendClassifiedEntry(appendCategory(reversed,category),{id:"e",walletId:"w",kind:"expense",amountMinor:25,note:"",date:"2026-12-07",createdAt:stamp},"c");
    expect(classified.schema).toBe("rasd-ledger-v5");
    expect(classified.installmentPlans).toEqual([plan]);
    expect(classified.settlements?.length).toBe(2);
    expect(projectSavedInstallments(classified,"d","2027-02-01").map(p=>p.paidMinor)).toEqual([0,0,0]);
    const revised=setInstallmentPlan(classified,{...plan,count:4});
    expect(revised.installmentPlans?.length).toBe(1);
    expect(ledgerBalances(revised)).toEqual(ledgerBalances(classified));
    expect(()=>correctDebt(revised,"d",{...debt,amountMinor:9999})).toThrow();
    expect(()=>removeDebt(revised,"d")).toThrow();
    const removed=removeInstallmentPlan(revised,"d");
    expect(removed.schema).toBe("rasd-ledger-v5");
    expect(removed.installmentPlans).toEqual([]);
    expect(removed.settlements).toEqual(revised.settlements);
    expect(()=>removeDebt(removed,"d")).toThrow();
    expect(()=>projectSavedInstallments(removed,"d","2027-02-01")).toThrow();
  });
  test("editing paid plan dates and count reallocates payments without altering financial records",()=>{
    const original=appendDebtSettlement(setInstallmentPlan(source(),plan),pay);
    const snapshot=JSON.stringify(original);
    const edited=setInstallmentPlan(original,{...plan,count:5,firstDue:"2027-02-28"});
    const rows=projectSavedInstallments(edited,"d","2027-03-01");
    expect(rows.map(p=>p.dueDate)).toEqual(["2027-02-28","2027-03-28","2027-04-28","2027-05-28","2027-06-28"]);
    expect(rows.map(p=>p.amountMinor)).toEqual([2001,2000,2000,2000,2000]);
    expect(rows.map(p=>p.paidMinor)).toEqual([2001,499,0,0,0]);
    expect(rows.reduce((sum,p)=>sum+p.remainingMinor,0)).toBe(debtOutstandingMinor(original,"d"));
    expect(edited.debts).toEqual(original.debts);
    expect(edited.settlements).toEqual(original.settlements);
    expect(ledgerBalances(edited)).toEqual(ledgerBalances(original));
    expect(()=>setInstallmentPlan(edited,{...plan,count:601})).toThrow();
    expect(JSON.stringify(original)).toBe(snapshot);
    const removed=removeInstallmentPlan(edited,"d");
    expect(removed.debts).toEqual(original.debts);
    expect(removed.settlements).toEqual(original.settlements);
    expect(ledgerBalances(removed)).toEqual(ledgerBalances(original));
  });
});
