import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { LocalInstallments } from "../../../native/LocalInstallments";
import { localCivilDate } from "@/lib/offline/report-periods";
import { installmentAccountKey, LEGACY_INSTALLMENTS_KEY } from "@/lib/offline/web-installment-storage";
import { useWebInstallments } from "@/hooks/use-web-installments";

export const Route = createFileRoute("/_authenticated/app/installments")({
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search.plan === "string" && search.plan.length <= 160 ? { plan: search.plan } : {}),
    ...(search.legacy === true ? { legacy: true } : {}),
  }),
  component: InstallmentsPage,
});

function InstallmentsPage() {
  const { user } = Route.useRouteContext();
  const { plan, legacy } = Route.useSearch();
  const [legacyOwner, setLegacyOwner] = useState<string | null>(null);
  const showLegacy = legacyOwner === user.id;
  const key = showLegacy ? LEGACY_INSTALLMENTS_KEY : installmentAccountKey(user.id);
  const store = useWebInstallments(key);
  const legacyAvailable = typeof window !== "undefined" && (() => {
    try { return localStorage.getItem(LEGACY_INSTALLMENTS_KEY) !== null; }
    catch { return false; }
  })();
  return <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
    {legacyAvailable && <div className="rasd-sales-source">
      <button type="button" className="rasd-sales-control" onClick={() => setLegacyOwner(showLegacy ? null : user.id)}>
        {showLegacy ? "العودة إلى أقساط هذا الحساب" : "عرض أقساط المتصفح القديمة"}
      </button>
      {showLegacy && <p>سجلات هذا المتصفح من الإصدار السابق، بلا حساب مالك. لا تُنسب لهذا الحساب ولا تُزامن. لا تضف هنا خطة جديدة لهذا الحساب.</p>}
    </div>}
    {!!store.unreadable && <p role="alert">يوجد {store.unreadable} سجل قديم تالف أو مكرر. تُعرض الخطط الصالحة للقراءة فقط؛ لم تُحذف أو تُعدّل أي بيانات.</p>}
    {store.error ? <p role="alert">{store.error}</p> : <LocalInstallments key={key}
      records={store.records} today={localCivilDate(new Date())}
      focusPlanId={showLegacy === !!legacy ? plan : undefined}
      allowCreate={!showLegacy} allowMutations={!store.unreadable} save={store.save} />}
    <p className="mt-4 text-xs text-muted-foreground">
      {showLegacy ? "السجلات القديمة تبقى منفصلة." : "تُحفظ الخطط في هذا المتصفح لهذا الحساب فقط."} لا تُرحَّل إلى المحافظ أو دفتر الديون السحابي.
    </p>
  </div>;
}
