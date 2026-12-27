/** UI digits are Latin everywhere; Arabic words and the selected calendar stay unchanged. */
export const RASD_NUMBER_LOCALE = "en-US";
export const RASD_ARABIC_DATE_LOCALE = "ar-u-nu-latn";
export const RASD_SAUDI_DATE_LOCALE = "ar-SA-u-nu-latn";
const whole = new Intl.NumberFormat(RASD_NUMBER_LOCALE);
const money = new Intl.NumberFormat(RASD_NUMBER_LOCALE, {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

export const formatUiNumber = (value: number | bigint) => whole.format(value);
export const formatUiDecimal = (value: number) => money.format(value);

/** Integer minor units stay exact, including negative values below one rial. */
export function formatUiMinor(value: number | bigint): string {
  const n = BigInt(value), absolute = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}${formatUiNumber(absolute / 100n)}.${String(absolute % 100n).padStart(2, "0")}`;
}

/** Normalize numeric input only, never names, references, passwords or saved text. */
export function latinDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
}

export const latinDecimalInput = (value: string): string => latinDigits(value).replace(/٫/g, ".");
