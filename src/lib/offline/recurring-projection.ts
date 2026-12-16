import { installmentCivilDate } from "./installment-terms";
import { validateLedger, type LocalLedger, type LocalEntry } from "./ledger";

export type RecurringFrequency = "daily" | "weekly" | "biweekly" | "monthly" | "quarterly" | "semiannual" | "annual";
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
const DAY = 86_400_000;

/** A projection is never a posted transaction. No implicit writes or cash effects. */
export function projectRecurringEntries(ledger: LocalLedger, terms: RecurringTerms,
  from: string, through: string) {
  const current = validateLedger(ledger);
  if (typeof terms.id !== "string" || !terms.id.trim() || terms.id.length > 180 ||
      !current.wallets.some(w=>w.id===terms.walletId) ||
      (terms.kind !== "income" && terms.kind !== "expense") ||
      !Number.isSafeInteger(terms.amountMinor) || terms.amountMinor < 1 ||
      terms.amountMinor > 100_000_000_000_00 ||
      typeof terms.note !== "string" || terms.note.length > 400)
    throw new Error("شروط العملية الدورية غير صالحة.");
  if (terms.categoryId !== undefined && !current.categories?.some(c=>c.id===terms.categoryId && c.kind===terms.kind))
    throw new Error("تصنيف العملية الدورية غير صالح.");
  if (!["daily", "weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual"].includes(terms.frequency))
    throw new Error("تكرار غير صالح.");
  if (terms.maxOccurrences !== undefined && (!Number.isSafeInteger(terms.maxOccurrences) || terms.maxOccurrences < 1))
    throw new Error("عدد مرات التكرار غير صالح.");
  const interval = terms.interval === undefined ? 1 : terms.interval;
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 3660)
    throw new Error("فاصل التكرار غير صالح.");
  const anchor = installmentCivilDate(terms.firstDue);
  const first = installmentCivilDate(from).getTime();
  const last = installmentCivilDate(through).getTime();
  const stop = terms.endDue === undefined ? last : Math.min(last, installmentCivilDate(terms.endDue).getTime());
  if (last < first || (terms.endDue !== undefined && terms.endDue < terms.firstDue))
    throw new Error("نطاق العملية الدورية غير صالح.");
  // Bound previews to 10 years to avoid unbounded output or expensive enumeration.
  if (last-first > 3660*DAY) throw new Error("نطاق المعاينة يتجاوز عشر سنوات.");
  const pauses = (terms.pauses ?? []).map(pause => {
    const start = installmentCivilDate(pause.from).getTime();
    const resume = pause.resumeOn === undefined ? Infinity : installmentCivilDate(pause.resumeOn).getTime();
    if (resume <= start) throw new Error("نطاق إيقاف التكرار غير صالح.");
    return { start, resume };
  });
  const rows: { templateId: string; date: string; walletId: string; kind: LocalEntry["kind"]; amountMinor: number; note: string; categoryId?: string }[] = [];
  const push = (date: Date) => {
    const time = date.getTime();
    if (time < first || time > stop || pauses.some(p => time >= p.start && time < p.resume)) return;
    rows.push({templateId:terms.id,date:date.toISOString().slice(0,10),walletId:terms.walletId,
      kind:terms.kind,amountMinor:terms.amountMinor,note:terms.note,
      ...(terms.categoryId===undefined?{}:{categoryId:terms.categoryId})});
  };
  if (stop < first || stop < anchor.getTime()) return rows;
  if (terms.frequency === "daily" || terms.frequency === "weekly" || terms.frequency === "biweekly") {
    const step=(terms.frequency === "daily" ? 1 : terms.frequency === "weekly" ? 7 : 14)*DAY*interval;
    const offset=Math.max(0,Math.ceil((first-anchor.getTime())/step));
    for(let n=anchor.getTime()+offset*step;n<=stop;n+=step) {
      if (terms.maxOccurrences !== undefined && (n-anchor.getTime())/step >= terms.maxOccurrences) break;
      push(new Date(n));
    }
  } else {
    const stride=(terms.frequency==="monthly"?1:terms.frequency==="quarterly"?3:terms.frequency==="semiannual"?6:12)*interval;
    const origin=anchor.getUTCFullYear()*12+anchor.getUTCMonth();
    const start=new Date(first);
    const startMonth=start.getUTCFullYear()*12+start.getUTCMonth();
    const end=new Date(stop);
    const endMonth=end.getUTCFullYear()*12+end.getUTCMonth();
    for(let month=origin+Math.max(0,Math.floor((startMonth-origin)/stride))*stride;month<=endMonth;month+=stride){
      if (terms.maxOccurrences !== undefined && (month-origin)/stride >= terms.maxOccurrences) break;
      const year=Math.floor(month/12), m=month%12;
      const day=Math.min(anchor.getUTCDate(),new Date(Date.UTC(year,m+1,0)).getUTCDate());
      push(new Date(Date.UTC(year,m,day)));
    }
  }
  return rows;
}
