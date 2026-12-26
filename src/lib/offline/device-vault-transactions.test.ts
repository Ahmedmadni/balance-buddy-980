import { describe, expect, test } from "bun:test";
import { createDeviceVaultTransactions } from "./device-vault-transactions";
import {
  createVault, sealVault, setNewPassword, unlockWithPassword,
  type RasdVaultFile, type OpenedVault,
} from "./crypto";
import { captureSessionAuthorization, requireCurrentDecryption } from "./session-guard";
import type { VaultFiles, VaultFileName } from "./vault-transaction";

const OLD_PASSWORD = "Synthetic-old-password-129!";
const NEW_PASSWORD = "Synthetic-new-password-129!";
const ALLOW = () => true;
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}

/** Only the Android filesystem adapter is replaced. The coordinator,
 * queue, session predicate, crypto and journal are the production modules. */
function memory(initial?: RasdVaultFile) {
  const slots = new Map<VaultFileName, string>();
  if (initial) slots.set("primary", JSON.stringify(initial));
  const events: string[] = [];
  let beforeRead: ((slot: VaultFileName) => Promise<void>) | undefined;
  let afterWrite: ((slot: VaultFileName) => Promise<void>) | undefined;
  const io: VaultFiles = {
    async read(slot) {
      events.push("read:" + slot);
      await beforeRead?.(slot);
      return slots.get(slot) ?? null;
    },
    async write(slot, text) {
      events.push("write:" + slot);
      slots.set(slot, text);
      await afterWrite?.(slot);
    },
    async remove(slot) { events.push("remove:" + slot); slots.delete(slot); },
  };
  const tx = createDeviceVaultTransactions(io);
  return {
    tx, slots, events,
    blockNextRead() {
      const entered = deferred(), release = deferred();
      beforeRead = async () => { beforeRead = undefined; entered.resolve(); await release.promise; };
      return { entered: entered.promise, release: release.resolve };
    },
    blockNextWrite(slot: VaultFileName) {
      const entered = deferred(), release = deferred();
      afterWrite = async name => {
        if (name !== slot) return;
        afterWrite = undefined; entered.resolve(); await release.promise;
      };
      return { entered: entered.promise, release: release.resolve };
    },
  };
}
async function openStored(s: ReturnType<typeof memory>, password: string) {
  const state = await s.tx.inspectDeviceVault();
  if (state.kind !== "ready") throw Error("expected ready");
  return unlockWithPassword(state.file, password);
}

