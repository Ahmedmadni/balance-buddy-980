import { describe, expect, test } from "bun:test";
import { emptyLedger, appendCategory, appendDebt, setInstallmentPlan, ledgerBalances, type LocalLedger } from "./ledger";
import { projectRecurringEntries, type RecurringTerms } from "./recurring-projection";
const stamp="2026-12-07T00:00:00Z";
const base:LocalLedger={...emptyLedger(),wallets:[{id:"w",name:"Synthetic",openingMinor:10000,createdAt:stamp}]};
const terms:RecurringTerms={id:"rent",walletId:"w",kind:"expense",amountMinor:12345,note:"Synthetic",firstDue:"2027-01-31",frequency:"monthly"};
const dates=(rows:ReturnType<typeof projectRecurringEntries>)=>rows.map(r=>r.date);
describe("offline recurring projections",()=>{
  test("monthly dates clamp independently and retain the original day",()=>{
    expect(dates(projectRecurringEntries(base,terms,"2027-01-01","2027-04-30"))).toEqual(["2027-01-31","2027-02-28","2027-03-31","2027-04-30"]);
    expect(dates(projectRecurringEntries(base,terms,"2027-02-01","2027-03-31"))).toEqual(["2027-02-28","2027-03-31"]);
  });
  test("leap-year annual anniversary returns to February 29",()=>{
    expect(dates(projectRecurringEntries(base,{...terms,frequency:"annual",firstDue:"2024-02-29"},"2025-01-01","2028-12-31"))).toEqual(["2025-02-28","2026-02-28","2027-02-28","2028-02-29"]);
  });
  test("weekly intervals and end date are inclusive, including year boundary",()=>{
    const weekly={...terms,frequency:"weekly" as const,firstDue:"2026-12-28",endDue:"2027-01-11"};
    expect(dates(projectRecurringEntries(base,weekly,"2027-01-01","2027-02-01"))).toEqual(["2027-01-04","2027-01-11"]);
    expect(projectRecurringEntries(base,weekly,"2027-01-12","2027-02-01")).toEqual([]);
    expect(projectRecurringEntries(base,weekly,"2026-01-01","2026-12-27")).toEqual([]);
  });
  test("supports distant anchors and calendar bounds without generating intervening rows",()=>{
    expect(dates(projectRecurringEntries(base,{...terms,firstDue:"1000-01-31"},"9999-11-01","9999-12-31"))).toEqual(["9999-11-30","9999-12-31"]);
  });
  test("rejects invalid references, values, and dates rather than silently skipping them",()=>{
    for(const invalid of [{...terms,id:""},{...terms,walletId:"missing"},{...terms,amountMinor:0},{...terms,amountMinor:1.5},{...terms,amountMinor:Number.MAX_SAFE_INTEGER},{...terms,firstDue:"2027-02-30"},{...terms,endDue:"2027-01-01"},{...terms,categoryId:"missing"}]){
      expect(()=>projectRecurringEntries(base,invalid,"2027-01-01","2027-12-31")).toThrow();
    }
    expect(()=>projectRecurringEntries(base,terms,"2027-02-01","2027-01-01")).toThrow();
    expect(()=>projectRecurringEntries(base,terms,"2027-01-01","2040-01-01")).toThrow();
  });
  test("projection preserves v5, cash balances, installments and categories without posting",()=>{
    const categorized=appendCategory(base,{id:"c",name:"Rent",kind:"expense",createdAt:stamp});
    const current=setInstallmentPlan(appendDebt(categorized,{id:"d",person:"Synthetic",direction:"i_owe",amountMinor:6000,note:"",dueDate:null,createdAt:stamp}),{debtId:"d",count:3,firstDue:"2027-01-31"});
    const snapshot=JSON.stringify(current);
    const rows=projectRecurringEntries(current,{...terms,categoryId:"c"},"2027-01-01","2027-03-31");
    expect(rows.length).toBe(3);
    expect(rows.every(row=>row.amountMinor===12345 && row.categoryId==="c" && row.templateId==="rent")).toBe(true);
    expect(()=>projectRecurringEntries(current,{...terms,kind:"income",categoryId:"c"},"2027-01-01","2027-03-31")).toThrow();
    expect(JSON.stringify(current)).toBe(snapshot);
    expect(current.entries).toEqual([]);
    expect(ledgerBalances(current)).toEqual(ledgerBalances(base));
  });
});

