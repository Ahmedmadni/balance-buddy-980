import { expect, test } from "bun:test";
import { createVault, sealVault, setNewPassword, unlockWithPassword } from "./crypto";
import { appendEntry, ledgerBalances } from "./ledger";
import { applyInstallmentCommand, createInstallmentPlan, summarizeInstallmentPlan } from "./installment-contracts";
import { previewEncryptedBackup, restoreVerifiedBackup } from "./backup-restore";

test("native vault purchase plans persist through reopen, ordinary ledger writes, rekey, backup and restore", async () => {
  const old = await createVault("synthetic-long-password");
  const date = "2027-01-01";
  const record = { merchant:"Demo", plan: createInstallmentPlan({
    id:"p",createdDate:date,customerId:"c",saleId:"s",saleMinor:120000,downPaymentMinor:20000,markupBps:1000,
    installmentCount:3,cadence:"monthly",firstDueDate:date,
  }, "create") };
  const ledger = {...old.ledger,wallets:[{id:"w",name:"cash",openingMinor:0,createdAt:date+"T00:00:00Z"}]};
  expect((await unlockWithPassword(old.file,"synthetic-long-password")).purchaseInstallments).toBeUndefined();
  const command = {id:"payment",kind:"payment",date,amountMinor:40000} as const;
  record.plan = applyInstallmentCommand(applyInstallmentCommand(record.plan, command),command);
  const v2 = await sealVault(old.file, old.keyBytes, ledger, [record]);
  expect(JSON.stringify(v2)).not.toContain("Demo");
  await expect(sealVault(v2,old.keyBytes,ledger)).rejects.toThrow();
  const reopened = await unlockWithPassword(v2,"synthetic-long-password");
  expect(reopened.ledger.entries).toHaveLength(0);
  expect(ledgerBalances(reopened.ledger).totalMinor).toBe(0);
  expect(summarizeInstallmentPlan(reopened.purchaseInstallments![0].plan,date).balanceMinor).toBe(72000);
  const next = appendEntry(reopened.ledger,{id:"ordinary",kind:"income",walletId:"w",amountMinor:100,date,note:"synthetic",createdAt:date+"T00:00:00Z"});
  const nextFile = await sealVault(v2,reopened.keyBytes,next,reopened.purchaseInstallments);
  const updated = await setNewPassword(nextFile,reopened.keyBytes,"replacement-synthetic-pass");
  await expect(unlockWithPassword(updated,"synthetic-long-password")).rejects.toThrow();
  const credential = {kind:"password",secret:"replacement-synthetic-pass"} as const;
  const preview = await previewEncryptedBackup(updated,credential);
  expect(preview.summary.purchaseInstallments).toBe(1);
  const files = new Map<string,string>();
  const restored = await restoreVerifiedBackup({
    read:async name=>files.get(name)??null, write:async (name,value)=>{files.set(name,value)}, remove:async name=>{files.delete(name)},
  }, {read:async()=>null,write:async()=>{}}, {backup:updated,preview,credential,expectedCurrent:null,currentMaster:"",
    confirmation:"RESTORE",stillAuthorized:()=>true,revokeShortcuts:async()=>{}});
  expect(restored.ledger.entries).toHaveLength(1);
  expect(restored.purchaseInstallments).toEqual([record]);
});
