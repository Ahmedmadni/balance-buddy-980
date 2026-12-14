import { describe, expect, test } from "bun:test";
import { createVault } from "./crypto";
import { defaultPeriodicBackupPolicy, periodicBackupDecision, runPeriodicBackup, type PeriodicBackupPolicy } from "./periodic-backup";
import type { VaultFiles, VaultFileName } from "./vault-transaction";

const day = 86400000;
const now = 10 * day;
const enabled: PeriodicBackupPolicy = { ...defaultPeriodicBackupPolicy(), enabled: true, destinationGranted: true };

describe("periodic encrypted backup reference policy", () => {
  test("explicit opt-in and destination grant are both mandatory", () => {
    expect(periodicBackupDecision(defaultPeriodicBackupPolicy(),now)).toBe("disabled");
    expect(periodicBackupDecision({...enabled,destinationGranted:false},now)).toBe("no-destination");
    expect(periodicBackupDecision(enabled,now)).toBe("due");
  });
  test("daily and weekly intervals are measured from verified output", () => {
    expect(periodicBackupDecision({...enabled,lastVerifiedAt:now-day+1},now)).toBe("not-due");
    expect(periodicBackupDecision({...enabled,lastVerifiedAt:now-day},now)).toBe("due");
    expect(periodicBackupDecision({...enabled,interval:"weekly",lastVerifiedAt:now-6*day},now)).toBe("not-due");
    expect(periodicBackupDecision({...enabled,interval:"weekly",lastVerifiedAt:now-7*day},now)).toBe("due");
  });
  test("failed attempts are throttled; clock rollback and invalid readings block export", () => {
    expect(periodicBackupDecision({...enabled,lastAttemptAt:now-1000},now)).toBe("retry-later");
    expect(periodicBackupDecision({...enabled,lastAttemptAt:now-3600000},now)).toBe("due");
    expect(periodicBackupDecision({...enabled,lastVerifiedAt:now+1},now)).toBe("invalid-clock");
    expect(periodicBackupDecision(enabled,NaN)).toBe("invalid-clock");
  });
  test("never exports without grant or while recovery is pending", async () => {
    let reads = 0, writes = 0;
    const vault: VaultFiles = { read: async () => {reads++;return null;},
      write: async () => {throw new Error("vault write");}, remove: async () => {throw new Error("vault remove");} };
    const destination = {writeNewAndReadBack: async () => {writes++;return "";}};
    expect(await runPeriodicBackup(enabled,now,vault,destination,()=>false)).toEqual({status:"permission-changed"});
    expect(reads).toBe(0);
    expect(await runPeriodicBackup(defaultPeriodicBackupPolicy(),now,vault,destination,()=>true)).toEqual({status:"disabled"});
    expect(await runPeriodicBackup(enabled,now,vault,destination,()=>true)).toEqual({status:"vault-unavailable"});
    expect(writes).toBe(0);
  });
  test("exports only committed encrypted envelope; rejects mismatched readback", async () => {
    const created = await createVault("Periodic-backup-synthetic-password-123!");
    const raw = JSON.stringify(created.file);
    const slots: Record<VaultFileName,string|null> = {primary:raw,pending:null,previous:null};
    const vault: VaultFiles = { read: async name => slots[name],
      write: async () => {throw new Error("vault write");}, remove: async () => {throw new Error("vault remove");} };
    let writes = 0;
    const destination = {writeNewAndReadBack: async (name:string,data:string) => {
      writes++;
      expect(name).toMatch(/^rasd-periodic-.*\.rasd$/);
      expect(JSON.parse(data)).toEqual(created.file);
      expect(data).not.toContain(created.recoveryCode);
      return data;
    }};
    try {
      const result = await runPeriodicBackup(enabled,now,vault,destination,()=>true);
      expect(result.status).toBe("verified");
      expect(slots.primary).toBe(raw);
      slots.pending = "interrupted-write";
      expect(await runPeriodicBackup(enabled,now,vault,destination,()=>true)).toEqual({status:"vault-unavailable"});
      expect(writes).toBe(1);
      slots.pending = null;
      await expect(runPeriodicBackup(enabled,now,vault,{writeNewAndReadBack:async()=>""},()=>true)).rejects.toThrow();
      let authorized = true;
      const revoked = await runPeriodicBackup(enabled,now,vault,{writeNewAndReadBack:async(_,data)=>{authorized=false;return data;}},()=>authorized);
      expect(revoked.status).toBe("permission-changed");
    } finally { created.keyBytes.fill(0); }
  },120000);
});
  test("does not accept a readback until the destination returns the exact encrypted envelope", async () => {
    const created = await createVault("Periodic-backup-readback-guard-123!");
    const raw = JSON.stringify(created.file);
    const slots: Record<VaultFileName,string|null> = {primary:raw,pending:null,previous:null};
    const vault: VaultFiles = { read: async name => slots[name],
      write: async () => {throw new Error("vault write");}, remove: async () => {throw new Error("vault remove");} };
    let writes = 0;
    await expect(runPeriodicBackup(enabled,now,vault,{writeNewAndReadBack:async()=>{writes++; return raw + "tampered";}},()=>true)).rejects.toThrow("لم يتطابق الملف المكتوب");
    expect(writes).toBe(1);
    expect(slots.primary).toBe(raw);
    expect(slots.pending).toBeNull();
    created.keyBytes.fill(0);
  });

test("reference transaction never invents persisted attempt or success state", async () => {
  const created = await createVault("Periodic-backup-state-integrity-123!");
  const raw = JSON.stringify(created.file);
  const slots: Record<VaultFileName,string|null> = {primary:raw,pending:null,previous:null};
  const vault: VaultFiles = {
    read: async name => slots[name],
    write: async () => { throw new Error("vault write"); },
    remove: async () => { throw new Error("vault remove"); },
  };
  const policyBefore = JSON.stringify(enabled);
  const result = await runPeriodicBackup(
    enabled,
    now,
    vault,
    { writeNewAndReadBack: async (_name, data) => data },
    () => true,
  );
  expect(result.status).toBe("verified");
  expect(JSON.stringify(enabled)).toBe(policyBefore);
  expect(enabled.lastAttemptAt).toBeNull();
  expect(enabled.lastVerifiedAt).toBeNull();
  expect(slots.primary).toBe(raw);
  created.keyBytes.fill(0);
});



test("does not start a destination write after authorization is revoked during inspection", async () => {
  const created = await createVault("Periodic-backup-permission-window-123!");
  const raw = JSON.stringify(created.file);
  const slots: Record<VaultFileName,string|null> = {primary:raw,pending:null,previous:null};
  const vault: VaultFiles = {
    read: async name => slots[name],
    write: async () => { throw new Error("vault write"); },
    remove: async () => { throw new Error("vault remove"); },
  };
  let checks = 0;
  let writes = 0;
  const result = await runPeriodicBackup(
    enabled,
    now,
    vault,
    { writeNewAndReadBack: async () => { writes++; return raw; } },
    () => ++checks < 3,
  );
  expect(result).toEqual({status:"permission-changed"});
  expect(writes).toBe(0);
  created.keyBytes.fill(0);
});
