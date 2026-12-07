import { expect, test } from "bun:test";
import { appendDebt, appendDebtSettlement, emptyLedger, ledgerBalances, reverseDebtSettlement } from "./ledger";
import { projectDebtInstallments } from "./installment-projection";
const stamp="2026-01-01T00:00:00Z";
const start=()=>appendDebt({...emptyLedger(),wallets:[{id:"w",name:"Cash",openingMinor:1000,createdAt:stamp}]},{id:"d",person:"Synthetic",direction:"i_owe",amountMinor:100,note:"",dueDate:null,createdAt:stamp});
test("exact remainder and month-end anchor including leap February",()=>{
 const l=start(); const before=JSON.stringify(l);
 const p=projectDebtInstallments(l,"d",3,"2028-01-31","2028-02-29");
 expect(p.map(x=>x.amountMinor)).toEqual([34,33,33]);
 expect(p.map(x=>x.dueDate)).toEqual(["2028-01-31","2028-02-29","2028-03-31"]);
 expect(p.map(x=>x.status)).toEqual(["overdue","pending","pending"]);
 expect(JSON.stringify(l)).toBe(before);
});
test("net settlements allocate oldest first; reversal restores outstanding without new cash effects",()=>{
 const l=appendDebtSettlement(start(),{id:"s",debtId:"d",walletId:"w",amountMinor:40,date:"2026-01-01",note:"",createdAt:stamp});
 const before=ledgerBalances(l);
 const p=projectDebtInstallments(l,"d",3,"2026-01-31","2026-01-01");
 expect(p.map(x=>x.paidMinor)).toEqual([34,6,0]);
 expect(p.map(x=>x.status)).toEqual(["paid","partial","pending"]);
 expect(p.reduce((s,x)=>s+x.remainingMinor,0)).toBe(60);
 expect(ledgerBalances(l)).toEqual(before);
 const r=reverseDebtSettlement(l,"s",{id:"rev",date:"2026-01-02",note:"",createdAt:stamp});
 expect(projectDebtInstallments(r,"d",3,"2026-01-31","2026-01-02").map(x=>x.paidMinor)).toEqual([0,0,0]);
});
test("invalid dates, counts and missing debt fail closed",()=>{
 const l=start();
 for(const n of [0,-1,1.5,101,601,NaN]) expect(()=>projectDebtInstallments(l,"d",n,"2026-01-31","2026-01-01")).toThrow();
 expect(()=>projectDebtInstallments(l,"d",1,"2026-02-29","2026-01-01")).toThrow();
 expect(()=>projectDebtInstallments(l,"d",2,"9999-12-31","2026-01-01")).toThrow();
 expect(()=>projectDebtInstallments(l,"missing",1,"2026-01-31","2026-01-01")).toThrow();
 expect(()=>projectDebtInstallments(l,"d",1,"2026-01-31","invalid")).toThrow();
});
