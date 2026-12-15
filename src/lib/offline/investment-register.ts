import { projectInvestment, type InvestmentMovement } from "./investment-cost";

export type InvestmentInstrument = { id: string; name: string; unitScale: number; marketValueMinor?: number; valuationDate?: string };
export type InvestmentPosting = InvestmentMovement & {
  id: string; instrumentId: string; walletId: string; date: string;
};
export type InvestmentRegister = {
  instruments: readonly InvestmentInstrument[];
  postings: readonly InvestmentPosting[];
};

function record(value:unknown,allowed:readonly string[]):boolean {
 return typeof value==="object"&&value!==null&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k));
}
function validId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 80;
}
function validDate(value: string): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

/** Validate references and project cash effects without mutating wallets.
 * Posting order is authoritative; dates are descriptive, not a sort key. */
export function projectInvestmentRegister(register: InvestmentRegister, walletIds: readonly string[]) {
  if(!record(register,["instruments","postings"])||!Array.isArray(register.instruments)||!Array.isArray(register.postings)||register.instruments.length>10000||register.postings.length>200000)
    throw new Error("بنية سجل الاستثمارات غير سليمة.");
  const ids = new Set<string>();
  const wallets = new Set(walletIds);
  const grouped = new Map<string, InvestmentPosting[]>();
  const cash = new Map<string, bigint>();
  for (const instrument of register.instruments) {
    if (!record(instrument,["id","name","unitScale","marketValueMinor","valuationDate"])||!validId(instrument.id) || ids.has(instrument.id) ||
        typeof instrument.name !== "string" || !instrument.name.trim() || instrument.name.length > 180 ||
        ![1,10,100,1000,10000,100000,1000000].includes(instrument.unitScale) ||
        ((instrument.marketValueMinor === undefined) !== (instrument.valuationDate === undefined)) ||
        (instrument.marketValueMinor !== undefined && (!Number.isSafeInteger(instrument.marketValueMinor) || instrument.marketValueMinor < 0 || !validDate(instrument.valuationDate!))))
      throw new Error("بيانات أصل استثماري غير سليمة.");
    ids.add(instrument.id);
    grouped.set(instrument.id, []);
  }
  for (const posting of register.postings) {
    if (!record(posting,["id","instrumentId","walletId","date","kind","amountMinor","units"])||
        !["buy","sell","distribution"].includes(posting.kind)||
        (posting.kind==="distribution"?"units" in posting:!Number.isSafeInteger(posting.units)||posting.units<=0)||
        !validId(posting.id) || ids.has(posting.id) || !wallets.has(posting.walletId) ||
        !grouped.has(posting.instrumentId) || !validDate(posting.date) ||
        !Number.isSafeInteger(posting.amountMinor) || posting.amountMinor < 0)
      throw new Error("حركة استثمارية غير سليمة.");
    ids.add(posting.id);
    grouped.get(posting.instrumentId)!.push(posting);
    const amount = BigInt(posting.amountMinor);
    cash.set(posting.walletId, (cash.get(posting.walletId) ?? 0n) + (posting.kind === "buy" ? -amount : amount));
  }
  const positions = new Map(register.instruments.map(instrument => [instrument.id, projectInvestment(grouped.get(instrument.id)!, instrument.marketValueMinor)]));
  const walletDeltaMinor = new Map<string, number>();
  for (const [id, amount] of cash) {
    if (amount > BigInt(Number.MAX_SAFE_INTEGER) || amount < BigInt(Number.MIN_SAFE_INTEGER))
      throw new Error("أثر الاستثمار على المحفظة يتجاوز حدود الدقة.");
    walletDeltaMinor.set(id, Number(amount));
  }
  return { positions, walletDeltaMinor };
}

/** Replace or remove a posting in place, preserving posting order and identity.
 * Invalidate valuations for affected positions; reject invalid remaining history. */
export function correctInvestmentPosting(register: InvestmentRegister, id: string, replacement: InvestmentPosting | null, walletIds: readonly string[]): InvestmentRegister {
  const original=register.postings.find(p=>p.id===id);
  if(!original || (replacement && replacement.id!==id)) throw new Error("الحركة الاستثمارية غير موجودة أو تغير معرفها.");
  const affected=new Set([original.instrumentId,replacement?.instrumentId]);
  const next:InvestmentRegister={
    instruments:register.instruments.map(i=>{
      if(!affected.has(i.id)) return i;
      const {marketValueMinor,valuationDate,...rest}=i;
      void marketValueMinor; void valuationDate;
      return rest;
    }),
    postings:register.postings.flatMap(p=>p.id!==id?[p]:replacement?[{...replacement}]:[]),
  };
  projectInvestmentRegister(next,walletIds);
  return next;
}
