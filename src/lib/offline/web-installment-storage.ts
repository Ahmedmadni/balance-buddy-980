import { decodePurchaseInstallments, type LocalInstallmentRecord } from "./purchase-installment-records";

export const LEGACY_INSTALLMENTS_KEY = "rasd-web-sales-installments-v1";
export const installmentAccountKey = (ownerId: string) => "rasd-web-sales-installments-v2:" + ownerId;
export const WEB_INSTALLMENTS_UPDATED = "rasd-web-installments-updated";

/** Web #123 had no native vault count limit. Never discard its raw records. */
export function readInstallmentStorage(raw: string | null, allowPartial = false) {
  const value: unknown = JSON.parse(raw ?? "[]");
  if (!Array.isArray(value)) throw new Error("صيغة سجل أقساط المبيعات غير صالحة.");
  const records: LocalInstallmentRecord[] = [];
  const ids = new Set<string>(), refs = new Set<string>();
  let unreadable = 0;
  for (const item of value) {
    try {
      const record = decodePurchaseInstallments([item])[0];
      const ref = record.plan.terms.saleId.normalize("NFKC").trim().toLowerCase();
      if (ids.has(record.plan.id) || refs.has(ref)) throw new Error("مرجع البيع مسجل بالفعل.");
      ids.add(record.plan.id); refs.add(ref); records.push(record);
    } catch (error) {
      if (!allowPartial) throw error;
      unreadable++;
    }
  }
  return { records, unreadable };
}

export const parseInstallmentStorage = (raw: string | null) => readInstallmentStorage(raw).records;

export function writeInstallmentStorage(storage: Pick<Storage, "getItem" | "setItem">, key: string,
  change: (records: readonly LocalInstallmentRecord[]) => LocalInstallmentRecord[]) {
  const previous = parseInstallmentStorage(storage.getItem(key));
  const encoded = JSON.stringify(change(previous));
  parseInstallmentStorage(encoded);
  storage.setItem(key, encoded);
}
