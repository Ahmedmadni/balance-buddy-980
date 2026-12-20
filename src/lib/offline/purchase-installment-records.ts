import { decodeInstallmentPlan, summarizeInstallmentPlan, type InstallmentPlan } from "./installment-contracts";

export type LocalInstallmentRecord = { merchant: string; plan: InstallmentPlan };
export function decodePurchaseInstallments(value: unknown): LocalInstallmentRecord[] {
  if (!Array.isArray(value) || value.length > 100)
    throw new Error("صيغة سجل أقساط المبيعات غير صالحة.");
  const ids = new Set<string>(), references = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item) || !("merchant" in item) ||
        !("plan" in item) || Object.keys(item).length !== 2 ||
        typeof item.merchant !== "string" || !item.merchant.trim() || item.merchant.length > 80)
      throw new Error("بيانات تاجر خطة الأقساط غير صالحة.");
    const plan = decodeInstallmentPlan(item.plan);
    const latestDate = plan.commands.at(-1)?.date ?? plan.createdDate;
    const reference = summarizeInstallmentPlan(plan, latestDate).terms.saleId.normalize("NFKC").trim().toLowerCase();
    if (ids.has(plan.id) || references.has(reference)) throw new Error("مرجع البيع مسجل بالفعل.");
    ids.add(plan.id); references.add(reference);
    return { merchant:item.merchant, plan };
  });
}
