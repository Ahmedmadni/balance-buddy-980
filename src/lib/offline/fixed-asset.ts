export type FixedAssetTerms = {
  costMinor:number; residualMinor:number; usefulMonths:number;
  method:"straight-line"|"declining-balance"; annualRateBps?:number;
};
function integer(n:number,min=0){if(!Number.isSafeInteger(n)||n<min)throw new Error("قيمة الأصل غير سليمة.");return BigInt(n);}
function safe(n:bigint){if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER))throw new Error("قيمة الأصل تتجاوز حدود الدقة.");return Number(n);}
function validatedTerms(terms:FixedAssetTerms){
  const cost=integer(terms.costMinor,1),residual=integer(terms.residualMinor);
  integer(terms.usefulMonths,1);
  if(residual>cost||terms.usefulMonths>1200)throw new Error("عمر الأصل أو قيمته المتبقية غير سليمة.");
  let rate:bigint|null=null;
  if(terms.method==="straight-line"){
    if(terms.annualRateBps!==undefined)throw new Error("معدل الإهلاك غير مطلوب للقسط الثابت.");
  }else if(terms.method==="declining-balance"){
    rate=integer(terms.annualRateBps??0,1);
    if(rate>10000n)throw new Error("معدل الإهلاك غير سليم.");
  }else throw new Error("طريقة الإهلاك غير معتمدة.");
  return {cost,base:cost-residual,usefulMonths:terms.usefulMonths,rate};
}
function depreciationForMonth(t:ReturnType<typeof validatedTerms>,month:number,previous:bigint){
  if(month===t.usefulMonths)return t.base;
  if(t.rate===null)return t.base*BigInt(month)/BigInt(t.usefulMonths);
  const remaining=t.base-previous;
  const charge=(t.cost-previous)*t.rate/120000n;
  return previous+(charge>remaining?remaining:charge);
}
/** Full completed months only; no depreciation before acquisition.
 * Declining balance uses nominal annual rate / 12, rounded down monthly,
 * with remaining depreciable cost released at the end of useful life. */
export function projectFixedAsset(terms:FixedAssetTerms,completedMonths:number,disposalProceedsMinor?:number){
  const t=validatedTerms(terms);integer(completedMonths);
  const months=Math.min(completedMonths,t.usefulMonths);
  let depreciation=0n;
  if(t.rate===null)depreciation=t.base*BigInt(months)/BigInt(t.usefulMonths);
  else for(let month=1;month<=months;month++)depreciation=depreciationForMonth(t,month,depreciation);
  const book=t.cost-depreciation;
  const proceeds=disposalProceedsMinor===undefined?null:integer(disposalProceedsMinor);
  return {accumulatedDepreciationMinor:safe(depreciation),bookValueMinor:safe(book),disposalGainMinor:proceeds===null?null:safe(proceeds-book),acquisitionCashMinor:-safe(t.cost),disposalCashMinor:proceeds===null?null:safe(proceeds)};
}
/** Generate the original useful-life schedule in one pass. Each row agrees
 * with the point-in-time projection, including rounding and residual value. */
export function buildFixedAssetDepreciationSchedule(terms:FixedAssetTerms){
  const t=validatedTerms(terms);
  let accumulated=0n;
  return Array.from({length:t.usefulMonths},(_,i)=>{
    const month=i+1;
    const next=depreciationForMonth(t,month,accumulated);
    const row={month,depreciationMinor:safe(next-accumulated),accumulatedDepreciationMinor:safe(next),bookValueMinor:safe(t.cost-next)};
    accumulated=next;
    return row;
  });
}
