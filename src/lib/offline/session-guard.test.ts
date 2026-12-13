import { describe, expect, test } from "bun:test";
import { requireCurrentDecryption } from "./session-guard";

describe("local decrypted result lifetime", () => {
  for (const reason of ["lock", "selection"] as const) {
    test(`discards and zeros result after ${reason} during async decryption`, async () => {
      let epoch = 0, revision = 0;
      const capturedEpoch = epoch, capturedRevision = revision;
      const value = { keyBytes: new Uint8Array(32).fill(173) };
      let finish!: (v: typeof value) => void;
      const decrypt = new Promise<typeof value>(resolve => { finish = resolve; });
      const adoption = decrypt.then(result => {
        requireCurrentDecryption(result,
          () => epoch === capturedEpoch && revision === capturedRevision,
          "stale");
        return result;
      });
      if (reason === "lock") epoch++; else revision++;
      finish(value);
      await expect(adoption).rejects.toThrow("stale");
      expect(Array.from(value.keyBytes)).toEqual(Array(32).fill(0));
    });
  }
  test("keeps current result intact", () => {
    const value = { keyBytes: new Uint8Array(32).fill(173) };
    requireCurrentDecryption(value, () => true, "stale");
    expect(Array.from(value.keyBytes)).toEqual(Array(32).fill(173));
  });
});


test("zeros only the stale decrypted result, never an unrelated owner buffer", () => {
  let current = true;
  const ownerKey = new Uint8Array(32).fill(91);
  const stale = { keyBytes: new Uint8Array(32).fill(173) };
  current = false;
  expect(() => requireCurrentDecryption(stale, () => current, "stale")).toThrow("stale");
  expect(Array.from(stale.keyBytes)).toEqual(Array(32).fill(0));
  expect(Array.from(ownerKey)).toEqual(Array(32).fill(91));
});


test("rejects an old decryption after re-unlock while preserving the new session result", async () => {
  let epoch = 0;
  const oldEpoch = epoch;
  const old = { keyBytes: new Uint8Array(32).fill(173) };
  let finish!: (value: typeof old) => void;
  const pending = new Promise<typeof old>(resolve => { finish = resolve; });
  const adoption = pending.then(value => {
    requireCurrentDecryption(value, () => epoch === oldEpoch, "stale");
    return value;
  });
  epoch++;
  epoch++;
  const newEpoch = epoch;
  const fresh = { keyBytes: new Uint8Array(32).fill(91) };
  requireCurrentDecryption(fresh, () => epoch === newEpoch, "stale");
  finish(old);
  await expect(adoption).rejects.toThrow("stale");
  expect(Array.from(old.keyBytes)).toEqual(Array(32).fill(0));
  expect(Array.from(fresh.keyBytes)).toEqual(Array(32).fill(91));
});
