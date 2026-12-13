import { expect, test } from "bun:test";
import { requireCurrentDecryption } from "./session-guard";

test("stale decrypted result is safely idempotent after repeated invalidation", () => {
  const value = { keyBytes: new Uint8Array(32).fill(173) };
  const isCurrent = () => false;

  expect(() => requireCurrentDecryption(value, isCurrent, "stale")).toThrow("stale");
  expect(Array.from(value.keyBytes)).toEqual(Array(32).fill(0));

  expect(() => requireCurrentDecryption(value, isCurrent, "stale")).toThrow("stale");
  expect(Array.from(value.keyBytes)).toEqual(Array(32).fill(0));
});
