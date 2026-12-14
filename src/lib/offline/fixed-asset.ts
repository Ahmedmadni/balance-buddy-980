export type FixedAssetTerms = {
  costMinor:number; residualMinor:number; usefulMonths:number;
  method:"straight-line"|"declining-balance"; annualRateBps?:number;
};
function integer(n:number,min=0){if(!Number.isSafeInteger(n)||n<min)throw new Error("قيمة الأصل غير سليمة.");return BigInt(n);}
function safe(n:bigint){if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER))throw new Error("قيمة الأصل تتجاوز حدود الدقة.");return Number(n);}
/** Full completed months only; no depreciation before acquisition.
 * Declining balance uses nominal annual rate / 12, rounded down monthly,
 * with remaining depreciable cost released at the end of useful life. */
export function projectFixedAsset(terms:FixedAssetTerms,completedMonths:number,disposalProceedsMinor?:number){
  const cost=integer(terms.costMinor,1),residual=integer(terms.residualMinor);
  integer(terms.usefulMonths,1);integer(completedMonths);
  if(residual>cost||terms.usefulMonths>1200)throw new Error("عمر الأصل أو قيمته المتبقية غير سليمة.");
  const months=Math.min(completedMonths,terms.usefulMonths);
  const base=cost-residual;
  let depreciation=0n;
  if(terms.method==="straight-line"){
    if(terms.annualRateBps!==undefined)throw new Error("معدل الإهلاك غير مطلوب للقسط الثابت.");
    depreciation=base*BigInt(months)/BigInt(terms.usefulMonths);
  }else if(terms.method==="declining-balance"){
    const rate=integer(terms.annualRateBps??0,1);
    if(rate>10000n)throw new Error("معدل الإهلاك غير سليم.");
    for(let m=0;m<months;m++){
      const remaining=base-depreciation;
      const charge=(cost-depreciation)*rate/120000n;
      depreciation+=charge>remaining?remaining:charge;
    }
    if(months===terms.usefulMonths)depreciation=base;
  }else throw new Error("طريقة الإهلاك غير معتمدة.");
  const book=cost-depreciation;
  const proceeds=disposalProceedsMinor===undefined?null:integer(disposalProceedsMinor);
  return {accumulatedDepreciationMinor:safe(depreciation),bookValueMinor:safe(book),disposalGainMinor:proceeds===null?null:safe(proceeds-book),acquisitionCashMinor:-safe(cost),disposalCashMinor:proceeds===null?null:safe(proceeds)};
}
