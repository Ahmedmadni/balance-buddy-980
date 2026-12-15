import {projectFixedAsset,type FixedAssetTerms} from "./fixed-asset";
export type FixedAssetRecord=FixedAssetTerms & {id:string;name:string;acquiredOn:string;walletId:string;disposal?:{date:string;walletId:string;proceedsMinor:number}};
function record(value:unknown,allowed:readonly string[]):boolean{
 return typeof value==="object"&&value!==null&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k));
}
function date(s:string){if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw new Error("تاريخ الأصل غير صحيح.");const d=new Date(s+"T00:00:00Z");if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw new Error("تاريخ الأصل غير صحيح.");return d;}
export function completedAssetMonths(start:string,end:string){
 const a=date(start),b=date(end);if(end<start)throw new Error("تاريخ التقرير يسبق الاقتناء.");
 const months=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth();
 const last=new Date(b.getTime());last.setUTCMonth(b.getUTCMonth()+1,0);
 return months-(b.getUTCDate()<Math.min(a.getUTCDate(),last.getUTCDate())?1:0);
}
export function projectFixedAssetRegister(records:readonly FixedAssetRecord[],walletIds:readonly string[],asOf:string){
 date(asOf);const ids=new Set<string>(),wallets=new Set(walletIds),cash=new Map<string,bigint>();
 const positions=new Map<string,ReturnType<typeof projectFixedAsset>>();
 function add(id:string,n:number){cash.set(id,(cash.get(id)??0n)+BigInt(n));}
 for(const a of records){
  if(!record(a,["id","name","acquiredOn","walletId","costMinor","residualMinor","usefulMonths","method","annualRateBps","disposal"])||
     (a.disposal!==undefined&&!record(a.disposal,["date","walletId","proceedsMinor"])))throw new Error("بنية سجل الأصل غير سليمة.");
  if(typeof a.id!=="string"||!a.id.trim()||a.id.length>80||ids.has(a.id)||typeof a.name!=="string"||!a.name.trim()||a.name.length>180||!wallets.has(a.walletId))throw new Error("بيانات الأصل غير سليمة.");
  ids.add(a.id);date(a.acquiredOn);
  if(a.disposal){date(a.disposal.date);if(a.disposal.date<a.acquiredOn||!wallets.has(a.disposal.walletId))throw new Error("بيانات الاستبعاد غير سليمة.");}
  projectFixedAsset(a,0,a.disposal?.proceedsMinor);
  if(a.acquiredOn>asOf)continue;
  const disposed=a.disposal&&a.disposal.date<=asOf?a.disposal:undefined;
  const p=projectFixedAsset(a,completedAssetMonths(a.acquiredOn,disposed?.date??asOf),disposed?.proceedsMinor);
  positions.set(a.id,p);add(a.walletId,p.acquisitionCashMinor);
  if(disposed)add(disposed.walletId,p.disposalCashMinor!);
 }
 const walletDeltaMinor=new Map<string,number>();
 for(const [id,n] of cash){if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER))throw new Error("رصيد الأصل يتجاوز حدود الدقة.");walletDeltaMinor.set(id,Number(n));}
 return {positions,walletDeltaMinor};
}
