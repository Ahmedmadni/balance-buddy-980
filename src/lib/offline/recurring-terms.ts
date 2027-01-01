import { installmentCivilDate } from "./installment-terms";
import type { LocalEntry } from "./ledger";

export const recurringFrequencies = ["daily", "weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual"] as const;
export type RecurringFrequency = typeof recurringFrequencies[number];
export interface RecurringTerms {
  id: string;
  walletId: string;
  kind: LocalEntry["kind"];
  amountMinor: number;
  note: string;
  categoryId?: string;
  firstDue: string;
  endDue?: string;
  frequency: RecurringFrequency;
  /** Maximum occurrences from firstDue, not from the preview window. */
  maxOccurrences?: number;
  /** Optional multiplier of the selected frequency. */
  interval?: number;
  /** Inclusive pause start and exclusive resume date; omitted resume means indefinite. */
  pauses?: readonly { from: string; resumeOn?: string }[];
}
export interface RecurringReferences {
  walletIds: ReadonlySet<string>;
  categoryKinds: ReadonlyMap<string, LocalEntry["kind"]>;
}
const MAX_TEMPLATES = 1000;
const MAX_PAUSES = 1000;
const MAX_AMOUNT_MINOR = 100_000_000_000_00;
const requiredKeys = ["id","walletId","kind","amountMinor","note","firstDue","frequency"];
const allowed = [...requiredKeys,"categoryId","endDue","maxOccurrences","interval","pauses"];
function record(value:unknown,keys:readonly string[],required:readonly string[]=[]):value is Record<string,unknown>{
  if(typeof value!=="object"||value===null||Array.isArray(value))return false;
  const prototype=Object.getPrototypeOf(value);
  return (prototype===Object.prototype||prototype===null)&&Object.keys(value).every(key=>keys.includes(key))&&required.every(key=>Object.hasOwn(value,key));
}
function civilDate(value:unknown):Date{
  if(typeof value!=="string")throw new Error("تاريخ العملية الدورية غير صالح.");
  return installmentCivilDate(value);
}
function positiveInteger(value:unknown,max=Number.MAX_SAFE_INTEGER):value is number{
  return typeof value==="number"&&Number.isSafeInteger(value)&&value>=1&&value<=max;
}

/** Parse untrusted terms exactly once, without calling validateLedger or
 * projecting occurrences. This deliberately accepts only configuration data,
 * not computed status, balances or execution history. */
export function validateRecurringTerms(input:unknown,references:RecurringReferences){
  if(!record(input,allowed,requiredKeys)||typeof input.id!=="string"||!input.id.trim()||input.id.length>180||
    typeof input.walletId!=="string"||!references.walletIds.has(input.walletId)||
    (input.kind!=="income"&&input.kind!=="expense")||!positiveInteger(input.amountMinor,MAX_AMOUNT_MINOR)||
    typeof input.note!=="string"||input.note.length>400)
    throw new Error("شروط العملية الدورية غير صالحة.");
  if(input.categoryId!==undefined&&(typeof input.categoryId!=="string"||references.categoryKinds.get(input.categoryId)!==input.kind))
    throw new Error("تصنيف العملية الدورية غير صالح.");
  if(typeof input.frequency!=="string"||!(recurringFrequencies as readonly string[]).includes(input.frequency))
    throw new Error("تكرار غير صالح.");
  if(input.maxOccurrences!==undefined&&!positiveInteger(input.maxOccurrences))throw new Error("عدد مرات التكرار غير صالح.");
  const interval=input.interval===undefined?1:input.interval;
  if(!positiveInteger(interval,3660))throw new Error("فاصل التكرار غير صالح.");
  const anchor=civilDate(input.firstDue);
  const end=input.endDue===undefined?undefined:civilDate(input.endDue);
  if(end&&end.getTime()<anchor.getTime())throw new Error("نطاق العملية الدورية غير صالح.");
  const pauseTerms:{from:string;resumeOn?:string}[]=[];
  const pauseWindows:{start:number;resume:number}[]=[];
  if(input.pauses!==undefined){
    if(!Array.isArray(input.pauses)||input.pauses.length>MAX_PAUSES)throw new Error("نوافذ إيقاف العملية الدورية غير صالحة.");
    for(const pause of input.pauses){
      if(!record(pause,["from","resumeOn"],["from"]))throw new Error("نطاق إيقاف التكرار غير صالح.");
      const start=civilDate(pause.from).getTime();
      const resume=pause.resumeOn===undefined?Infinity:civilDate(pause.resumeOn).getTime();
      if(resume<=start)throw new Error("نطاق إيقاف التكرار غير صالح.");
      pauseWindows.push({start,resume});
      pauseTerms.push({from:pause.from as string,...(pause.resumeOn===undefined?{}:{resumeOn:pause.resumeOn as string})});
    }
  }
  const terms:RecurringTerms={id:input.id,walletId:input.walletId,kind:input.kind,amountMinor:input.amountMinor,note:input.note,
    firstDue:input.firstDue as string,frequency:input.frequency as RecurringFrequency,
    ...(input.categoryId===undefined?{}:{categoryId:input.categoryId}),
    ...(input.endDue===undefined?{}:{endDue:input.endDue as string}),
    ...(input.maxOccurrences===undefined?{}:{maxOccurrences:input.maxOccurrences}),
    ...(input.interval===undefined?{}:{interval}),
    ...(input.pauses===undefined?{}:{pauses:pauseTerms})};
  return {terms,anchor,endDueTime:end?.getTime(),interval,pauseWindows};
}

/** Strict input boundary for the future encrypted template register. It
 * returns defensive clones and does not mutate the supplied ledger or input.
 * Reserved IDs can include every other record in the caller's vault schema. */
export function validateRecurringTemplateList(input:unknown,references:RecurringReferences,reservedIds:ReadonlySet<string>=new Set()):RecurringTerms[]{
  if(!Array.isArray(input)||input.length>MAX_TEMPLATES)throw new Error("سجل العمليات الدورية غير صالح.");
  const ids=new Set<string>();
  const result:RecurringTerms[]=[];
  for(const value of input){
    const {terms}=validateRecurringTerms(value,references);
    // Posting identity canonicalizes surrounding whitespace. Reject ambiguity
    // at persistence instead of allowing multiple wallet/template aliases.
    if(terms.id.length>80||terms.id!==terms.id.trim()||terms.walletId!==terms.walletId.trim()||
       ids.has(terms.id)||reservedIds.has(terms.id))throw new Error("معرف العملية الدورية مكرر أو غير صالح.");
    ids.add(terms.id);result.push(terms);
  }
  return result;
}
