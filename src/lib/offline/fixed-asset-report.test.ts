import {test,expect} from "bun:test";
import {fixedAssetReport} from "./fixed-asset-report";
import type {FixedAssetRecord} from "./fixed-asset-register";
const a:FixedAssetRecord={id:"a",name:"A",walletId:"w",acquiredOn:"2026-01-01",costMinor:12000,residualMinor:0,usefulMonths:12,method:"straight-line",disposal:{date:"2026-04-01",walletId:"w",proceedsMinor:9500}};
test("report before disposal retains carrying amount",()=>{const r=fixedAssetReport([a],["w"],"2026-03-01");expect(r.active).toBe(1);expect(r.bookMinor).toBe(10000);expect(r.disposed).toBe(0);});
test("report after disposal excludes carrying amount and preserves gain",()=>{const r=fixedAssetReport([a],["w"],"2026-04-01");expect(r.active).toBe(0);expect(r.bookMinor).toBe(0);expect(r.disposedBookMinor).toBe(9000);expect(r.disposalGainMinor).toBe(500);expect(r.disposalProceedsMinor).toBe(9500);});
