import {projectFixedAssetRegister,type FixedAssetRecord} from "./fixed-asset-register";
import { projectInvestmentRegister, type InvestmentRegister } from "./investment-register";
import { validateInstallmentTerms } from "./installment-terms";

/**
 * Rasd Android offline v1. Monetary amounts use integer halalas to avoid
 * floating point accounting errors. These records never leave the device.
 */
export interface LocalWallet { id: string; name: string; openingMinor: number; createdAt: string; }
export interface LocalEntry {
  id: string; walletId: string; kind: "income" | "expense";
  amountMinor: number; note: string; date: string; createdAt: string; categoryId?: string;
}
export interface LocalCategory { id: string; name: string; kind: LocalEntry["kind"]; createdAt: string; }
export interface LocalDebt {
  id: string; person: string; direction: "owed_to_me" | "i_owe";
  amountMinor: number; note: string; dueDate: string | null; createdAt: string;
}
export interface LocalDebtSettlement { id: string; debtId: string; walletId: string; amountMinor: number; date: string; note: string; createdAt: string; reversesId?: string; }
export interface LocalTransfer {
  id: string; fromWalletId: string; toWalletId: string;
  amountMinor: number; note: string; date: string; createdAt: string;
}
export interface LocalInstallmentPlan { debtId: string; count: number; firstDue: string; }
type LedgerRecords = {
  currency: "SAR"; wallets: LocalWallet[]; entries: LocalEntry[]; debts: LocalDebt[];
};
/** Old vaults remain readable. A new schema prevents older clients from
 * silently ignoring transfers and displaying incorrect wallet balances. */
export type LocalLedger = LedgerRecords & (
  { schema: "rasd-ledger-v1"; transfers?: never; categories?: never; settlements?: never; installmentPlans?: never; investments?: never; fixedAssets?: never } |
  { schema: "rasd-ledger-v2"; transfers: LocalTransfer[]; categories?: never; settlements?: never; installmentPlans?: never; investments?: never; fixedAssets?: never } |
  { schema: "rasd-ledger-v3"; transfers: LocalTransfer[]; categories: LocalCategory[]; settlements?: never; installmentPlans?: never; investments?: never; fixedAssets?: never } |
  { schema: "rasd-ledger-v4"; transfers: LocalTransfer[]; categories: LocalCategory[]; settlements: LocalDebtSettlement[]; installmentPlans?: never; investments?: never; fixedAssets?: never } |
  { schema: "rasd-ledger-v5"; transfers: LocalTransfer[]; categories: LocalCategory[]; settlements: LocalDebtSettlement[]; installmentPlans: LocalInstallmentPlan[]; investments?: never; fixedAssets?: never } |
  { schema: "rasd-ledger-v6"; transfers: LocalTransfer[]; categories: LocalCategory[]; settlements: LocalDebtSettlement[]; installmentPlans: LocalInstallmentPlan[]; investments: InvestmentRegister; fixedAssets?: never } |
  { schema: "rasd-ledger-v7"; transfers: LocalTransfer[]; categories: LocalCategory[]; settlements: LocalDebtSettlement[]; installmentPlans: LocalInstallmentPlan[]; investments: InvestmentRegister; fixedAssets: FixedAssetRecord[] }
);
export const emptyLedger = (): LocalLedger => ({
  schema: "rasd-ledger-v1", currency: "SAR", wallets: [], entries: [], debts: [],
});
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const minor = (v: unknown) => typeof v === "number" &&
  Number.isSafeInteger(v) && v >= 0 && v <= 100_000_000_000_00;
