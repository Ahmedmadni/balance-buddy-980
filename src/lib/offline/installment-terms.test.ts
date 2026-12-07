import { expect, test } from "bun:test";
import { buildInstallmentSchedule } from "./installment-terms";

test("600 installments conserve the maximum ledger principal exactly", () => {
  const principal = 100_000_000_000_00;
  const schedule = buildInstallmentSchedule(principal, 600, "2026-01-31");
  expect(schedule).toHaveLength(600);
  expect(schedule[1].dueDate).toBe("2026-02-28");
  expect(schedule[2].dueDate).toBe("2026-03-31");
  expect(schedule[599].dueDate).toBe("2075-12-31");
  expect(schedule.reduce((sum, item) => sum + BigInt(item.amountMinor), 0n)).toBe(BigInt(principal));
  const amounts = schedule.map(item => item.amountMinor);
  expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
  expect(amounts.every(amount => amount > 0 && Number.isSafeInteger(amount))).toBe(true);
});

test("one halala, year boundary and invalid terms", () => {
  expect(buildInstallmentSchedule(1, 1, "9999-12-31")).toEqual([
    { number: 1, dueDate: "9999-12-31", amountMinor: 1 },
  ]);
  for (const amount of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    expect(() => buildInstallmentSchedule(amount, 1, "2026-01-01")).toThrow();
  for (const count of [0, -1, 1.5, 2, 601, NaN])
    expect(() => buildInstallmentSchedule(1, count, "2026-01-01")).toThrow();
  for (const date of ["2026-02-29", "0999-12-31", "2026-01-1", "2026-13-01"])
    expect(() => buildInstallmentSchedule(10, 1, date)).toThrow();
  expect(() => buildInstallmentSchedule(10, 2, "9999-12-31")).toThrow();
});
