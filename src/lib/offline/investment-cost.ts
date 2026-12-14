/** Pure weighted-average cost projection. Quantities are integer units at
 * a caller-defined fixed scale; amounts are total SAR halalas, including
 * fees on buys and net of fees on sales. No wallet writes or market feeds. */
export type InvestmentMovement =
  | { kind: "buy" | "sell"; units: number; amountMinor: number }
  | { kind: "distribution"; amountMinor: number };

function integer(value: number, positive = false): bigint {
  if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0))
    throw new Error("قيمة الاستثمار غير سليمة.");
  return BigInt(value);
}
function safe(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER))
    throw new Error("قيمة الاستثمار تتجاوز حدود الدقة.");
  return Number(value);
}

/** Movements must be supplied in posting order for one instrument.
 * Allocate cost on partial sales rounded down to a halala; the remaining
 * cost stays with the position and is fully released on the final sale. */
export function projectInvestment(movements: readonly InvestmentMovement[], marketValueMinor?: number) {
  let units = 0n, cost = 0n, realized = 0n, distributions = 0n;
  for (const movement of movements) {
    const amount = integer(movement.amountMinor);
    switch (movement.kind) {
      case "buy":
        units += integer(movement.units, true);
        cost += amount;
        break;
      case "sell": {
        const sold = integer(movement.units, true);
        if (sold > units) throw new Error("الكمية المباعة تتجاوز الرصيد.");
        const allocated = cost * sold / units;
        cost -= allocated;
        units -= sold;
        realized += amount - allocated;
        break;
      }
      case "distribution":
        distributions += amount;
        break;
      default:
        throw new Error("نوع حركة الاستثمار غير معتمد.");
    }
    safe(units); safe(cost); safe(realized); safe(distributions);
  }
  const market = marketValueMinor === undefined ? undefined : integer(marketValueMinor);
  if (units === 0n && market !== undefined && market !== 0n)
    throw new Error("لا توجد وحدات استثمارية للتقييم.");
  return {
    units: safe(units), costMinor: safe(cost), realizedMinor: safe(realized),
    distributionsMinor: safe(distributions),
    unrealizedMinor: market === undefined ? null : safe(market - cost),
  };
}
