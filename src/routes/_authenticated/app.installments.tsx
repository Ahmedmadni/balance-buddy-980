import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { LocalInstallments, type LocalInstallmentRecord } from "../../../native/LocalInstallments";
import { decodeInstallmentPlan } from "@/lib/offline/installment-contracts";

export const Route = createFileRoute("/_authenticated/app/installments")({
  component: InstallmentsPage,
});

const KEY = "rasd-web-sales-installments-v1";

function read(): LocalInstallmentRecord[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item) => {
      if (!item || typeof item.merchant !== "string") return [];
      try {
        return [{ merchant: item.merchant, plan: decodeInstallmentPlan(item.plan) }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function InstallmentsPage() {
  const [records, setRecords] = useState<LocalInstallmentRecord[]>(read);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 [&_input]:rounded-lg [&_input]:border [&_input]:border-border [&_input]:bg-background [&_input]:px-2 [&_input]:py-1.5 [&_select]:rounded-lg [&_select]:border [&_select]:border-border [&_select]:bg-background [&_select]:px-2 [&_select]:py-1.5 [&_button]:rounded-lg [&_button]:bg-primary [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-primary-foreground [&_label]:my-2 [&_label]:flex [&_label]:flex-col [&_label]:gap-1 [&_table]:w-full [&_th]:p-2 [&_td]:p-2 [&_details]:my-3">
      <LocalInstallments
        records={records}
        today={today}
        save={async (change) => {
          const next = change(read());
          localStorage.setItem(KEY, JSON.stringify(next));
          setRecords(next);
        }}
      />
      <p className="mt-4 text-xs text-muted-foreground">
        تُحفظ خطط الأقساط محليًا في هذا المتصفح، ولا تدخل في أرصدة المحافظ.
      </p>
    </div>
  );
}
