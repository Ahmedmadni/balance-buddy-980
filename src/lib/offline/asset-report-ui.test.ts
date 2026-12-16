import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LocalFixedAssets } from "../../../native/LocalFixedAssets";
import { LocalInvestments } from "../../../native/LocalInvestments";
import { emptyLedger, type LocalLedger } from "./ledger";
import type { FixedAssetRecord } from "./fixed-asset-register";
import type { InvestmentRegister } from "./investment-register";
const stamp="2026-12-16T00:00:00Z";
const wallets=[{id:"w1",name:"Synthetic 1",openingMinor:10000,createdAt:stamp},{id:"w2",name:"Synthetic 2",openingMinor:10000,createdAt:stamp}];
const base={...emptyLedger(),schema:"rasd-ledger-v7" as const,wallets,transfers:[],categories:[],settlements:[],installmentPlans:[],investments:{instruments:[],postings:[]},fixedAssets:[]};
const asset:FixedAssetRecord={id:"asset1",name:"Synthetic asset",walletId:"w1",acquiredOn:"2026-01-01",costMinor:12000,residualMinor:0,usefulMonths:1200,method:"straight-line"};
const common={busy:false,today:()=>"2026-12-16",fmt:(n:number)=>String(n),onBack:()=>{}};
const forbidSave=async()=>{throw new Error("Read-only render must not save");};
test("fixed asset schedule remains collapsed and does not render monthly rows on initial screen",()=>{
 const ledger:LocalLedger={...base,fixedAssets:[asset]};
 const html=renderToStaticMarkup(createElement(LocalFixedAssets,{...common,ledger,onSave:forbidSave}));
 expect(html).toContain("جدول الإهلاك المتوقع");
 expect(html).not.toContain("شهر 1200");
 expect(html).toContain("حفظ الأصل");
});
test("overflowing fixed asset aggregate leaves management and return navigation available",()=>{
 const cost=5_000_000_000_000_000;
 const ledger:LocalLedger={...base,fixedAssets:[{...asset,costMinor:cost},{...asset,id:"asset2",walletId:"w2",costMinor:cost}]};
 const html=renderToStaticMarkup(createElement(LocalFixedAssets,{...common,ledger,onSave:forbidSave}));
 expect(html).toContain("إجمالي الأصول يتجاوز حدود الدقة");
 expect(html).toContain("العودة");
 expect(html).toContain("حفظ الأصل");
});
test("overflowing investment aggregates do not crash the management route",()=>{
 const cost=5_000_000_000_000_000;
 const investments:InvestmentRegister={instruments:[{id:"i1",name:"Synthetic one",unitScale:1},{id:"i2",name:"Synthetic two",unitScale:1}],postings:[{id:"p1",instrumentId:"i1",walletId:"w1",date:"2026-01-01",kind:"buy",units:1,amountMinor:cost},{id:"p2",instrumentId:"i2",walletId:"w2",date:"2026-01-01",kind:"buy",units:1,amountMinor:cost}]};
 const ledger:LocalLedger={...base,investments};
 const html=renderToStaticMarkup(createElement(LocalInvestments,{...common,ledger,onSave:forbidSave}));
 expect(html).toContain("إجمالي التقرير يتجاوز حدود الدقة");
 expect(html).toContain("العودة");
 expect(html).toContain("إضافة استثمار");
});
