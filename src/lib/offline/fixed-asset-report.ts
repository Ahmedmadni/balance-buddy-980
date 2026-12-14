import {projectFixedAssetRegister,type FixedAssetRecord} from "./fixed-asset-register";
function safe(n:bigint){if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER))throw new Error("إجمالي الأصول يتجاوز حدود الدقة.");return Number(n);}
export function fixedAssetReport(assets:readonly FixedAssetRecord[],walletIds:readonly string[],asOf:string){
 const {positions}=projectFixedAssetRegister(assets,walletIds,asOf);
 let cost=0n,dep=0n,book=0n,gain=0n,proceeds=0n,disposedBook=0n,active=0,disposed=0;
 for(const a of assets){const p=positions.get(a.id);if(!p)continue;
 if(p.disposalGainMinor!==null){disposed++;gain+=BigInt(p.disposalGainMinor);proceeds+=BigInt(p.disposalCashMinor!);disposedBook+=BigInt(p.bookValueMinor);}
 else{active++;cost+=BigInt(a.costMinor);dep+=BigInt(p.accumulatedDepreciationMinor);book+=BigInt(p.bookValueMinor);}
 }
 return {active,disposed,costMinor:safe(cost),depreciationMinor:safe(dep),bookMinor:safe(book),disposalGainMinor:safe(gain),disposalProceedsMinor:safe(proceeds),disposedBookMinor:safe(disposedBook)};
}