describe("extended recurring frequencies", () => {
  test("daily and biweekly preserve anchor and inclusive end", () => {
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"daily", firstDue:"2028-02-28", endDue:"2028-03-01"}, "2028-02-28", "2028-03-03"))).toEqual(["2028-02-28","2028-02-29","2028-03-01"]);
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"biweekly", firstDue:"2026-12-28"}, "2027-01-01", "2027-02-08"))).toEqual(["2027-01-11","2027-01-25","2027-02-08"]);
  });
  test("quarterly and semiannual retain original month-end anchor", () => {
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"quarterly"}, "2027-01-01", "2027-12-31"))).toEqual(["2027-01-31","2027-04-30","2027-07-31","2027-10-31"]);
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"semiannual", firstDue:"2027-08-31"}, "2027-08-01", "2028-08-31"))).toEqual(["2027-08-31","2028-02-29","2028-08-31"]);
  });
});

describe("bounded recurring series", () => {
  test("counts from original anchor rather than preview start", () => {
    expect(dates(projectRecurringEntries(base, {...terms, maxOccurrences:3}, "2027-03-01", "2027-12-31"))).toEqual(["2027-03-31"]);
    expect(dates(projectRecurringEntries(base, {...terms, maxOccurrences:3}, "2027-04-01", "2027-12-31"))).toEqual([]);
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"daily", maxOccurrences:3}, "2027-02-01", "2027-02-28"))).toEqual(["2027-02-01","2027-02-02"]);
  });
  test("honors earlier end date and rejects invalid occurrence limits", () => {
    expect(dates(projectRecurringEntries(base, {...terms, maxOccurrences:12, endDue:"2027-02-28"}, "2027-01-01", "2027-12-31"))).toEqual(["2027-01-31","2027-02-28"]);
    for (const maxOccurrences of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) {
      expect(() => projectRecurringEntries(base, {...terms, maxOccurrences}, "2027-01-01", "2027-12-31")).toThrow();
    }
  });
});

describe("custom recurring intervals", () => {
  test("supports every three days with a bounded series", () => {
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"daily", interval:3, maxOccurrences:3}, "2027-02-01", "2027-02-28"))).toEqual(["2027-02-03","2027-02-06"]);
  });
  test("supports every two months without drifting from the original day", () => {
    expect(dates(projectRecurringEntries(base, {...terms, frequency:"monthly", interval:2}, "2027-01-01", "2027-07-31"))).toEqual(["2027-01-31","2027-03-31","2027-05-31","2027-07-31"]);
  });
  test("rejects invalid intervals and preserves default behavior", () => {
    for (const interval of [0,-1,1.5,NaN,Infinity,3661]) {
      expect(() => projectRecurringEntries(base, {...terms, interval}, "2027-01-01", "2027-12-31")).toThrow();
    }
    expect(projectRecurringEntries(base, {...terms, interval:1}, "2027-01-01", "2027-12-31")).toEqual(projectRecurringEntries(base, terms, "2027-01-01", "2027-12-31"));
  });
});

describe("recurring pause windows", () => {
  test("resumes on the original schedule without shifting the anchor", () => {
    expect(dates(projectRecurringEntries(base, {...terms, pauses:[{from:"2027-02-01",resumeOn:"2027-04-30"}]}, "2027-01-01", "2027-05-31"))).toEqual(["2027-01-31","2027-04-30","2027-05-31"]);
  });
  test("indefinite pause suppresses future occurrences without extending count", () => {
    expect(dates(projectRecurringEntries(base, {...terms, maxOccurrences:3, pauses:[{from:"2027-02-01"}]}, "2027-01-01", "2027-06-30"))).toEqual(["2027-01-31"]);
    expect(dates(projectRecurringEntries(base, {...terms, maxOccurrences:3, pauses:[{from:"2027-02-01",resumeOn:"2027-03-01"}]}, "2027-01-01", "2027-06-30"))).toEqual(["2027-01-31","2027-03-31"]);
  });
  test("rejects reversed and invalid pause dates", () => {
    for (const pauses of [[{from:"2027-03-01",resumeOn:"2027-02-01"}],[{from:"2027-02-30"}],[{from:"2027-03-01",resumeOn:"2027-03-01"}]]) {
      expect(() => projectRecurringEntries(base, {...terms, pauses}, "2027-01-01", "2027-06-30")).toThrow();
    }
  });
});
