import { createFileRoute } from "@tanstack/react-router";
import { LocalInstallments } from "../../../native/LocalInstallments";
import { localCivilDate } from "@/lib/offline/report-periods";
import { useWebInstallments } from "@/hooks/use-web-installments";

export const Route = createFileRoute("/_authenticated/app/installments")({
  validateSearch: (search: Record<string, unknown>) => {
    // Old bookmarks must not open a current plan whose identifier happens to match.
    // TanStack merges validator output with raw search, so overwrite plan explicitly.
    const validPlan = !Object.hasOwn(search, "legacy") && typeof search.plan === "string" && search.plan.length <= 160
      ? search.plan
      : undefined;
    return { plan: validPlan };
  },
  component: InstallmentsPage,
});

function InstallmentsPage() {
  const { user } = Route.useRouteContext();
  const { plan } = Route.useSearch();
  const store = useWebInstallments(user.id);
  return <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
    {store.error ? <p role="alert">{store.error}</p> : <LocalInstallments key={JSON.stringify([user.id, plan])}
      records={store.records} today={localCivilDate(new Date())}
      focusPlanId={plan} save={store.save} />}
    <p className="mt-4 text-xs text-muted-foreground">
      تُحفظ الخطط في هذا المتصفح لهذا الحساب فقط. لا تُرحَّل إلى المحافظ أو دفتر الديون السحابي.
    </p>
  </div>;
}
