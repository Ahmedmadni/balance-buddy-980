import { expect, test } from "bun:test";
import { applyInstallmentCommand, createInstallmentPlan } from "./installment-contracts";
import { formatInstallmentMinor, projectInstallmentDebts } from "./installment-debt-projection";
import { localCivilDate } from "./report-periods";
import { installmentAccountKey, LEGACY_INSTALLMENTS_KEY, parseInstallmentStorage, writeInstallmentStorage } from "./web-installment-storage";

const today = "2027-01-01";
function record(id: string, customerId = "عميل اختبار", createdDate = today) {
  return { merchant: "تاجر اختبار", plan: createInstallmentPlan({
    id, createdDate, saleId: id, customerId, saleMinor: 1_000_000, downPaymentMinor: 200_000, markupBps: 500,
    installmentCount: 6, firstDueDate: createdDate, cadence: "monthly",
  }, "create-" + id) };
}
test("one registration is derived with paid, reversed and cancelled balances; no extra plan or mutation", () => {
  const a = record("A"), b = record("B");
  const paid = applyInstallmentCommand(a.plan, { id: "paid", kind: "payment", date: today, amountMinor: 50_000 });
  const original = JSON.stringify(a);
  expect(projectInstallmentDebts([a], today)).toMatchObject({ totalMinor: 850_000n,
    people: [{ outstandingMinor: 850_000n, plans: [{ id: "A", originalMinor: 850_000, balanceMinor: 850_000 }] }] });
  expect(projectInstallmentDebts([{ ...a, plan: paid }, b], today)).toMatchObject({ totalMinor: 1_650_000n,
    people: [{ plans: [{ balanceMinor: 800_000 }, { balanceMinor: 850_000 }] }] });
  const reversed = applyInstallmentCommand(paid, { id: "reversed", kind: "reversal", date: today, paymentId: "paid" });
  expect(projectInstallmentDebts([{ ...a, plan: reversed }], today).totalMinor).toBe(850_000n);
  const cancelled = applyInstallmentCommand(reversed, { id: "cancel", kind: "cancel", date: today });
  expect(projectInstallmentDebts([{ ...a, plan: cancelled }], today)).toMatchObject({ totalMinor: 0n,
    people: [{ plans: [{ originalMinor: 850_000, balanceMinor: 0, status: "cancelled" }] }] });
  expect(JSON.stringify(a)).toBe(original);
});
test("fully settled and cancelled remain registration history; original terms survive editing", () => {
  const a = record("A");
  const edited = applyInstallmentCommand(a.plan, { id: "edit", kind: "edit", date: today,
    terms: { ...a.plan.terms, saleMinor: 1_200_000 } });
  const settled = applyInstallmentCommand(edited, { id: "all", kind: "payment", date: today, amountMinor: 1_060_000 });
  expect(projectInstallmentDebts([{ ...a, plan: settled }], today)).toMatchObject({ totalMinor: 0n,
    people: [{ plans: [{ originalMinor: 850_000, balanceMinor: 0, status: "paid" }] }] });
});
test("ignore future registrations until their local civil date; exact bigint and names are not fuzzy-joined", () => {
  expect(projectInstallmentDebts([record("A", "أحمد"), record("B", "احمد"), record("C", "احمد", "2027-01-02")], today).people).toHaveLength(2);
  expect(localCivilDate(new Date(2027, 0, 1, 23, 55))).toBe(today);
  expect(formatInstallmentMinor(900719925474099301n)).toBe("٩٬٠٠٧٬١٩٩٬٢٥٤٬٧٤٠٬٩٩٣٫٠١");
});
test("web writes never read or copy pre-account legacy records or another account; malformed storage fails closed", () => {
  const store = new Map([[LEGACY_INSTALLMENTS_KEY,JSON.stringify([record("legacy")])]]);
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
  const a = installmentAccountKey("account-A"), b = installmentAccountKey("account-B");
  writeInstallmentStorage(storage,a,current => { expect(current).toHaveLength(0); return [record("A")]; });
  expect(parseInstallmentStorage(storage.getItem(b))).toHaveLength(0);
  expect(parseInstallmentStorage(storage.getItem(LEGACY_INSTALLMENTS_KEY))[0]?.plan.id).toBe("legacy");
  store.set(b,JSON.stringify({ unexpected: true }));
  expect(() => writeInstallmentStorage(storage,b,() => [record("B")])).toThrow();
  expect(storage.getItem(b)).toBe(JSON.stringify({ unexpected: true }));
  expect(() => writeInstallmentStorage(storage,a,current => [...current, record("A")])).toThrow();
  expect(parseInstallmentStorage(storage.getItem(a))).toHaveLength(1);
});
