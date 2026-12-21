import { decodePurchaseInstallments, type LocalInstallmentRecord } from "./purchase-installment-records";

export const LEGACY_INSTALLMENTS_KEY = "rasd-web-sales-installments-v1";
export const installmentAccountKey = (ownerId: string) => "rasd-web-sales-installments-v2:" + ownerId;
export const WEB_INSTALLMENTS_UPDATED = "rasd-web-installments-updated";

export function parseInstallmentStorage(raw: string | null) {
  return decodePurchaseInstallments(JSON.parse(raw ?? "[]"));
}

export function writeInstallmentStorage(storage: Pick<Storage, "getItem" | "setItem">, key: string,
  change: (records: readonly LocalInstallmentRecord[]) => LocalInstallmentRecord[]) {
  const previous = parseInstallmentStorage(storage.getItem(key));
  const next = decodePurchaseInstallments(change(previous));
  storage.setItem(key, JSON.stringify(next));
}
