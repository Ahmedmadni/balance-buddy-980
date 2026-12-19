import {test,expect} from "bun:test";
import {projectFixedAsset,buildFixedAssetDepreciationSchedule,type FixedAssetTerms} from "./fixed-asset";
const terms:FixedAssetTerms={costMinor:10001,residualMinor:1000,usefulMonths:3,method:"straight-line"};
test("straight line releases rounding remainder at end of useful life",()=>{
 expect(projectFixedAsset(terms,0).bookValueMinor).toBe(10001);
 expect(projectFixedAsset(terms,1).accumulatedDepreciationMinor).toBe(3000);
 expect(projectFixedAsset(terms,3).bookValueMinor).toBe(1000);
 expect(projectFixedAsset(terms,99).bookValueMinor).toBe(1000);
});
test("declining balance uses monthly nominal rate and respects residual",()=>{
 const t:FixedAssetTerms={costMinor:10000,residualMinor:1000,usefulMonths:24,method:"declining-balance",annualRateBps:2400};
 expect(projectFixedAsset(t,1).bookValueMinor).toBe(9800);
 expect(projectFixedAsset(t,2).bookValueMinor).toBe(9604);
 expect(projectFixedAsset(t,24).bookValueMinor).toBe(1000);
});
test("disposal separates proceeds from gain and depreciation",()=>{
 const p=projectFixedAsset(terms,1,8000);
 expect(p.disposalGainMinor).toBe(999);
 expect(p.disposalCashMinor).toBe(8000);
 expect(p.acquisitionCashMinor).toBe(-10001);
 expect(projectFixedAsset(terms,1,0).disposalGainMinor).toBe(-7001);
});
test("invalid terms and amounts fail closed",()=>{
 for(const t of [{...terms,residualMinor:10002},{...terms,usefulMonths:0},{...terms,costMinor:1.2},{...terms,annualRateBps:100}]){
  expect(()=>projectFixedAsset(t,1)).toThrow();
 }
 expect(()=>projectFixedAsset(terms,-1)).toThrow();
 expect(()=>projectFixedAsset(terms,1,-1)).toThrow();
});

test("full schedule agrees with point projections and releases every halala",()=>{
 const candidates:FixedAssetTerms[]=[terms,{costMinor:999999,residualMinor:1234,usefulMonths:1200,method:"declining-balance",annualRateBps:1700}];
 for(const t of candidates){
  const rows=buildFixedAssetDepreciationSchedule(t);
  expect(rows).toHaveLength(t.usefulMonths);
  let sum=0;
  for(const row of rows){
   expect(row.depreciationMinor).toBeGreaterThanOrEqual(0);
   sum+=row.depreciationMinor;
   expect(row.accumulatedDepreciationMinor).toBe(sum);
   expect(row.bookValueMinor).toBeGreaterThanOrEqual(t.residualMinor);
   if(row.month<=3||row.month%100===0||row.month===t.usefulMonths){
    const point=projectFixedAsset(t,row.month);
    expect(row.accumulatedDepreciationMinor).toBe(point.accumulatedDepreciationMinor);
    expect(row.bookValueMinor).toBe(point.bookValueMinor);
   }
  }
  expect(sum).toBe(t.costMinor-t.residualMinor);
  expect(rows.at(-1)?.bookValueMinor).toBe(t.residualMinor);
 }
});
test("schedule rejects malformed terms before allocating any rows",()=>{
 expect(()=>buildFixedAssetDepreciationSchedule({...terms,usefulMonths:1201})).toThrow();
 expect(()=>buildFixedAssetDepreciationSchedule({...terms,method:"declining-balance",annualRateBps:0})).toThrow();
});
