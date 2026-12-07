import { describe, expect, test } from "bun:test";
import { createVault, sealVault, unlockWithPassword } from "./crypto";
import { appendCategory, appendDebt, appendDebtSettlement, appendEntry, appendTransfer, assignEntryCategory, setInstallmentPlan } from "./ledger";
import { previewEncryptedBackup, restoreVerifiedBackup, type RestoreRequest } from "./backup-restore";
import { commitVaultFiles, type VaultFiles, type VaultFileName } from "./vault-transaction";

const master = "Original-master-CI-2026!";
const backupPassword = "Backup-master-CI-2026!";
async function fixture() {
  const current = await createVault(master);
  const backup = await createVault(backupPassword);
  const target = await sealVault(backup.file, backup.keyBytes, {
    ...backup.ledger, wallets:[{id:"test",name:"Synthetic wallet",openingMinor:123456,createdAt:"2026-11-26T00:00:00Z"}],
  });
  const files = new Map<VaultFileName,string>([["primary",JSON.stringify(current.file)]]);
  let safe: string | null = null;
  let writes = 0, revoked = 0;
  const io: VaultFiles = {
    read: async name => files.get(name) ?? null,
    write: async (name,value) => {writes++;files.set(name,value);},
    remove: async name => {files.delete(name);},
  };
  const safety = {read:async()=>safe,write:async(value:string)=>{safe=value;}};
  const credential = {kind:"password" as const,secret:backupPassword};
  const request: RestoreRequest = {
    backup:target,preview:await previewEncryptedBackup(target,credential),credential,
    expectedCurrent:current.file,currentMaster:master,confirmation:"استبدال",
    stillAuthorized:()=>true,revokeShortcuts:async()=>{revoked++;},
  };
  current.keyBytes.fill(0);backup.keyBytes.fill(0);
  return { current, target, files, io, safety, request, backupRecovery:backup.recoveryCode,
    writes:()=>writes,revoked:()=>revoked };
}

describe("Authenticated backup restore",()=>{
  test("preview decrypts with recovery code and shows balance without returning key",async()=>{
    const f=await fixture();
    const preview=await previewEncryptedBackup(f.target,{kind:"recovery",secret:f.backupRecovery});
    expect(preview.summary).toEqual({wallets:1,entries:0,debts:0,balanceMinor:123456,currency:"SAR"});
    expect(preview).toEqual(f.request.preview);
    expect(Object.keys(preview).sort()).toEqual(["fingerprint","summary"]);
    await expect(previewEncryptedBackup(f.target,{kind:"password",secret:"wrong"})).rejects.toThrow();
  },120000);
  test("wrong current password cannot replace an existing vault",async()=>{
    const f=await fixture();
    await expect(restoreVerifiedBackup(f.io,f.safety,{...f.request,currentMaster:"wrong"})).rejects.toThrow();
    expect(f.writes()).toBe(0);expect(f.revoked()).toBe(0);expect(await f.safety.read()).toBeNull();
  },120000);
  test("changed preview, missing confirmation and stale session never write",async()=>{
    const f=await fixture();
    for(const request of [
      {...f.request,preview:{...f.request.preview,fingerprint:"wrong"}},
      {...f.request,confirmation:""},
      {...f.request,stillAuthorized:()=>false},
      {...f.request,expectedCurrent:null},
    ]) await expect(restoreVerifiedBackup(f.io,f.safety,request)).rejects.toThrow();
    expect(f.writes()).toBe(0);expect(f.revoked()).toBe(0);
  },120000);
  test("restore keeps an independent encrypted safety copy through later commits",async()=>{
    const f=await fixture();
    const opened=await restoreVerifiedBackup(f.io,f.safety,f.request);
    expect(opened.ledger.wallets[0].openingMinor).toBe(123456);
    expect(f.files.get("primary")).toBe(JSON.stringify(f.target));
    expect(await f.safety.read()).toBe(JSON.stringify(f.current.file));
    expect(f.revoked()).toBe(1);
    const later = await sealVault(f.target,opened.keyBytes,{...opened.ledger,wallets:[]});
    await commitVaultFiles(f.io,later);
    expect(f.files.get("previous")).toBe(JSON.stringify(f.target));
    expect(await f.safety.read()).toBe(JSON.stringify(f.current.file));
    const safety=await unlockWithPassword(JSON.parse((await f.safety.read())!),master);
    expect(safety.ledger.wallets.length).toBe(0);
    opened.keyBytes.fill(0);safety.keyBytes.fill(0);
  },120000);
  test("failed safety readback or existing different safety copy blocks replacement",async()=>{
    const f=await fixture();
    await expect(restoreVerifiedBackup(f.io,{read:async()=>null,write:async()=>{}},f.request)).rejects.toThrow();
    await f.safety.write(JSON.stringify(f.target));
    await expect(restoreVerifiedBackup(f.io,f.safety,f.request)).rejects.toThrow();
    expect(f.writes()).toBe(0);expect(f.revoked()).toBe(0);
  },120000);
  test("first install restores an authenticated backup without existing master or safety copy",async()=>{
    const f=await fixture();
    f.files.clear();
    const opened=await restoreVerifiedBackup(f.io,f.safety,{...f.request,expectedCurrent:null,currentMaster:""});
    expect(opened.ledger.wallets.length).toBe(1);expect(await f.safety.read()).toBeNull();
    opened.keyBytes.fill(0);
  },120000);
});

