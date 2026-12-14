import {test,expect} from "bun:test";
import {projectFixedAsset,type FixedAssetTerms} from "./fixed-asset";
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
