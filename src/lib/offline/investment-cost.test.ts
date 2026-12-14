import { expect, test } from "bun:test";
import { projectInvestment } from "./investment-cost";

test("weighted cost and partial sale conserve halalas", () => {
  const result = projectInvestment([
    {kind:"buy", units:2, amountMinor:101},
    {kind:"buy", units:1, amountMinor:100},
    {kind:"sell", units:1, amountMinor:80},
    {kind:"distribution", amountMinor:5},
  ], 160);
  expect(result).toEqual({units:2,costMinor:134,realizedMinor:13,distributionsMinor:5,unrealizedMinor:26});
});
test("final sale releases all rounding residue", () => {
  expect(projectInvestment([
    {kind:"buy",units:3,amountMinor:100},
    {kind:"sell",units:1,amountMinor:40},
    {kind:"sell",units:2,amountMinor:70},
  ],0)).toEqual({units:0,costMinor:0,realizedMinor:10,distributionsMinor:0,unrealizedMinor:0});
});
test("missing valuation is not zero; losses remain signed", () => {
  const result = projectInvestment([{kind:"buy",units:2,amountMinor:100},{kind:"sell",units:1,amountMinor:20}]);
  expect(result.realizedMinor).toBe(-30);
  expect(result.unrealizedMinor).toBeNull();
});
test("reject overselling, fractional units, invalid amounts and overflow", () => {
  expect(()=>projectInvestment([{kind:"sell",units:1,amountMinor:1}])).toThrow();
  for(const amountMinor of [-1,NaN,Infinity,1.5,Number.MAX_SAFE_INTEGER+1])
    expect(()=>projectInvestment([{kind:"buy",units:1,amountMinor}])).toThrow();
  expect(()=>projectInvestment([{kind:"buy",units:0.5,amountMinor:1}])).toThrow();
  expect(()=>projectInvestment([{kind:"buy",units:1,amountMinor:Number.MAX_SAFE_INTEGER},{kind:"buy",units:1,amountMinor:1}])).toThrow();
  expect(()=>projectInvestment([],1)).toThrow();
});
