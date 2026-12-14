import { expect, test } from "bun:test";
import { correctInvestmentPosting, projectInvestmentRegister, type InvestmentRegister } from "./investment-register";

const register: InvestmentRegister = {
  instruments:[{id:"a",name:"Asset A",unitScale:1000},{id:"b",name:"Asset B",unitScale:1}],
  postings:[
    {id:"p1",instrumentId:"a",walletId:"w1",date:"2026-12-01",kind:"buy",units:1500,amountMinor:1000},
    {id:"p2",instrumentId:"a",walletId:"w2",date:"2026-12-02",kind:"sell",units:500,amountMinor:400},
    {id:"p3",instrumentId:"a",walletId:"w2",date:"2026-12-03",kind:"distribution",amountMinor:20},
  ],
};
test("register isolates instruments and projects cash without mutation",()=>{
  const before=JSON.stringify(register);
  const result=projectInvestmentRegister(register,["w1","w2"]);
  expect(result.positions.get("a")?.costMinor).toBe(667);
  expect(result.positions.get("a")?.realizedMinor).toBe(67);
  expect(result.positions.get("b")?.units).toBe(0);
  expect(result.walletDeltaMinor.get("w1")).toBe(-1000);
  expect(result.walletDeltaMinor.get("w2")).toBe(420);
  expect(JSON.stringify(register)).toBe(before);
});
test("reject missing wallet, instrument, duplicate id and impossible date",()=>{
  expect(()=>projectInvestmentRegister(register,["w1"])).toThrow();
  for(const change of [{instrumentId:"missing"},{id:"a"},{date:"2026-02-30"}]){
    expect(()=>projectInvestmentRegister({...register,postings:[{...register.postings[0],...change}]},["w1","w2"])).toThrow();
  }
  expect(()=>projectInvestmentRegister({...register,postings:[...register.postings,register.postings[0]]},["w1","w2"])).toThrow();
});
test("reject invalid scale and sale without holdings",()=>{
  expect(()=>projectInvestmentRegister({...register,instruments:[{...register.instruments[0],unitScale:3}]},["w1","w2"])).toThrow();
  expect(()=>projectInvestmentRegister({...register,postings:[register.postings[1]]},["w1","w2"])).toThrow();
});

test("manual valuation changes unrealized result but never wallet cash",()=>{
  const valued={...register,instruments:[{...register.instruments[0],marketValueMinor:800,valuationDate:"2026-12-14"},register.instruments[1]]};
  const result=projectInvestmentRegister(valued,["w1","w2"]);
  expect(result.positions.get("a")?.unrealizedMinor).toBe(133);
  expect(result.walletDeltaMinor).toEqual(projectInvestmentRegister(register,["w1","w2"]).walletDeltaMinor);
  expect(()=>projectInvestmentRegister({...valued,instruments:[{...valued.instruments[0],valuationDate:"2026-02-30"}]},["w1","w2"])).toThrow();
});

test("correction preserves identity and rejects deletion that leaves oversold history",()=>{
  const before=JSON.stringify(register);
  expect(()=>correctInvestmentPosting(register,"p1",null,["w1","w2"])).toThrow();
  const revised=correctInvestmentPosting(register,"p2",{...register.postings[1],amountMinor:500},["w1","w2"]);
  expect(projectInvestmentRegister(revised,["w1","w2"]).walletDeltaMinor.get("w2")).toBe(520);
  expect(revised.postings.map(p=>p.id)).toEqual(["p1","p2","p3"]);
  const removed=correctInvestmentPosting(revised,"p2",null,["w1","w2"]);
  expect(projectInvestmentRegister(removed,["w1","w2"]).walletDeltaMinor.get("w2")).toBe(20);
  expect(JSON.stringify(register)).toBe(before);
});