const required = (v: unknown, max = 180) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;
const isoDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function validateLedger(input: unknown): LocalLedger {
  if (!isRecord(input) || !["rasd-ledger-v1", "rasd-ledger-v2", "rasd-ledger-v3", "rasd-ledger-v4", "rasd-ledger-v5","rasd-ledger-v6","rasd-ledger-v7"].includes(input.schema as string) ||
      (input.schema === "rasd-ledger-v1" && "transfers" in input) ||
      (input.schema !== "rasd-ledger-v1" && (!Array.isArray(input.transfers) || input.transfers.length > 200000)) ||
      (!["rasd-ledger-v3","rasd-ledger-v4","rasd-ledger-v5","rasd-ledger-v6","rasd-ledger-v7"].includes(input.schema as string) && "categories" in input) ||
      (["rasd-ledger-v3","rasd-ledger-v4","rasd-ledger-v5","rasd-ledger-v6","rasd-ledger-v7"].includes(input.schema as string) && (!Array.isArray(input.categories) || input.categories.length > 10000)) ||
      (input.schema !== "rasd-ledger-v4" && (input.schema !== "rasd-ledger-v5" && (input.schema !== "rasd-ledger-v6" && input.schema !== "rasd-ledger-v7")) && "settlements" in input) ||
      ((input.schema === "rasd-ledger-v4" || (input.schema === "rasd-ledger-v5" || (input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7"))) && (!Array.isArray(input.settlements) || input.settlements.length > 200000)) ||
      ((input.schema !== "rasd-ledger-v5" && (input.schema !== "rasd-ledger-v6" && input.schema !== "rasd-ledger-v7")) && "installmentPlans" in input) ||
      ((input.schema === "rasd-ledger-v5" || (input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7")) && (!Array.isArray(input.installmentPlans) || input.installmentPlans.length > 200000)) ||
      (input.schema !== "rasd-ledger-v7" && "fixedAssets" in input) ||
      (input.schema === "rasd-ledger-v7" && (!Array.isArray(input.fixedAssets) || input.fixedAssets.length > 10000)) ||
      ((input.schema !== "rasd-ledger-v6" && input.schema !== "rasd-ledger-v7") && "investments" in input) ||
      ((input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7") && (!isRecord(input.investments) || !Array.isArray(input.investments.instruments) || !Array.isArray(input.investments.postings) || input.investments.instruments.length > 10000 || input.investments.postings.length > 200000)) ||
      input.currency !== "SAR" || !Array.isArray(input.wallets) ||
      !Array.isArray(input.entries) || !Array.isArray(input.debts) ||
      input.wallets.length > 10000 || input.entries.length > 200000 ||
      input.debts.length > 200000) throw new Error("صيغة بيانات رصد المحلية غير معتمدة.");
  const ids = new Set<string>(), walletIds = new Set<string>();
  for (const w of input.wallets) {
    if (!isRecord(w) || !required(w.id, 80) || !required(w.name) ||
        !minor(w.openingMinor) || !required(w.createdAt, 40) || ids.has(w.id as string))
      throw new Error("بيانات محفظة غير سليمة.");
    ids.add(w.id as string); walletIds.add(w.id as string);
  }
  const categoryKinds = new Map<string, LocalEntry["kind"]>();
  if (input.schema === "rasd-ledger-v3" || (input.schema === "rasd-ledger-v4" || (input.schema === "rasd-ledger-v5" || (input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7")))) {
    const names = new Set<string>();
    for (const c of input.categories as unknown[]) {
      if (!isRecord(c) || !required(c.id, 80) || ids.has(c.id as string) ||
          !required(c.name) || !["income", "expense"].includes(c.kind as string) || !required(c.createdAt, 40))
        throw new Error("تصنيف مالي غير سليم.");
      const name = `${c.kind}:${(c.name as string).normalize("NFKC").trim().toLowerCase()}`;
      if (names.has(name)) throw new Error("اسم التصنيف مكرر.");
      names.add(name); ids.add(c.id as string); categoryKinds.set(c.id as string, c.kind as LocalEntry["kind"]);
    }
  }
  for (const e of input.entries) {
    if (!isRecord(e) || !required(e.id, 80) || ids.has(e.id as string) ||
        !walletIds.has(e.walletId as string) ||
        !["income", "expense"].includes(e.kind as string) ||
        !minor(e.amountMinor) || e.amountMinor === 0 ||
        typeof e.note !== "string" || e.note.length > 400 ||
        !isoDate(e.date) || !required(e.createdAt, 40) ||
        ("categoryId" in e && (!["rasd-ledger-v3","rasd-ledger-v4","rasd-ledger-v5","rasd-ledger-v6","rasd-ledger-v7"].includes(input.schema as string) ||
          typeof e.categoryId !== "string" || categoryKinds.get(e.categoryId) !== e.kind)))
      throw new Error("عملية مالية غير سليمة أو مرتبطة بمحفظة غير موجودة.");
    ids.add(e.id as string);
  }
  const debtAmounts = new Map<string, bigint>();
  for (const d of input.debts) {
    if (!isRecord(d) || !required(d.id, 80) || ids.has(d.id as string) ||
        !required(d.person) || !["owed_to_me", "i_owe"].includes(d.direction as string) ||
        !minor(d.amountMinor) || d.amountMinor === 0 ||
        typeof d.note !== "string" || d.note.length > 400 ||
        (d.dueDate !== null && !isoDate(d.dueDate)) ||
        !required(d.createdAt, 40))
      throw new Error("سجل دين غير سليم.");
    ids.add(d.id as string); debtAmounts.set(d.id as string, BigInt(d.amountMinor as number));
  }
  if ((input.schema === "rasd-ledger-v5" || (input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7"))) {
    const planned = new Set<string>();
    for (const plan of input.installmentPlans as unknown[]) {
      if (!isRecord(plan) || Object.keys(plan).length !== 3 || typeof plan.debtId !== "string" ||
          !debtAmounts.has(plan.debtId) || planned.has(plan.debtId) ||
          typeof plan.count !== "number" || typeof plan.firstDue !== "string")
        throw new Error("خطة أقساط غير سليمة أو مكررة.");
      validateInstallmentTerms(Number(debtAmounts.get(plan.debtId)!), plan.count, plan.firstDue);
      planned.add(plan.debtId);
    }
  }
  if (input.schema !== "rasd-ledger-v1") {
    for (const t of input.transfers as unknown[]) {
      if (!isRecord(t) || !required(t.id, 80) || ids.has(t.id as string) ||
          !walletIds.has(t.fromWalletId as string) || !walletIds.has(t.toWalletId as string) ||
          t.fromWalletId === t.toWalletId || !minor(t.amountMinor) || t.amountMinor === 0 ||
          typeof t.note !== "string" || t.note.length > 400 ||
          !realDate(t.date) || !required(t.createdAt, 40))
        throw new Error("بيانات تحويل غير سليمة.");
      ids.add(t.id as string);
    }
    if ((input.schema === "rasd-ledger-v4" || (input.schema === "rasd-ledger-v5" || (input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7")))) {
      const values = input.settlements as LocalDebtSettlement[];
      const byId = new Map<string,LocalDebtSettlement>();
      const indices = new Map<string,number>();
      for (const value of values as unknown[]) {
        if (!isRecord(value) || !required(value.id,80) || ids.has(value.id as string) ||
            !required(value.debtId,80) || !debtAmounts.has(value.debtId as string) ||
            !walletIds.has(value.walletId as string) || !minor(value.amountMinor) || value.amountMinor === 0 ||
            !realDate(value.date) || typeof value.note !== "string" || value.note.length > 400 ||
            !required(value.createdAt,40) || ("reversesId" in value && !required(value.reversesId,80)))
          throw new Error("تسوية دين غير سليمة.");
        indices.set(value.id as string,byId.size);
        byId.set(value.id as string,value as unknown as LocalDebtSettlement); ids.add(value.id as string);
      }
      const reversed = new Set<string>();
      values.forEach((value,index)=>{
        if (!value.reversesId) return;
        const originalIndex = (indices.get(value.reversesId) ?? -1);
        const original = byId.get(value.reversesId);
        if (!original || original.reversesId || originalIndex < 0 || originalIndex >= index ||
            original.debtId !== value.debtId || original.walletId !== value.walletId ||
            original.amountMinor !== value.amountMinor || reversed.has(original.id))
          throw new Error("عكس التسوية غير مطابق أو مكرر.");
        reversed.add(original.id);
      });
      const settled = new Map<string,bigint>();
      for (const value of values) if (!value.reversesId && !reversed.has(value.id))
        settled.set(value.debtId,(settled.get(value.debtId) ?? 0n)+BigInt(value.amountMinor));
      for (const [debtId,total] of settled) {
        if (total > debtAmounts.get(debtId)!) throw new Error("قيمة التسويات تتجاوز أصل الدين.");
      }
    }
    if ((input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7")) {
      const register = input.investments as unknown as InvestmentRegister;
      projectInvestmentRegister(register, [...walletIds]);
      for (const record of [...register.instruments, ...register.postings]) {
        if (ids.has(record.id)) throw new Error("معرف استثماري مكرر.");
        ids.add(record.id);
      }
    }
    if (input.schema === "rasd-ledger-v7") {
      const assets=input.fixedAssets as unknown as FixedAssetRecord[];
      projectFixedAssetRegister(assets,[...walletIds],"9999-12-31");
      for(const asset of assets){if(ids.has(asset.id))throw new Error("معرف أصل مكرر.");ids.add(asset.id);}
    }
    // Fail closed on unrepresentable balances before saving or unlocking v2.
    exactBalances(input as unknown as LocalLedger);
    if ((input.schema === "rasd-ledger-v4" || (input.schema === "rasd-ledger-v5" || (input.schema === "rasd-ledger-v6" || input.schema === "rasd-ledger-v7")))) debtTotals(input as unknown as LocalLedger);
  }
  return input as unknown as LocalLedger;
}
export const walletBalanceMinor = (w: LocalWallet, entries: LocalEntry[]) =>
  w.openingMinor + entries.filter(e => e.walletId === w.id)
    .reduce((sum, e) => sum + (e.kind === "income" ? e.amountMinor : -e.amountMinor), 0);
export function parseSAR(input: string): number {
  const normalized = input.trim().replace(/[٠-٩]/g, c => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace(/[۰-۹]/g, c => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
  if (!/^(?:\d{1,10})(?:\.\d{1,2})?$/.test(normalized))
    throw new Error("أدخل مبلغًا صحيحًا بالريال، وبحد أقصى منزلتين عشريتين.");
  const [riyals, halalas = ""] = normalized.split(".");
  const amount = Number(riyals) * 100 + Number((halalas + "00").slice(0, 2));
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100_000_000_000_00)
    throw new Error("المبلغ خارج الحدود المسموحة.");
  return amount;
}

function realDate(value: unknown): boolean {
  if (typeof value !== "string" || !isoDate(value)) return false;
  const n = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === value;
}
function safeMinor(n: bigint): number {
  if (n > BigInt(Number.MAX_SAFE_INTEGER) || n < BigInt(Number.MIN_SAFE_INTEGER))
    throw new Error("الرصيد يتجاوز حدود الدقة الحسابية.");
  return Number(n);
}
/** Calculate each wallet and the grand total exactly; a transfer is one record
 * with equal debit/credit effects, never an income or expense entry. */
function exactBalances(ledger: LocalLedger) {
  const balances = new Map(ledger.wallets.map(w => [w.id, BigInt(w.openingMinor)]));
  for (const e of ledger.entries) {
    balances.set(e.walletId, balances.get(e.walletId)! +
      (e.kind === "income" ? BigInt(e.amountMinor) : -BigInt(e.amountMinor)));
  }
  for (const t of ledger.transfers ?? []) {
    const amount = BigInt(t.amountMinor);
    balances.set(t.fromWalletId, balances.get(t.fromWalletId)! - amount);
    balances.set(t.toWalletId, balances.get(t.toWalletId)! + amount);
  }
  if ((ledger.schema === "rasd-ledger-v4" || (ledger.schema === "rasd-ledger-v5" || (ledger.schema === "rasd-ledger-v6" || ledger.schema === "rasd-ledger-v7")))) {
    const directions = new Map(ledger.debts.map(d=>[d.id,d.direction]));
    // Include original and reversal as equal opposite cash effects.
    for (const payment of ledger.settlements) {
      const amount = BigInt(payment.amountMinor);
      const sign = directions.get(payment.debtId) === "owed_to_me" ? 1n : -1n;
      balances.set(payment.walletId, balances.get(payment.walletId)! + sign*(payment.reversesId?-amount:amount));
    }
  }
  if ((ledger.schema === "rasd-ledger-v6" || ledger.schema === "rasd-ledger-v7")) {
    for (const [id, delta] of projectInvestmentRegister(ledger.investments, [...balances.keys()]).walletDeltaMinor)
      balances.set(id, balances.get(id)! + BigInt(delta));
  }
  if (ledger.schema === "rasd-ledger-v7") {
    for(const [id,delta] of projectFixedAssetRegister(ledger.fixedAssets,[...balances.keys()],"9999-12-31").walletDeltaMinor)
      balances.set(id,balances.get(id)!+BigInt(delta));
  }
  let total = 0n;
  const walletMinor = new Map<string, number>();
  for (const [id, balance] of balances) {
    walletMinor.set(id, safeMinor(balance));
    total += balance;
  }
  return { walletMinor, totalMinor: safeMinor(total) };
}
/** Preserve legacy v1 calculation behavior until migration. */
export function ledgerBalances(ledger: LocalLedger) {
  if (ledger.schema !== "rasd-ledger-v1") return exactBalances(ledger);
  const walletMinor = new Map(ledger.wallets.map(w => [w.id, walletBalanceMinor(w, ledger.entries)]));
  return { walletMinor, totalMinor: [...walletMinor.values()].reduce((sum, n) => sum + n, 0) };
}
/** Atomically append one transfer to a new ledger snapshot. No mutation, no
 * artificial income or expense, and no bank operation. Negative balances
 * are permitted, as with ordinary recorded expenses. */
export function appendTransfer(ledger: LocalLedger, transfer: LocalTransfer): LocalLedger {
  return validateLedger({
    ...ledger, schema: ledger.schema === "rasd-ledger-v1" ? "rasd-ledger-v2" : ledger.schema,
    transfers: [...(ledger.transfers ?? []), {...transfer}],
  });
}

/** Replace the financial effect of an existing transfer in one snapshot.
 * Preserve identity and creation time; validate both sides before writing. */
export type TransferCorrection = Pick<LocalTransfer, "fromWalletId" | "toWalletId" | "amountMinor" | "note" | "date">;
export function correctTransfer(ledger: LocalLedger, id: string, correction: TransferCorrection): LocalLedger {
  if (ledger.schema === "rasd-ledger-v1" || !ledger.transfers.some(t => t.id === id))
    throw new Error("التحويل المطلوب غير موجود.");
  const {fromWalletId, toWalletId, amountMinor, note, date} = correction;
  return validateLedger({...ledger, transfers: ledger.transfers.map(t => t.id === id
    ? {...t, fromWalletId, toWalletId, amountMinor, note, date} : t)});
}
/** Remove both sides simultaneously, retain v2 even for an empty history. */
export function removeTransfer(ledger: LocalLedger, id: string): LocalLedger {
  if (ledger.schema === "rasd-ledger-v1" || !ledger.transfers.some(t => t.id === id))
    throw new Error("التحويل المطلوب غير موجود.");
  return validateLedger({...ledger, transfers: ledger.transfers.filter(t => t.id !== id)});
}

/** Validate new entry writes without changing the schema of existing vaults.
 * Old v1 records remain readable; new mutations may not introduce an invalid
 * date or a balance that cannot be represented exactly by the legacy reader. */
function checkedEntrySnapshot(ledger: LocalLedger, entries: LocalEntry[]): LocalLedger {
  const next = validateLedger({...ledger, entries});
  if (next.schema === "rasd-ledger-v1") {
    const exact = exactBalances(next);
    const legacy = ledgerBalances(next);
    if (legacy.totalMinor !== exact.totalMinor ||
        [...exact.walletMinor].some(([id, amount]) => legacy.walletMinor.get(id) !== amount))
      throw new Error("الرصيد يتجاوز حدود الدقة الحسابية.");
  }
  return next;
}
export function appendEntry(ledger: LocalLedger, entry: LocalEntry): LocalLedger {
  if (!realDate(entry.date)) throw new Error("أدخل تاريخًا صحيحًا.");
  return checkedEntrySnapshot(ledger, [...ledger.entries, {...entry}]);
}
export type EntryCorrection = Pick<LocalEntry, "walletId" | "kind" | "amountMinor" | "note" | "date">;
export function correctEntry(ledger: LocalLedger, id: string, correction: EntryCorrection): LocalLedger {
  if (!ledger.entries.some(e => e.id === id)) throw new Error("الحركة المطلوبة غير موجودة.");
  if (!realDate(correction.date)) throw new Error("أدخل تاريخًا صحيحًا.");
  const {walletId, kind, amountMinor, note, date} = correction;
  return checkedEntrySnapshot(ledger, ledger.entries.map(e => e.id === id
    ? (() => {
        const next = {...e, walletId, kind, amountMinor, note, date};
        if (kind !== e.kind) delete next.categoryId;
        return next;
      })() : e));
}
export function removeEntry(ledger: LocalLedger, id: string): LocalLedger {
  if (!ledger.entries.some(e => e.id === id)) throw new Error("الحركة المطلوبة غير موجودة.");
  return checkedEntrySnapshot(ledger, ledger.entries.filter(e => e.id !== id));
}

/** Categories are metadata only; v3 prevents an old reader from silently dropping them. */
export function appendCategory(ledger: LocalLedger, category: LocalCategory): LocalLedger {
  const current = validateLedger(ledger);
  const before = ledgerBalances(current);
  const next = validateLedger({...current, schema: (current.schema === "rasd-ledger-v5" || (current.schema === "rasd-ledger-v6" || current.schema === "rasd-ledger-v7")) || current.schema === "rasd-ledger-v4" ? current.schema : "rasd-ledger-v3", transfers: current.transfers ?? [],
    categories: [...(current.categories ?? []), {...category}]});
  const after = ledgerBalances(next);
  if (before.totalMinor !== after.totalMinor || [...after.walletMinor].some(([id,n]) => before.walletMinor.get(id) !== n))
    throw new Error("تعذر ترقية الخزنة دون تغيير الأرصدة.");
  return next;
}
export function renameCategory(ledger: LocalLedger, id: string, name: string): LocalLedger {
  if ((ledger.schema !== "rasd-ledger-v3" && ledger.schema !== "rasd-ledger-v4" && (ledger.schema !== "rasd-ledger-v5" && (ledger.schema !== "rasd-ledger-v6" && ledger.schema !== "rasd-ledger-v7"))) || !ledger.categories.some(c => c.id === id))
    throw new Error("التصنيف غير موجود.");
  return validateLedger({...ledger, categories: ledger.categories.map(c => c.id === id ? {...c,name} : c)});
}
export function removeCategory(ledger: LocalLedger, id: string): LocalLedger {
  if ((ledger.schema !== "rasd-ledger-v3" && ledger.schema !== "rasd-ledger-v4" && (ledger.schema !== "rasd-ledger-v5" && (ledger.schema !== "rasd-ledger-v6" && ledger.schema !== "rasd-ledger-v7"))) || !ledger.categories.some(c => c.id === id))
    throw new Error("التصنيف غير موجود.");
  if (ledger.entries.some(e => e.categoryId === id)) throw new Error("التصنيف مرتبط بحركات مالية.");
  return validateLedger({...ledger, categories: ledger.categories.filter(c => c.id !== id)});
}
export function assignEntryCategory(ledger: LocalLedger, entryId: string, categoryId: string | null): LocalLedger {
  if ((ledger.schema !== "rasd-ledger-v3" && ledger.schema !== "rasd-ledger-v4" && (ledger.schema !== "rasd-ledger-v5" && (ledger.schema !== "rasd-ledger-v6" && ledger.schema !== "rasd-ledger-v7"))) || !ledger.entries.some(e => e.id === entryId))
    throw new Error("الحركة المطلوبة غير موجودة أو الخزنة غير مهيأة للتصنيفات.");
  return checkedEntrySnapshot(ledger, ledger.entries.map(e => {
    if (e.id !== entryId) return e;
    const next = {...e};
    if (categoryId === null) delete next.categoryId;
    else next.categoryId = categoryId;
    return next;
  }));
}


/** Compose a classified entry mutation into a single validated snapshot.
 * The caller persists only the returned snapshot. Older schemas permit
 * unclassified entries without an implicit schema upgrade. */
function withEntryCategory(ledger: LocalLedger, entryId: string, categoryId: string | null): LocalLedger {
  if (ledger.categories !== undefined) return assignEntryCategory(ledger, entryId, categoryId);
  if (categoryId !== null) throw new Error("التصنيف غير موجود.");
  return ledger;
}
export function appendClassifiedEntry(ledger: LocalLedger, entry: Omit<LocalEntry, "categoryId">, categoryId: string | null): LocalLedger {
  return withEntryCategory(appendEntry(ledger, entry), entry.id, categoryId);
}
export function correctClassifiedEntry(ledger: LocalLedger, entryId: string, correction: EntryCorrection, categoryId: string | null): LocalLedger {
  return withEntryCategory(correctEntry(ledger, entryId, correction), entryId, categoryId);
}


/** Debt declarations are receivables/payables, not cash movements.
 * Settlements require a separate, atomic wallet transaction in a future schema. */
export function debtTotals(ledger: LocalLedger) {
  const settled = new Map<string,bigint>();
  if ((ledger.schema === "rasd-ledger-v4" || (ledger.schema === "rasd-ledger-v5" || (ledger.schema === "rasd-ledger-v6" || ledger.schema === "rasd-ledger-v7")))) {
    const reversed = new Set(ledger.settlements.filter(p=>p.reversesId).map(p=>p.reversesId!));
    for (const p of ledger.settlements) if (!p.reversesId && !reversed.has(p.id))
      settled.set(p.debtId,(settled.get(p.debtId) ?? 0n)+BigInt(p.amountMinor));
  }
  let receivable = 0n, payable = 0n;
  for (const d of ledger.debts) {
    const outstanding = BigInt(d.amountMinor)-(settled.get(d.id) ?? 0n);
    if (d.direction === "owed_to_me") receivable += outstanding;
    else payable += outstanding;
  }
  return { receivableMinor: safeMinor(receivable), payableMinor: safeMinor(payable),
    netMinor: safeMinor(receivable - payable) };
}
export type DebtCorrection = Pick<LocalDebt, "person" | "direction" | "amountMinor" | "note" | "dueDate">;
function checkDebtDueDate(dueDate: string | null) {
  if (dueDate !== null && !realDate(dueDate)) throw new Error("تاريخ الاستحقاق غير صحيح.");
}
function checkedDebtSnapshot(ledger: LocalLedger, debts: LocalDebt[]): LocalLedger {
  const next = validateLedger({...ledger, debts});
  debtTotals(next);
  return next;
}
export function appendDebt(ledger: LocalLedger, debt: LocalDebt): LocalLedger {
  checkDebtDueDate(debt.dueDate);
  return checkedDebtSnapshot(ledger, [...ledger.debts, {...debt}]);
}
export function correctDebt(ledger: LocalLedger, id: string, correction: DebtCorrection): LocalLedger {
  if (!ledger.debts.some(d => d.id === id)) throw new Error("الدين المطلوب غير موجود.");
  const {person, direction, amountMinor, note, dueDate} = correction;
  checkDebtDueDate(dueDate);
  const original = ledger.debts.find(d=>d.id===id)!;
  if (ledger.installmentPlans?.some(plan=>plan.debtId===id) && (original.amountMinor !== amountMinor || original.direction !== direction))
    throw new Error("أزل خطة الأقساط صراحة قبل تغيير أصل الدين أو اتجاهه.");
  if ((ledger.schema === "rasd-ledger-v4" || (ledger.schema === "rasd-ledger-v5" || (ledger.schema === "rasd-ledger-v6" || ledger.schema === "rasd-ledger-v7"))) && ledger.settlements.some(p=>p.debtId===id) &&
      ledger.debts.find(d=>d.id===id)!.direction !== direction)
    throw new Error("لا يمكن تغيير اتجاه دين له تسويات مسجلة.");
  return checkedDebtSnapshot(ledger, ledger.debts.map(d => d.id === id
    ? {...d, person, direction, amountMinor, note, dueDate} : d));
}
export function removeDebt(ledger: LocalLedger, id: string): LocalLedger {
  if (!ledger.debts.some(d => d.id === id)) throw new Error("الدين المطلوب غير موجود.");
  if (ledger.installmentPlans?.some(plan=>plan.debtId===id)) throw new Error("أزل خطة الأقساط قبل حذف الدين.");
  if ((ledger.schema === "rasd-ledger-v4" || (ledger.schema === "rasd-ledger-v5" || (ledger.schema === "rasd-ledger-v6" || ledger.schema === "rasd-ledger-v7"))) && ledger.settlements.some(p=>p.debtId===id))
    throw new Error("لا يمكن حذف دين له سجل تسويات؛ احتفظ بسجل التدقيق.");
  return checkedDebtSnapshot(ledger, ledger.debts.filter(d => d.id !== id));
}

export function debtOutstandingMinor(ledger: LocalLedger, id: string): number {
  const debt = ledger.debts.find(d=>d.id===id);
  if (!debt) throw new Error("الدين المطلوب غير موجود.");
  let settled = 0n;
  if ((ledger.schema === "rasd-ledger-v4" || (ledger.schema === "rasd-ledger-v5" || (ledger.schema === "rasd-ledger-v6" || ledger.schema === "rasd-ledger-v7")))) {
    const reversed = new Set(ledger.settlements.filter(p=>p.reversesId).map(p=>p.reversesId!));
    settled = ledger.settlements.filter(p=>p.debtId===id && !p.reversesId && !reversed.has(p.id))
      .reduce((n,p)=>n+BigInt(p.amountMinor),0n);
  }
  return safeMinor(BigInt(debt.amountMinor)-settled);
}

/** Append-only settlement changes cash once, but is not new income/expense. */
export function appendDebtSettlement(ledger: LocalLedger, settlement: LocalDebtSettlement): LocalLedger {
  if ("reversesId" in settlement) throw new Error("استخدم عملية عكس التسوية المخصصة.");
  if (!ledger.debts.some(d=>d.id===settlement.debtId)) throw new Error("الدين المطلوب غير موجود.");
  const current = validateLedger(ledger);
  if (current.schema === "rasd-ledger-v1") {
    const before = ledgerBalances(current), exact = exactBalances(current);
    if (before.totalMinor !== exact.totalMinor || [...exact.walletMinor].some(([id,n])=>before.walletMinor.get(id)!==n))
      throw new Error("تعذر ترقية الخزنة دون تغيير الأرصدة.");
  }
  return validateLedger({...current, schema:(current.schema==="rasd-ledger-v6" || current.schema==="rasd-ledger-v7") || current.schema==="rasd-ledger-v5"?current.schema:"rasd-ledger-v4", transfers:current.transfers??[],
    categories:current.categories??[], settlements:[...(current.settlements??[]),{...settlement}]});
}
export type DebtSettlementReversal = Pick<LocalDebtSettlement, "id" | "date" | "note" | "createdAt">;
export function reverseDebtSettlement(ledger: LocalLedger, id: string, reversal: DebtSettlementReversal): LocalLedger {
  if (ledger.schema !== "rasd-ledger-v4" && (ledger.schema !== "rasd-ledger-v5" && (ledger.schema !== "rasd-ledger-v6" && ledger.schema !== "rasd-ledger-v7"))) throw new Error("لا توجد تسويات لعكسها.");
  const original = ledger.settlements.find(p=>p.id===id);
  if (!original || original.reversesId || ledger.settlements.some(p=>p.reversesId===id))
    throw new Error("التسوية غير موجودة أو سبق عكسها.");
  return validateLedger({...ledger, settlements:[...ledger.settlements,{...reversal,
    debtId:original.debtId,walletId:original.walletId,amountMinor:original.amountMinor,reversesId:original.id}]});
}

/** Installment terms are metadata. All cash effects remain in settlements.
 * Opt-in upgrade only; never silently upgrade a vault on read. */
export function setInstallmentPlan(ledger: LocalLedger, plan: LocalInstallmentPlan): LocalLedger {
  const current = validateLedger(ledger);
  const before = ledgerBalances(current);
  const next = validateLedger({...current, schema:(current.schema === "rasd-ledger-v6" || current.schema === "rasd-ledger-v7") ? current.schema : "rasd-ledger-v5",
    transfers:current.transfers??[], categories:current.categories??[], settlements:current.settlements??[],
    installmentPlans:[...(current.installmentPlans??[]).filter(item=>item.debtId!==plan.debtId), {...plan}]});
  const after = ledgerBalances(next);
  if (before.totalMinor !== after.totalMinor || [...after.walletMinor].some(([id,n])=>before.walletMinor.get(id)!==n))
    throw new Error("تعذر ترقية الخزنة دون تغيير الأرصدة.");
  return next;
}
export function removeInstallmentPlan(ledger: LocalLedger, debtId: string): LocalLedger {
  if ((ledger.schema !== "rasd-ledger-v5" && (ledger.schema !== "rasd-ledger-v6" && ledger.schema !== "rasd-ledger-v7")) || !ledger.installmentPlans.some(plan=>plan.debtId===debtId))
    throw new Error("خطة الأقساط غير موجودة.");
  return validateLedger({...ledger, installmentPlans:ledger.installmentPlans.filter(plan=>plan.debtId!==debtId)});
}

/** Explicit upgrade; validate the complete register and its cash effects atomically. */
export function setInvestmentRegister(ledger: LocalLedger, investments: InvestmentRegister): LocalLedger {
  const current = validateLedger(ledger);
  const before = ledgerBalances(current);
  const exact = exactBalances(current);
  if (before.totalMinor !== exact.totalMinor || [...exact.walletMinor].some(([id,n])=>before.walletMinor.get(id)!==n))
    throw new Error("تعذر ترقية الخزنة دون تغيير الأرصدة.");
  return validateLedger({...current, schema:current.schema==="rasd-ledger-v7"?"rasd-ledger-v7":"rasd-ledger-v6", transfers:current.transfers??[], categories:current.categories??[], settlements:current.settlements??[], installmentPlans:current.installmentPlans??[], investments:{instruments:investments.instruments.map(x=>({...x})),postings:investments.postings.map(x=>({...x}))}});
}

export function setFixedAssetRegister(ledger:LocalLedger,assets:readonly FixedAssetRecord[]):LocalLedger {
 const current=validateLedger(ledger);
 const before=ledgerBalances(current), exact=exactBalances(current);
 if(before.totalMinor!==exact.totalMinor || [...exact.walletMinor].some(([id,n])=>before.walletMinor.get(id)!==n))
   throw new Error("تعذر ترقية الخزنة دون تغيير الأرصدة.");
 return validateLedger({...current,schema:"rasd-ledger-v7",transfers:current.transfers??[],categories:current.categories??[],settlements:current.settlements??[],installmentPlans:current.installmentPlans??[],investments:current.investments??{instruments:[],postings:[]},fixedAssets:assets.map(a=>({...a,...(a.disposal?{disposal:{...a.disposal}}:{})}))});
}
