import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { LocalInstallments, type LocalInstallmentRecord } from "../../native/LocalInstallments";
import { decodeInstallmentPlan } from "../../src/lib/offline/installment-contracts";

const key = "rasd-synthetic-purchase-installments-v1";
const today = "2027-01-01";

function read(): LocalInstallmentRecord[] {
  const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(raw) || raw.length > 100) throw new Error("ملف التجربة غير صالح.");
  return raw.map(item => {
    if (!item || typeof item.merchant !== "string" || item.merchant.length > 80 || !item.merchant.trim())
      throw new Error("ملف التجربة غير صالح.");
    return { merchant: item.merchant, plan: decodeInstallmentPlan(item.plan) };
  });
}

function Demo() {
  const [[records, failure], setState] = useState<[LocalInstallmentRecord[], string]>(() => {
    try { return [read(), ""]; } catch { return [[], "تعذر فتح بيانات التجربة. لم تُستبدل أو تُحذف."]; }
  });
  if (failure) return <p role="alert">{failure}</p>;
  return <LocalInstallments today={today} records={records} save={async change => {
    const next = change(read());
    if (next.length > 100) throw new Error("بلغت الحد الأقصى للتجربة.");
    localStorage.setItem(key, JSON.stringify(next)); setState([next, ""]);
  }} />;
}
createRoot(document.getElementById("app")!).render(<Demo />);
