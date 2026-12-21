import type { ReactNode } from "react";
import { formatInstallmentMinor, projectInstallmentDebts } from "../src/lib/offline/installment-debt-projection";
import type { LocalInstallmentRecord } from "../src/lib/offline/purchase-installment-records";

const status = { active: "نشطة", paid: "مسددة", cancelled: "ملغاة" };

export function InstallmentDebtSummary({ records, today, title = "ذمم أقساط المبيعات", followPlan }: {
  records: readonly LocalInstallmentRecord[];
  today: string;
  title?: string;
  followPlan: (planId: string) => ReactNode;
}) {
  const { people, totalMinor } = projectInstallmentDebts(records, today);
  if (!people.length) return null;
  return <section className="rasd-sales-debts">
    <header>
      <div><h2>{title}</h2><p>أرصدة العملاء المتبقية من خطط المبيعات. تُعرض هنا دون إنشاء دين أو حركة محفظة مكررة.</p></div>
      <div className="rasd-sales-total"><small>إجمالي الذمم من الخطط</small><strong><bdi>{formatInstallmentMinor(totalMinor)}</bdi> ر.س</strong></div>
    </header>
    {people.map(person => <article className="rasd-sales-person" key={person.customer}>
      <h3><bdi>{person.customer}</bdi><span><bdi>{formatInstallmentMinor(person.outstandingMinor)}</bdi> ر.س</span></h3>
      <ul>{person.plans.map(plan => <li key={plan.id}>
        <div><strong>تسجيل خطة · <bdi>{plan.saleId}</bdi></strong><small><time dateTime={plan.createdDate}>{plan.createdDate}</time> · {status[plan.status]}</small></div>
        <div><small>عند التسجيل: <bdi>{formatInstallmentMinor(plan.originalMinor)}</bdi> ر.س</small><small>المتبقي: <bdi>{formatInstallmentMinor(plan.balanceMinor)}</bdi> ر.س</small></div>
        {followPlan(plan.id)}
      </li>)}</ul>
    </article>)}
  </section>;
}
