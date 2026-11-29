import { describe, expect, test } from "bun:test";
import { createVault, unlockWithPassword } from "./crypto";
import { documentPayload, validateDocumentResult, validateFolderStatus, validateFolderWrite, validatePeriodicConsent, getPeriodicConsent, configurePeriodicConsent } from "./document-export";

describe("offline document export", () => {
  test("exports only encrypted envelope fields and preserves password unlock", async () => {
    const password = "Offline-export-regression-password-123!";
    const created = await createVault(password);
    const extra = { ...created.file, plaintext: "private financial draft",
      vault: { ...created.file.vault, secret: "extra plaintext" } };
    const payload = documentPayload(extra);
    try {
      expect(payload).not.toContain("private financial draft");
      expect(payload).not.toContain("extra plaintext");
      expect(payload).not.toContain(password);
      expect(payload).not.toContain(created.recoveryCode);
      const opened = await unlockWithPassword(JSON.parse(payload), password);
      expect(opened.ledger.wallets.length).toBe(0);
      opened.keyBytes.fill(0);
    } finally { created.keyBytes.fill(0); }
  }, 120000);

  test("cancellation is distinct from success; missing or incorrect readback fails", () => {
    expect(validateDocumentResult({ status: "cancelled" }, 100)).toEqual({ status: "cancelled" });
    expect(validateDocumentResult({ status: "verified", bytes: 100 }, 100))
      .toEqual({ status: "verified", bytes: 100 });
    for (const response of [undefined, {}, {status:"verified"}, {status:"verified",bytes:99},
      {status:"success",bytes:100}]) {
      expect(() => validateDocumentResult(response,100)).toThrow();
    }
  });
});

describe("persistent backup folder grant contract", () => {
  test("distinguishes no selection, verified grant and revoked grant", () => {
    for (const status of ["none", "granted", "revoked"] as const)
      expect(validateFolderStatus({status})).toBe(status);
    for (const value of [null, {}, {status:"cancelled"}, {status:"verified"}, {granted:true}])
      expect(() => validateFolderStatus(value)).toThrow();
  });
});

test("native folder write must report a bounded positive verified byte count", () => {
  expect(validateFolderWrite({status:"verified",bytes:123})).toBe(123);
  for (const result of [null, {status:"cancelled"}, {status:"verified"}, {status:"verified",bytes:0}, {status:"verified",bytes:1.5}, {status:"verified",bytes:33554433}])
    expect(()=>validateFolderWrite(result)).toThrow();
});

test("periodic consent is explicit and cannot claim a running scheduler", () => {
  const disabled = {enabled:false, interval:"daily", folderGranted:false, schedulerActive:false, lastAttemptAt:null, lastVerifiedAt:null};
  const consent = {enabled:true, interval:"weekly", folderGranted:true, schedulerActive:true, lastAttemptAt:100, lastVerifiedAt:100};
  expect(validatePeriodicConsent(disabled)).toEqual(disabled);
  expect(validatePeriodicConsent(consent)).toEqual(consent);
  for (const invalid of [null, {}, {...consent, enabled:"true"}, {...consent, folderGranted:false},
    {...consent, interval:"hourly"}, {...consent, schedulerActive:"yes"}, {...consent, schedulerActive:undefined},
    {...consent, lastAttemptAt:null}, {...consent, lastVerifiedAt:-1}, {...consent, lastAttemptAt:1.5}])
    expect(() => validatePeriodicConsent(invalid)).toThrow();
});

test("browser cannot configure native periodic consent", async () => {
  await expect(getPeriodicConsent()).rejects.toThrow();
  await expect(configurePeriodicConsent(true, "weekly")).rejects.toThrow();
});
