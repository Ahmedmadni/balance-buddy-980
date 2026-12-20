import { describe, expect, test } from "bun:test";
import {
  applyInstallmentCommand as apply, createInstallmentPlan as create,
  decodeInstallmentPlan as decode, summarizeInstallmentPlan as sum,
  type InstallmentTerms,
} from "./installment-contracts";

const terms: InstallmentTerms = {
  customerId: "customer-1", saleId: "sale-1", saleMinor: 1100, downPaymentMinor: 100,
  markupBps: 500, installmentCount: 4, cadence: "monthly", firstDueDate: "2024-01-31",
};
const make = (changes: Partial<InstallmentTerms> = {}) =>
  create({ ...terms, ...changes, id: "plan-1", createdDate: "2024-01-01" }, "create-1");

describe("local installment contracts", () => {
  test("markup uses the full cash-sale price; assigns remainder to the final installment and keeps month anchor", () => {
    const s = sum(make(), "2024-02-29");
    expect([s.principalMinor, s.markupMinor, s.totalMinor]).toEqual([1000, 55, 1055]);
    expect(s.schedule.map(r => r.amountMinor)).toEqual([263, 263, 263, 266]);
    expect(s.schedule.map(r => r.dueDate)).toEqual(["2024-01-31", "2024-02-29", "2024-03-31", "2024-04-30"]);
    expect([s.overdueMinor, s.currentMinor, s.dueMinor, s.balanceMinor]).toEqual([263, 263, 526, 1055]);
    const regular = sum(make({ firstDueDate: "2025-01-31" }), "2025-02-01");
    expect(regular.schedule.map(r => r.dueDate)).toEqual(["2025-01-31", "2025-02-28", "2025-03-31", "2025-04-30"]);
  });

  test("agreement includes full-price markup and excludes the deposit from scheduled installments", () => {
    const s = sum(make({ saleMinor: 1000000, downPaymentMinor: 200000, markupBps: 500 }), "2024-01-01");
    expect([s.principalMinor, s.markupMinor, s.grossAgreementMinor, s.totalMinor]).toEqual([800000, 50000, 1050000, 850000]);
    expect(s.schedule.reduce((total, row) => total + row.amountMinor, 0)).toBe(850000);
    expect(() => make({ saleMinor: 1000000, downPaymentMinor: 1000000, markupBps: 500 })).toThrow();
    expect(() => make({ saleMinor: Number.MAX_SAFE_INTEGER, downPaymentMinor: 80000000, markupBps: 1 })).toThrow(/agreement/);
  });

  test("zero markup, weekly cadence, and half-up single-minor rounding", () => {
    const s = sum(make({ markupBps: 0, cadence: "weekly" }), "2024-03-01");
    expect(s.totalMinor).toBe(1000);
    expect(s.schedule.map(r => r.dueDate)).toEqual(["2024-01-31", "2024-02-07", "2024-02-14", "2024-02-21"]);
    expect(sum(make({ saleMinor: 1, downPaymentMinor: 0, markupBps: 5000, installmentCount: 1 }), "2024-01-01").totalMinor).toBe(2);
  });

  test("safe maximum reconciles; rejects invalid amounts, markup, calendar, and empty rows", () => {
    const max = Number.MAX_SAFE_INTEGER;
    const s = sum(make({ saleMinor: max, downPaymentMinor: 0, markupBps: 0 }), "2024-01-01");
    expect(s.schedule.reduce((sum, r) => sum + r.amountMinor, 0)).toBe(max);
    expect(() => make({ saleMinor: max, downPaymentMinor: 0, markupBps: 1 })).toThrow();
    for (const invalid of [
      { saleMinor: 2.5 }, { saleMinor: max + 1 }, { saleMinor: Infinity },
      { downPaymentMinor: -1 }, { downPaymentMinor: 1100 }, { markupBps: -1 },
      { markupBps: 1.1 }, { installmentCount: 0 }, { installmentCount: 601 },
      { saleMinor: 1, downPaymentMinor: 0 }, { firstDueDate: "2024-02-30" },
      { firstDueDate: "2023-12-31" }, { firstDueDate: "9999-12-01" },
    ]) expect(() => make(invalid)).toThrow();
  });

  test("oldest-first partial/full allocation; duplicate retry and conflicting command", () => {
    const cmd = { id: "a", date: "2024-02-03", kind: "payment", amountMinor: 300 } as const;
    const p = apply(make(), cmd);
    expect(sum(p, "2024-02-02").paidMinor).toBe(0);
    expect(sum(p, "2024-02-29").schedule.map(r => r.paidMinor)).toEqual([263, 37, 0, 0]);
    expect(apply(p, cmd).commands).toHaveLength(1);
    expect(() => apply(p, { ...cmd, amountMinor: 301 })).toThrow(/conflict/);
    expect(() => apply(p, { ...cmd, id: "b", amountMinor: 756 })).toThrow(/exceeds/);
    expect(() => apply(p, { ...cmd, id: "create-1" })).toThrow();
    const paid = apply(p, { ...cmd, id: "b", amountMinor: 755 });
    expect(sum(paid, "2024-02-03").status).toBe("paid");
  });

  test("reversal is append-only, changes balance only from its date and cannot repeat", () => {
    const p = apply(make(), { id: "a", kind: "payment", date: "2024-02-01", amountMinor: 300 });
    const q = apply(p, { id: "b", kind: "payment", date: "2024-02-02", amountMinor: 400 });
    const undo = { id: "undo", kind: "reversal", date: "2024-02-04", paymentId: "a" } as const;
    const r = apply(q, undo);
    expect(r.commands.slice(0, 2)).toEqual(q.commands);
    expect(sum(r, "2024-02-03").paidMinor).toBe(700);
    expect(sum(r, "2024-02-04").schedule.map(row => row.paidMinor)).toEqual([263, 137, 0, 0]);
    expect(sum(r, "2024-02-04").balanceMinor).toBe(655);
    expect(apply(r, undo)).toEqual(r);
    expect(() => apply(r, { ...undo, id: "undo-again" })).toThrow(/already reversed/);
    expect(() => apply(r, { ...undo, id: "past", date: "2024-02-01" })).toThrow(/backwards/);
  });

  test("validates stored events, and keeps edit/cancel history safe", () => {
    const base = make();
    const edited = apply(base, {
      id: "edit", kind: "edit", date: "2024-01-02", terms: { ...terms, markupBps: 0 },
    });
    expect(decode(JSON.parse(JSON.stringify(edited)))).toEqual(edited);
    expect(sum(edited, "2024-01-01").totalMinor).toBe(1055);
    expect(sum(edited, "2024-01-02").totalMinor).toBe(1000);
    expect(() => apply(edited, {
      id: "edit2", kind: "edit", date: "2024-01-02", terms: { ...terms, customerId: "other" },
    })).toThrow();
    const payment = { id: "pay", date: "2024-01-02", kind: "payment", amountMinor: 100 } as const;
    const paid = apply(edited, payment);
    expect(() => apply(paid, { id: "edit2", kind: "edit", date: "2024-01-02", terms })).toThrow();
    const cancel = { id: "cancel", kind: "cancel", date: "2024-01-03" } as const;
    expect(() => apply(paid, cancel)).toThrow(/Reverse/);
    expect(() => decode({ ...paid, commands: [payment, payment] })).toThrow(/Duplicate/);
    expect(() => decode({ ...paid, commands: [{ ...payment, amountMinor: "100" }] })).toThrow();
    const reversed = apply(paid, { id: "undo", kind: "reversal", date: "2024-01-03", paymentId: "pay" });
    const closed = apply(reversed, cancel);
    expect(sum(closed, "2024-01-03").status).toBe("cancelled");
    expect(sum(closed, "2024-01-03").balanceMinor).toBe(0);
    expect(closed.commands).toHaveLength(4);
    expect(() => apply(closed, { ...payment, id: "another", date: "2024-01-03" })).toThrow();
  });
});