describe("production device-vault write admission", () => {
  test("omitted, non-function, false and non-boolean callbacks fail closed before any slot access; queue recovers", async () => {
    const created = await createVault(OLD_PASSWORD);
    try {
      const s = memory(created.file);
      const original = [...s.slots];
      // JS or an incorrectly typed caller can omit a callback even though TS requires it.
      const invalid = [undefined, null, true, () => false, () => "truthy", () => 1, () => Promise.resolve(true)];
      for (const bad of invalid) {
        const unsafe = bad as unknown as () => boolean;
        await expect(s.tx.saveDeviceVault(created.file, unsafe)).rejects.toThrow("انتهت جلسة الحفظ.");
        await expect(s.tx.recoverDeviceVault("primary", created.file, unsafe)).rejects.toThrow("انتهت جلسة الاسترداد.");
      }
      await expect(s.tx.saveDeviceVault(created.file, () => { throw Error("invalidated"); })).rejects.toThrow("invalidated");
      expect(s.events).toEqual([]);
      expect([...s.slots]).toEqual(original);
      await s.tx.saveDeviceVault(created.file, ALLOW);
      expect((await s.tx.inspectDeviceVault()).kind).toBe("ready");
    } finally { created.keyBytes.fill(0); }
  }, 120000);

  test("queued password change after lock/re-unlock cannot alter old encrypted vault or poison a fresh authorized change", async () => {
    const created = await createVault(OLD_PASSWORD);
    const s = memory(created.file);
    let epoch = 0, snapshot = created.file;
    let session: OpenedVault | null = await unlockWithPassword(snapshot, OLD_PASSWORD);
    const oldSession = session;
    const authorized = captureSessionAuthorization(() => [epoch, session, snapshot]);
    const authenticated = await unlockWithPassword(snapshot, OLD_PASSWORD);
    const updated = await setNewPassword(snapshot, authenticated.keyBytes, NEW_PASSWORD);
    authenticated.keyBytes.fill(0);
    const block = s.blockNextRead();
    const inspect = s.tx.inspectDeviceVault();
    await block.entered;
    const stale = s.tx.saveDeviceVault(updated, authorized);
    const rejection = stale.catch(error => error);
    // Lock and reopen same file: epoch and object identity invalidate old request.
    epoch++;
    oldSession.keyBytes.fill(0);
    session = null;
    epoch++;
    session = await unlockWithPassword(snapshot, OLD_PASSWORD);
    try {
      block.release(); await inspect; expect(await rejection).toEqual(new Error("انتهت جلسة الحفظ."));
      expect(s.events.filter(x => x.startsWith("write:") || x.startsWith("remove:"))).toEqual([]);
      expect(s.slots.get("primary")).toBe(JSON.stringify(created.file));
      (await openStored(s, OLD_PASSWORD)).keyBytes.fill(0);
      await expect(openStored(s, NEW_PASSWORD)).rejects.toThrow();
      const fresh = captureSessionAuthorization(() => [epoch, session, snapshot]);
      const replacement = await setNewPassword(snapshot, session!.keyBytes, NEW_PASSWORD);
      await s.tx.saveDeviceVault(replacement, fresh);
      expect(fresh()).toBe(true);
      snapshot = replacement;
      expect(authorized()).toBe(false);
      (await openStored(s, NEW_PASSWORD)).keyBytes.fill(0);
      await expect(openStored(s, OLD_PASSWORD)).rejects.toThrow();
    } finally { block.release(); session?.keyBytes.fill(0); created.keyBytes.fill(0); }
  }, 120000);

  test("stale decrypted result is zeroed, cannot submit a write, and never mutates new session key", async () => {
    const created = await createVault(OLD_PASSWORD);
    const s = memory(created.file);
    let epoch = 0;
    const snapshot = created.file;
    const authorized = captureSessionAuthorization(() => [epoch, snapshot]);
    const release = deferred();
    const actualDecryption = unlockWithPassword(snapshot, OLD_PASSWORD);
    // Model an asynchronous decrypt arriving after lock using production guard.
    const stale = await actualDecryption;
    const delayed = release.promise.then(() => {
      requireCurrentDecryption(stale, authorized, "stale decrypt");
      return stale;
    });
    const rejection = delayed.catch(error => error);
    epoch++;
    const current = await unlockWithPassword(snapshot, OLD_PASSWORD);
    const currentKey = [...current.keyBytes];
    try {
      release.resolve(); expect(await rejection).toEqual(new Error("stale decrypt"));
      expect([...stale.keyBytes]).toEqual(Array(32).fill(0));
      expect([...current.keyBytes]).toEqual(currentKey);
      await expect(s.tx.saveDeviceVault(snapshot, authorized)).rejects.toThrow("انتهت جلسة الحفظ.");
      expect(s.events).toEqual([]);
    } finally { current.keyBytes.fill(0); created.keyBytes.fill(0); currentKey.fill(0); }
  }, 120000);

  test("queued authenticated pending-candidate promotion rejects a changed recovery selection and preserves every slot", async () => {
    const created = await createVault(OLD_PASSWORD);
    const pending = await sealVault(created.file, created.keyBytes, {
      ...created.ledger, wallets: [{ id: "dummy-wallet", name: "محفظة وهمية", openingMinor: 2475, createdAt: "2026-12-25T00:00:00Z" }],
    });
    const s = memory(created.file);
    s.slots.set("previous", JSON.stringify(created.file));
    s.slots.set("pending", JSON.stringify(pending));
    let epoch = 1, revision = 1;
    const verified = { source: "pending" as const, file: pending, value: await unlockWithPassword(pending, OLD_PASSWORD) };
    let chosen: typeof verified | null = verified;
    const authorized = captureSessionAuthorization(() => [epoch, revision, chosen]);
    const block = s.blockNextRead();
    const inspect = s.tx.inspectDeviceVault();
    await block.entered;
    const stale = s.tx.recoverDeviceVault(verified.source, verified.file, authorized);
    const rejection = stale.catch(error => error);
    const original = [...s.slots];
    revision++; verified.value.keyBytes.fill(0); chosen = null;
    try {
      block.release(); await inspect; expect(await rejection).toEqual(new Error("انتهت جلسة الاسترداد."));
      expect([...s.slots]).toEqual(original);
      expect(s.events.filter(x => x.startsWith("write:") || x.startsWith("remove:"))).toEqual([]);
      epoch++;
      chosen = { ...verified, value: await unlockWithPassword(pending, OLD_PASSWORD) };
      const fresh = captureSessionAuthorization(() => [epoch, revision, chosen]);
      await s.tx.recoverDeviceVault(chosen.source, chosen.file, fresh);
      expect(s.slots.get("primary")).toBe(JSON.stringify(pending));
      expect(s.slots.get("previous")).toBe(JSON.stringify(created.file));
      expect(s.slots.has("pending")).toBe(false);
      const result = await openStored(s, OLD_PASSWORD);
      expect(result.ledger.wallets[0].openingMinor).toBe(2475);
      result.keyBytes.fill(0);
    } finally { block.release(); chosen?.value.keyBytes.fill(0); created.keyBytes.fill(0); }
  }, 120000);

  test("already admitted transaction completes journal after lock, stale UI authorization stays false, new queued operation is refused", async () => {
    const created = await createVault(OLD_PASSWORD);
    const s = memory(created.file);
    let epoch = 0;
    const session = await unlockWithPassword(created.file, OLD_PASSWORD);
    const authorized = captureSessionAuthorization(() => [epoch, session, created.file]);
    const next = await sealVault(created.file, session.keyBytes, {
      ...session.ledger, wallets: [{ id: "dummy", name: "تجربة", openingMinor: 123450, createdAt: "2026-12-25T00:00:00Z" }],
    });
    const block = s.blockNextWrite("pending");
    const first = s.tx.saveDeviceVault(next, authorized);
    await block.entered;
    const second = s.tx.saveDeviceVault(created.file, authorized);
    const refusal = second.catch(error => error);
    epoch++; session.keyBytes.fill(0);
    try {
      block.release(); await first; expect(await refusal).toEqual(new Error("انتهت جلسة الحفظ."));
      expect(authorized()).toBe(false);
      expect(s.slots.get("primary")).toBe(JSON.stringify(next));
      expect(s.slots.get("previous")).toBe(JSON.stringify(created.file));
      expect(s.slots.has("pending")).toBe(false);
      expect(s.events.filter(x => x.startsWith("write:") || x.startsWith("remove:")))
        .toEqual(["write:pending", "write:previous", "write:primary", "remove:pending"]);
      const reopened = await openStored(s, OLD_PASSWORD);
      expect(reopened.ledger.wallets[0].openingMinor).toBe(123450);
      reopened.keyBytes.fill(0);
    } finally { block.release(); session.keyBytes.fill(0); created.keyBytes.fill(0); }
  }, 120000);
});
