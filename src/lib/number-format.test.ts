import { expect, test } from "bun:test";
import { formatDate, formatMoney } from "./format";
import {
  formatUiDecimal, formatUiMinor, formatUiNumber, latinDecimalInput, latinDigits,
  RASD_ARABIC_DATE_LOCALE, RASD_SAUDI_DATE_LOCALE,
} from "./number-format";

test("display digits, grouping and minor units agree across web and offline", () => {
  expect(formatUiNumber(123456)).toBe("123,456");
  expect(formatUiDecimal(123456.78)).toBe("123,456.78");
  expect(formatMoney(123456.78)).toBe("123,456.78 ر.س");
  expect(formatUiMinor(12345678)).toBe("123,456.78");
  expect(formatUiMinor(-9n)).toBe("-0.09");
  expect(formatUiMinor(900719925474099301n)).toBe("9,007,199,254,740,993.01");
});

test("dates use Latin digits without translating Arabic months or changing the calendar", () => {
  const date = new Date("2026-12-25T12:00:00Z");
  expect(formatDate(date)).toContain("2026");
  expect(formatDate(date)).toMatch(/[\u0621-\u064a]/);
  for (const [locale, base] of [[RASD_ARABIC_DATE_LOCALE, "ar"], [RASD_SAUDI_DATE_LOCALE, "ar-SA"]]) {
    const fields = { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Riyadh" } as const;
    const actual = new Intl.DateTimeFormat(locale, fields);
    expect(actual.resolvedOptions().calendar).toBe(new Intl.DateTimeFormat(base, fields).resolvedOptions().calendar);
    expect(actual.format(date)).toMatch(/[0-9]/);
    expect(actual.format(date)).not.toMatch(/[٠-٩۰-۹]/);
  }
});

test("money inputs accept Arabic and Persian keyboards and display 0-9", () => {
  expect(latinDigits("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹")).toBe("01234567890123456789");
  expect(latinDecimalInput("١٢٣٫۴۵")).toBe("123.45");
  expect(latinDecimalInput("-12.5")).toBe("-12.5");
});