test("v3 encrypted preview and restore retain category references and transfer counts",async()=>{
  const f=await fixture();
  const backup=await unlockWithPassword(f.target,backupPassword);
  const stamp="2026-12-02T00:00:00Z";
  const ledger=assignEntryCategory(appendCategory(appendEntry(appendTransfer({...backup.ledger,wallets:[...backup.ledger.wallets,{id:"b",name:"B",openingMinor:100,createdAt:stamp}]},{id:"t",fromWalletId:"test",toWalletId:"b",amountMinor:50,note:"",date:"2026-12-02",createdAt:stamp}),{id:"e",walletId:"test",kind:"expense",amountMinor:25,note:"",date:"2026-12-02",createdAt:stamp}),{id:"c",name:"Food",kind:"expense",createdAt:stamp}),"e","c");
  const target=await sealVault(f.target,backup.keyBytes,ledger);
  backup.keyBytes.fill(0);
  const preview=await previewEncryptedBackup(target,f.request.credential);
  expect(preview.summary).toEqual({wallets:2,entries:1,debts:0,balanceMinor:123531,currency:"SAR",transfers:1,categories:1});
  const restored=await restoreVerifiedBackup(f.io,f.safety,{...f.request,backup:target,preview});
  try {expect(restored.ledger).toEqual(ledger);} finally {restored.keyBytes.fill(0);}
},120000);

test("v4 encrypted preview and restore preserve settlement history and report it",async()=>{
  const f=await fixture();
  const backup=await unlockWithPassword(f.target,backupPassword);
  const stamp="2026-12-03T05:00:00Z";
  const debt=appendDebt(backup.ledger,{id:"d",person:"Synthetic",direction:"owed_to_me",amountMinor:10000,note:"",dueDate:null,createdAt:stamp});
  const ledger=appendDebtSettlement(debt,{id:"s",debtId:"d",walletId:"test",amountMinor:2500,date:"2026-12-03",note:"Synthetic payment",createdAt:stamp});
  const target=await sealVault(f.target,backup.keyBytes,ledger);
  backup.keyBytes.fill(0);
  const preview=await previewEncryptedBackup(target,f.request.credential);
  expect(preview.summary).toEqual({wallets:1,entries:0,debts:1,balanceMinor:125956,currency:"SAR",transfers:0,categories:0,settlements:1});
  const restored=await restoreVerifiedBackup(f.io,f.safety,{...f.request,backup:target,preview});
  try {expect(restored.ledger).toEqual(ledger);} finally {restored.keyBytes.fill(0);}
},120000);

test("v5 encrypted backup preview and restore preserve plan terms and settlements",async()=>{
  const f=await fixture();
  const backup=await unlockWithPassword(f.target,backupPassword);
  const stamp="2026-12-07T00:00:00Z";
  const debt=appendDebt(backup.ledger,{id:"d",person:"Synthetic",direction:"owed_to_me",amountMinor:10001,note:"",dueDate:null,createdAt:stamp});
  const paid=appendDebtSettlement(debt,{id:"s",debtId:"d",walletId:"test",amountMinor:2500,date:"2026-12-07",note:"Synthetic payment",createdAt:stamp});
  const ledger=setInstallmentPlan(paid,{debtId:"d",count:3,firstDue:"2027-01-31"});
  let target;
  try {target=await sealVault(f.target,backup.keyBytes,ledger);} finally {backup.keyBytes.fill(0);}
  expect(JSON.stringify(target)).not.toContain("2027-01-31");
  const preview=await previewEncryptedBackup(target,f.request.credential);
  expect(preview.summary).toEqual({wallets:1,entries:0,debts:1,balanceMinor:125956,currency:"SAR",transfers:0,categories:0,settlements:1,installmentPlans:1});
  const restored=await restoreVerifiedBackup(f.io,f.safety,{...f.request,backup:target,preview});
  try {expect(restored.ledger).toEqual(ledger);} finally {restored.keyBytes.fill(0);}
},120000);
