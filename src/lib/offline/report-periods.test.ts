import { describe, expect, test } from "bun:test";
import { reportPeriod, summarizeReport, summarizeCategories, localCivilDate, reportPreviewRange, inclusiveReportEnd, formatReportMinor } from "./report-periods";
import type { LocalEntry, LocalCategory } from "./ledger";

const entry = (id: string, date: string, kind: LocalEntry["kind"], amountMinor: number): LocalEntry =>
  ({ id, date, kind, amountMinor, walletId: "w", note: "", createdAt: "2026-11-29T00:00:00Z" });

describe("civil financial report periods", () => {
  test("Saudi default Sunday to Saturday, report previous closed week on Sunday", () => {
    expect(reportPeriod("2026-11-29", "weekly")).toEqual({ start: "2026-11-29", endExclusive: "2026-12-06" });
    expect(reportPeriod("2026-11-29", "weekly", true)).toEqual({ start: "2026-11-22", endExclusive: "2026-11-29" });
    expect(reportPeriod("2026-12-05", "weekly")).toEqual({ start: "2026-11-29", endExclusive: "2026-12-06" });
  });
  test("configurable Monday and Saturday starts", () => {
    expect(reportPeriod("2026-11-29", "weekly", false, 1)).toEqual({ start: "2026-11-23", endExclusive: "2026-11-30" });
    expect(reportPeriod("2026-11-29", "weekly", false, 6)).toEqual({ start: "2026-11-28", endExclusive: "2026-12-05" });
  });
  test("leap month and year rollover", () => {
    expect(reportPeriod("2024-03-01", "monthly", true)).toEqual({ start: "2024-02-01", endExclusive: "2024-03-01" });
    expect(reportPeriod("2027-01-01", "monthly", true)).toEqual({ start: "2026-12-01", endExclusive: "2027-01-01" });
    expect(reportPeriod("2027-01-01", "annual", true)).toEqual({ start: "2026-01-01", endExclusive: "2027-01-01" });
  });
  test("reject invalid dates and week setting", () => {
    expect(() => reportPeriod("2026-02-29", "weekly")).toThrow();
    expect(() => reportPeriod("2026-13-01", "monthly")).toThrow();
    expect(() => reportPeriod("2026-11-29", "weekly", false, 7)).toThrow();
  });
});

describe("local cash movement aggregation", () => {
  const range = reportPeriod("2026-11-29", "weekly", true);
  test("inclusive start, exclusive end, no overlap, exact halalas", () => {
    const entries = [entry("a", "2026-11-21", "income", 999), entry("b", "2026-11-22", "income", 12345),
      entry("c", "2026-11-28", "expense", 1234), entry("d", "2026-11-29", "income", 1000)];
    expect(summarizeReport(entries, range)).toEqual({ incomeMinor: 12345, expenseMinor: 1234, netMinor: 11111, count: 2 });
    expect(summarizeReport(entries, reportPeriod("2026-11-29", "weekly")).incomeMinor).toBe(1000);
  });
  test("empty range and negative net", () => {
    expect(summarizeReport([], range)).toEqual({ incomeMinor: 0, expenseMinor: 0, netMinor: 0, count: 0 });
    expect(summarizeReport([entry("x", "2026-11-22", "expense", 17)], range).netMinor).toBe(-17);
  });
  test("reject overflow rather than round", () => {
    expect(() => summarizeReport([entry("a", "2026-11-22", "income", Number.MAX_SAFE_INTEGER),
      entry("b", "2026-11-23", "income", 1)], range)).toThrow();
  });
  test("invalid record date or amount is not silently counted", () => {
    expect(() => summarizeReport([entry("x", "2026-11-31", "income", 1)], range)).toThrow();
    expect(() => summarizeReport([entry("x", "2026-11-22", "income", 1.5)], range)).toThrow();
    expect(() => summarizeReport([], { start: range.endExclusive, endExclusive: range.start })).toThrow();
  });
});

