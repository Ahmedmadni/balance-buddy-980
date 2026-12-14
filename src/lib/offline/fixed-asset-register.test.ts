import {test,expect} from "bun:test";
import {completedAssetMonths,projectFixedAssetRegister,type FixedAssetRecord} from "./fixed-asset-register";
const asset:FixedAssetRecord={id:"a",name:"Equipment",walletId:"w",acquiredOn:"2026-01-31",costMinor:12000,residualMinor:0,usefulMonths:12,method:"straight-line",disposal:{date:"2026-04-30",walletId:"b",proceedsMinor:9500}};
test("month-end anniversaries clamp to the last day",()=>{
 expect(completedAssetMonths("2026-01-31","2026-02-27")).toBe(0);
 expect(completedAssetMonths("2026-01-31","2026-02-28")).toBe(1);
 expect(completedAssetMonths("2026-01-31","2026-03-30")).toBe(1);
});
test("historical reports exclude future purchases and disposals",()=>{
 expect(projectFixedAssetRegister([asset],["w","b"],"2026-01-01").positions.size).toBe(0);
 const before=projectFixedAssetRegister([asset],["w","b"],"2026-03-31");
 expect(before.positions.get("a")?.bookValueMinor).toBe(10000);
 expect(before.walletDeltaMinor.get("w")).toBe(-12000);
 expect(before.walletDeltaMinor.has("b")).toBe(false);
 const after=projectFixedAssetRegister([asset],["w","b"],"2026-12-31");
 expect(after.positions.get("a")?.bookValueMinor).toBe(9000);
 expect(after.positions.get("a")?.disposalGainMinor).toBe(500);
 expect(after.walletDeltaMinor.get("b")).toBe(9500);
});
test("reject duplicate assets and invalid disposal references or dates",()=>{
 expect(()=>projectFixedAssetRegister([asset,asset],["w","b"],"2026-12-31")).toThrow();
 expect(()=>projectFixedAssetRegister([asset],["w"],"2026-12-31")).toThrow();
 expect(()=>projectFixedAssetRegister([{...asset,disposal:{date:"2026-01-01",walletId:"b",proceedsMinor:0}}],["w","b"],"2026-12-31")).toThrow();
});
