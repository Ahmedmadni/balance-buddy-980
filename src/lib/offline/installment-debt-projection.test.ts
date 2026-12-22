import { expect, test } from "bun:test";
import { applyInstallmentCommand, createInstallmentPlan } from "./installment-contracts";
import { formatInstallmentMinor, projectInstallmentDebts } from "./installment-debt-projection";
import { localCivilDate } from "./report-periods";
import { installmentAccountKey, LEGACY_INSTALLMENTS_KEY, parseInstallmentStorage, readInstallmentStorage, writeInstallmentStorage } from "./web-installment-storage";

const today = "2027-01-01";
function record(id: string, customerId = "عميل اختبار", createdDate = today, customerContactId?: string) {
  return { merchant: "تاجر اختبار", plan: createInstallmentPlan({
    id, createdDate, saleId: id, customerId, customerContactId, saleMinor: 1_000_000, downPaymentMinor: 200_000, markupBps: 500,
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

test("legacy browser retains more than 100 plans and shows valid rows without rewriting corrupt records", () => {
  const many = Array.from({ length: 105 }, (_, i) => record("legacy-" + i));
  expect(parseInstallmentStorage(JSON.stringify(many))).toHaveLength(105);
  const corrupt = JSON.stringify([...many, { merchant: null }, many[0]]);
  expect(readInstallmentStorage(corrupt, true)).toMatchObject({ unreadable: 2 });
  expect(readInstallmentStorage(corrupt, true).records).toHaveLength(105);
  let written = false;
  expect(() => writeInstallmentStorage({ getItem: () => corrupt, setItem: () => { written = true; } },
    LEGACY_INSTALLMENTS_KEY, (valid) => [...valid])).toThrow();
  expect(written).toBe(false);
});


test("explicitly selected contact identity survives storage/replay without merging homonyms or old names", () => {
  const first = "00000000-0000-4000-8000-000000000001";
  const second = "00000000-0000-4000-8000-000000000002";
  const a = record("A", "الاسم نفسه", today, first);
  const b = record("B", "الاسم نفسه", today, second);
  const manual = record("C", "الاسم نفسه");
  const linkedAgain = record("D", "اسم بعد تعديل جهة الاتصال", today, first);
  const stored = parseInstallmentStorage(JSON.stringify([a,b,manual,linkedAgain]));
  expect(stored.map(x => x.plan.terms.customerContactId)).toEqual([first,second,undefined,first]);
  const projection = projectInstallmentDebts(stored, today);
  expect(projection.people).toHaveLength(3);
  expect(projection.people.find(x => x.key === "contact:" + first)?.outstandingMinor).toBe(1_700_000n);
  expect(projection.people.find(x => x.key === "contact:" + second)?.outstandingMinor).toBe(850_000n);
  expect(projection.people.find(x => x.key === "manual:الاسم نفسه")?.outstandingMinor).toBe(850_000n);
  expect(projection.totalMinor).toBe(3_400_000n);
  const edited = applyInstallmentCommand(a.plan, { id: "edit", kind: "edit", date: today,
    terms: { ...a.plan.terms, saleMinor: 1_200_000 } });
  expect(edited.commands[0]).toMatchObject({ kind: "edit", terms: { customerContactId: first } });
  expect(() => applyInstallmentCommand(a.plan, { id: "switch", kind: "edit", date: today,
    terms: { ...a.plan.terms, customerContactId: second } })).toThrow();
  expect(() => record("invalid", "عميل", today, "not-an-explicit-contact-id")).toThrow();
});
