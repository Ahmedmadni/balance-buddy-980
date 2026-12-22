import { installmentCustomerKey, summarizeInstallmentPlan } from "./installment-contracts";
import type { LocalInstallmentRecord } from "./purchase-installment-records";

const amount = new Intl.NumberFormat("ar-SA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = new Intl.NumberFormat("ar-SA", { minimumIntegerDigits: 2, useGrouping: false });

export function formatInstallmentMinor(value: number | bigint) {
  const minor = BigInt(value);
  return amount.formatToParts(minor / 100n)
    .map(part => part.type === "fraction" ? cents.format(minor % 100n) : part.value)
    .join("");
}

/** This projection never writes ledger rows. The plans are already the receivables. */
export function projectInstallmentDebts(records: readonly LocalInstallmentRecord[], today: string) {
  const people = new Map<string, { key: string; customer: string; outstandingMinor: bigint; plans: typeof plans }>();
  const plans = records.flatMap(({ plan }) => {
    if (plan.createdDate > today) return [];
    const summary = summarizeInstallmentPlan(plan, today);
    const registration = summarizeInstallmentPlan({ ...plan, commands: [] }, plan.createdDate);
    return [{
      id: plan.id,
      createdDate: plan.createdDate,
      saleId: summary.terms.saleId,
      customer: summary.terms.customerId,
      customerKey: installmentCustomerKey(summary.terms),
      originalMinor: registration.totalMinor,
      balanceMinor: summary.balanceMinor,
      status: summary.status,
    }];
  }).sort((a,b) => b.createdDate.localeCompare(a.createdDate) || a.id.localeCompare(b.id));
  for (const plan of plans) {
    let person = people.get(plan.customerKey);
    if (!person) {
      person = { key: plan.customerKey, customer: plan.customer, outstandingMinor: 0n, plans: [] };
      people.set(plan.customerKey, person);
    }
    person.plans.push(plan);
    person.outstandingMinor += BigInt(plan.balanceMinor);
  }
  return {
    people: [...people.values()].sort((a,b) => a.customer.localeCompare(b.customer, "ar")),
    totalMinor: plans.reduce((total, plan) => total + BigInt(plan.balanceMinor), 0n),
  };
}