describe("report presentation contract", () => {
  test("local calendar date and no future-dated entries in current preview", () => {
    expect(localCivilDate(new Date(2026, 10, 30, 0, 5))).toBe("2026-11-30");
    const range = reportPreviewRange("2026-11-30", "weekly");
    expect(range).toEqual({start:"2026-11-29", endExclusive:"2026-12-01"});
    expect(inclusiveReportEnd(range)).toBe("2026-11-30");
    expect(summarizeReport([entry("today","2026-11-30","income",101),
      entry("future","2026-12-01","expense",99)],range)).toEqual({
      incomeMinor:101, expenseMinor:0, netMinor:101, count:1});
  });
  test("closed month and annual preview stay within civil boundaries", () => {
    expect(inclusiveReportEnd(reportPreviewRange("2024-03-01","monthly",true))).toBe("2024-02-29");
    expect(reportPreviewRange("2026-01-01","annual")).toEqual({start:"2026-01-01",endExclusive:"2026-01-02"});
    expect(reportPreviewRange("2026-11-30","weekly",true,1)).toEqual({start:"2026-11-23",endExclusive:"2026-11-30"});
  });
  test("formats exact signed halalas without floating point rounding", () => {
    expect(formatReportMinor(0)).toBe("0.00 ر.س");
    expect(formatReportMinor(-1)).toBe("-0.01 ر.س");
    expect(formatReportMinor(Number.MAX_SAFE_INTEGER)).toBe("90,071,992,547,409.91 ر.س");
    expect(() => formatReportMinor(0.5)).toThrow();
  });
});

describe("category reporting reconciliation",()=>{
  const range=reportPreviewRange("2026-12-02","monthly");
  const categories:LocalCategory[]=[
    {id:"food",name:"Food",kind:"expense",createdAt:"2026-12-01T00:00:00Z"},
    {id:"salary",name:"Salary",kind:"income",createdAt:"2026-12-01T00:00:00Z"},
  ];
  test("counts classified and unclassified entries by kind in the same period",()=>{
    const entries=[{...entry("a","2026-12-01","expense",123),categoryId:"food"},
      {...entry("b","2026-12-02","expense",100),categoryId:"food"},
      entry("c","2026-12-02","expense",17),
      {...entry("d","2026-12-02","income",500),categoryId:"salary"},
      entry("e","2026-12-01","income",1),entry("f","2026-12-03","income",999),
      entry("g","2026-11-30","expense",999)];
    expect(summarizeCategories(entries,categories,range)).toEqual([
      {categoryId:"salary",name:"Salary",kind:"income",amountMinor:500,count:1},
      {categoryId:null,name:"غير مصنف",kind:"income",amountMinor:1,count:1},
      {categoryId:"food",name:"Food",kind:"expense",amountMinor:223,count:2},
      {categoryId:null,name:"غير مصنف",kind:"expense",amountMinor:17,count:1},
    ]);
    expect(summarizeReport(entries,range)).toEqual({incomeMinor:501,expenseMinor:240,netMinor:261,count:5});
  });
  test("legacy entries remain unclassified and empty periods have no buckets",()=>{
    expect(summarizeCategories([entry("a","2026-12-01","income",10)],[],range)).toEqual([
      {categoryId:null,name:"غير مصنف",kind:"income",amountMinor:10,count:1}]);
    expect(summarizeCategories([],categories,range)).toEqual([]);
  });
  test("rejects missing, incompatible and duplicate categories",()=>{
    expect(()=>summarizeCategories([{...entry("a","2026-12-01","expense",1),categoryId:"missing"}],categories,range)).toThrow();
    expect(()=>summarizeCategories([{...entry("a","2026-12-01","income",1),categoryId:"food"}],categories,range)).toThrow();
    expect(()=>summarizeCategories([],[...categories,categories[0]],range)).toThrow();
  });
  test("exact safe integer amounts, rejects overflow across buckets",()=>{
    expect(summarizeCategories([entry("a","2026-12-01","income",Number.MAX_SAFE_INTEGER)],categories,range)[0].amountMinor).toBe(Number.MAX_SAFE_INTEGER);
    expect(()=>summarizeCategories([entry("a","2026-12-01","income",Number.MAX_SAFE_INTEGER),{...entry("b","2026-12-01","income",1),categoryId:"salary"}],categories,range)).toThrow();
  });
});
