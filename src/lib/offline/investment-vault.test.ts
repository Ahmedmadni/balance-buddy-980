import { expect, test } from "bun:test";
import { emptyLedger, setInvestmentRegister, ledgerBalances, validateLedger, appendCategory, appendDebt, setInstallmentPlan } from "./ledger";
import { createVault, sealVault, unlockWithRecoveryCode, parseVaultFile } from "./crypto";
import type { InvestmentRegister } from "./investment-register";

const stamp = "2026-12-14T00:00:00Z";
const source = () => ({...emptyLedger(), wallets:[{id:"w",name:"Cash",openingMinor:10000,createdAt:stamp}]});
const register: InvestmentRegister = {
  instruments:[{id:"asset",name:"Synthetic investment",unitScale:100}],
  postings:[{id:"buy",instrumentId:"asset",walletId:"w",date:"2026-12-14",kind:"buy",units:200,amountMinor:3000}],
};
test("explicit upgrade preserves old snapshot and posts cash once",()=>{
  const old=source();
  const next=setInvestmentRegister(old,register);
  expect(next.schema).toBe("rasd-ledger-v6");
  expect(ledgerBalances(next).totalMinor).toBe(7000);
  expect(ledgerBalances(old).totalMinor).toBe(10000);
  expect(ledgerBalances(setInvestmentRegister(next,register)).totalMinor).toBe(7000);
  expect(validateLedger(JSON.parse(JSON.stringify(next)))).toEqual(next);
  expect(()=>validateLedger({...old,investments:register})).toThrow();
  expect(()=>setInvestmentRegister(old,{...register,instruments:[{...register.instruments[0],id:"w"}]})).toThrow();
});
test("category and installment mutations preserve investments and cash",()=>{
  const initial=setInvestmentRegister(source(),register);
  const categorized=appendCategory(initial,{id:"c",name:"Food",kind:"expense",createdAt:stamp});
  const debt=appendDebt(categorized,{id:"d",person:"Synthetic",direction:"i_owe",amountMinor:1000,note:"",dueDate:null,createdAt:stamp});
  const planned=setInstallmentPlan(debt,{debtId:"d",count:2,firstDue:"2027-01-01"});
  expect(planned.schema).toBe("rasd-ledger-v6");
  expect(planned.investments).toEqual(register);
  expect(ledgerBalances(planned).totalMinor).toBe(7000);
});
test("encrypted v6 vault survives recovery without exposing investment names",async()=>{
  const created=await createVault("Synthetic-investment-password-12345!");
  try {
    const ledger=setInvestmentRegister(source(),register);
    const sealed=await sealVault(created.file,created.keyBytes,ledger);
    expect(JSON.stringify(sealed)).not.toContain("Synthetic investment");
    const opened=await unlockWithRecoveryCode(parseVaultFile(JSON.stringify(sealed)),created.recoveryCode);
    try {
      expect(opened.ledger).toEqual(ledger);
      expect(ledgerBalances(opened.ledger).totalMinor).toBe(7000);
    } finally { opened.keyBytes.fill(0); }
  } finally { created.keyBytes.fill(0); }
},120000);
