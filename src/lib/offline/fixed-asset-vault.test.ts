import {test,expect} from "bun:test";
import {emptyLedger,setInvestmentRegister,setFixedAssetRegister,ledgerBalances,validateLedger} from "./ledger";
import {createVault,sealVault,unlockWithRecoveryCode,parseVaultFile} from "./crypto";
import {previewEncryptedBackup} from "./backup-restore";
import type {FixedAssetRecord} from "./fixed-asset-register";
import type {InvestmentRegister} from "./investment-register";
const source=()=>({...emptyLedger(),wallets:[{id:"w",name:"Cash",openingMinor:10000,createdAt:"2026-12-14T00:00:00Z"}]});
const investments:InvestmentRegister={instruments:[{id:"i",name:"Investment",unitScale:1}],postings:[{id:"p",instrumentId:"i",walletId:"w",date:"2026-12-14",kind:"buy",units:1,amountMinor:1000}]};
const asset:FixedAssetRecord={id:"a",name:"Synthetic equipment",walletId:"w",acquiredOn:"2026-01-01",costMinor:3000,residualMinor:0,usefulMonths:12,method:"straight-line"};
test("v6 to v7 preserves investment history and applies acquisition once",()=>{
 const old=setInvestmentRegister(source(),investments),next=setFixedAssetRegister(old,[asset]);
 expect(next.schema).toBe("rasd-ledger-v7");expect(next.investments).toEqual(investments);
 expect(ledgerBalances(old).totalMinor).toBe(9000);expect(ledgerBalances(next).totalMinor).toBe(6000);
 expect(ledgerBalances(setFixedAssetRegister(next,[asset])).totalMinor).toBe(6000);
 expect(validateLedger(JSON.parse(JSON.stringify(next)))).toEqual(next);
 expect(()=>setFixedAssetRegister(old,[{...asset,id:"w"}])).toThrow();
});
test("disposal and correction affect cash only once",()=>{
 const old=setFixedAssetRegister(source(),[asset]);
 const sold=setFixedAssetRegister(old,[{...asset,disposal:{date:"2026-12-01",walletId:"w",proceedsMinor:2000}}]);
 expect(ledgerBalances(sold).totalMinor).toBe(9000);
 expect(ledgerBalances(setFixedAssetRegister(sold,[asset])).totalMinor).toBe(7000);
 expect(ledgerBalances(setFixedAssetRegister(sold,[])).totalMinor).toBe(10000);
});
test("encrypted v7 recovery and backup preview retain assets and investments",async()=>{
 const password="Synthetic-v7-password-12345!";
 const created=await createVault(password);
 try{
 const ledger=setFixedAssetRegister(setInvestmentRegister(source(),investments),[asset]);
 const sealed=await sealVault(created.file,created.keyBytes,ledger);
 expect(JSON.stringify(sealed)).not.toContain(asset.name);
 const opened=await unlockWithRecoveryCode(parseVaultFile(JSON.stringify(sealed)),created.recoveryCode);
 try{expect(opened.ledger).toEqual(ledger);expect(ledgerBalances(opened.ledger).totalMinor).toBe(6000);}finally{opened.keyBytes.fill(0);}
 const preview=await previewEncryptedBackup(sealed,{kind:"password",secret:password});
 expect(preview.summary.fixedAssets).toBe(1);expect(preview.summary.investmentInstruments).toBe(1);expect(preview.summary.investmentPostings).toBe(1);expect(preview.summary.balanceMinor).toBe(6000);
 }finally{created.keyBytes.fill(0);}
},120000);
