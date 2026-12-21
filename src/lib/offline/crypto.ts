import { decodePurchaseInstallments, type LocalInstallmentRecord } from "./purchase-installment-records";
import { emptyLedger, validateLedger, type LocalLedger } from "./ledger";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const KDF_ITERATIONS = 600000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_ENVELOPE_LENGTH = 32 * 1024 * 1024;

export interface EncryptedPart { iv: string; data: string; }
export interface RasdVaultFile {
  format: "rasd-android-local-v1";
  version: 1;
  createdAt: string;
  password: { salt: string; iterations: number; wrappedKey: EncryptedPart };
  recovery: EncryptedPart;
  vault: EncryptedPart;
}
export interface OpenedVault { keyBytes: Uint8Array; ledger: LocalLedger; purchaseInstallments?: LocalInstallmentRecord[]; }
export interface CreatedVault extends OpenedVault {
  file: RasdVaultFile; recoveryCode: string;
}

const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const encode64 = (bytes: Uint8Array) => {
  let s = "";
  for (const n of bytes) s += String.fromCharCode(n);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const decode64 = (text: string) => {
  if (!/^[\w-]+$/.test(text) || text.length > MAX_ENVELOPE_LENGTH) throw new Error("صيغة رمز الاسترداد غير سليمة.");
  const normalized = text.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
};
const importAes = (raw: Uint8Array) => crypto.subtle.importKey(
  "raw", raw as BufferSource, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]
);
async function keyFromPassword(password: string, salt: Uint8Array, iterations = KDF_ITERATIONS) {
  const passwordBytes = encoder.encode(password);
  let material: CryptoKey;
  try {
    material = await crypto.subtle.importKey("raw", passwordBytes, "PBKDF2", false, ["deriveKey"]);
  } finally { passwordBytes.fill(0); }
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
}
async function encrypt(key: CryptoKey, bytes: Uint8Array): Promise<EncryptedPart> {
  const iv = randomBytes(12);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource }, key, bytes as BufferSource
  ));
  return { iv: encode64(iv), data: encode64(ciphertext) };
}
async function decrypt(key: CryptoKey, part: EncryptedPart): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode64(part.iv) as BufferSource },
    key, decode64(part.data) as BufferSource
  ));
}

export function parseVaultFile(source: string): RasdVaultFile {
  if (source.length > MAX_ENVELOPE_LENGTH) throw new Error("النسخة الاحتياطية أكبر من الحد المسموح.");
  let data: any;
  try { data = JSON.parse(source); } catch { throw new Error("ملف النسخة الاحتياطية غير صالح."); }
  const part = (p: any) => p && typeof p.iv === "string" && typeof p.data === "string" &&
    p.iv.length > 0 && p.data.length > 0 && p.iv.length < 120;
  if (!data || data.format !== "rasd-android-local-v1" || data.version !== 1 ||
      typeof data.createdAt !== "string" || !data.password ||
      data.password.iterations !== KDF_ITERATIONS ||
      typeof data.password.salt !== "string" ||
      !part(data.password.wrappedKey) || !part(data.recovery) || !part(data.vault))
    throw new Error("صيغة نسخة رصد غير مدعومة أو غير مكتملة.");
  return data as RasdVaultFile;
}
// This function owns keyBytes. Transfer ownership only after authentication
// and ledger validation; otherwise erase the failed result.
async function decryptLedger(file: RasdVaultFile, keyBytes: Uint8Array): Promise<OpenedVault> {
  let plain: Uint8Array | undefined;
  let opened = false;
  try {
    if (keyBytes.length !== 32) throw new Error("مفتاح الخزنة غير صالح.");
    plain = await decrypt(await importAes(keyBytes), file.vault);
    const payload: unknown = JSON.parse(decoder.decode(plain));
    if (payload && typeof payload === "object" && "schema" in payload && payload.schema === "rasd-device-payload-v2") {
      if (!("ledger" in payload) || !("purchaseInstallments" in payload) || Object.keys(payload).length !== 3)
        throw new Error("صيغة سجل الخزنة غير صالحة.");
      const ledger = validateLedger(payload.ledger);
      const purchaseInstallments = decodePurchaseInstallments(payload.purchaseInstallments);
      opened = true;
      return { keyBytes, ledger, purchaseInstallments };
    }
    const ledger = validateLedger(payload);
    opened = true;
    return { keyBytes, ledger };
  } catch {
    throw new Error("تعذر فك تشفير بيانات رصد أو التحقق من سلامتها.");
  } finally {
    plain?.fill(0);
    if (!opened) keyBytes.fill(0);
  }
}
export async function createVault(password: string): Promise<CreatedVault> {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error("كلمة المرور الرئيسية يجب أن تحتوي 12 حرفًا على الأقل.");
  const keyBytes = randomBytes(32), salt = randomBytes(16), recoverySecret = randomBytes(32);
  let created = false;
  let plain: Uint8Array | undefined;
  try {
    const passwordKey = await keyFromPassword(password, salt);
    const passwordWrapped = await encrypt(passwordKey, keyBytes);
    const recoveryWrapped = await encrypt(await importAes(recoverySecret), keyBytes);
    const ledger = emptyLedger();
    plain = encoder.encode(JSON.stringify(ledger));
    const encrypted = await encrypt(await importAes(keyBytes), plain);
    const result: CreatedVault = {
      keyBytes, ledger,
      recoveryCode: "RSD-" + encode64(recoverySecret),
      file: {
        format: "rasd-android-local-v1", version: 1, createdAt: new Date().toISOString(),
        password: { salt: encode64(salt), iterations: KDF_ITERATIONS, wrappedKey: passwordWrapped },
        recovery: recoveryWrapped, vault: encrypted,
      },
    };
    created = true;
    return result;
  } finally {
    recoverySecret.fill(0);
    plain?.fill(0);
    if (!created) keyBytes.fill(0);
  }
}
/**
 * Only call after Android Keystore's authenticated CryptoObject returned this
 * DEK. The vault's AES-GCM authentication tag verifies the exact key.
 * Clone so callers may erase their bridge result without locking the UI.
 */
export async function unlockWithDeviceKey(
  file: RasdVaultFile, rawKey: Uint8Array,
): Promise<OpenedVault> {
  if (rawKey.length !== 32) throw new Error("مفتاح الجهاز غير صالح.");
  return decryptLedger(file, new Uint8Array(rawKey));
}

export async function unlockWithPassword(file: RasdVaultFile, password: string): Promise<OpenedVault> {
  try {
    const key = await keyFromPassword(password, decode64(file.password.salt), file.password.iterations);
    return await decryptLedger(file, await decrypt(key, file.password.wrappedKey));
  } catch { throw new Error("كلمة المرور غير صحيحة أو بيانات الخزنة تالفة."); }
}
export async function unlockWithRecoveryCode(file: RasdVaultFile, code: string): Promise<OpenedVault> {
  let raw: Uint8Array | undefined;
  try {
    if (!code.startsWith("RSD-")) throw Error("invalid prefix");
    raw = decode64(code.slice(4));
    if (raw.length !== 32) throw Error("invalid length");
    return await decryptLedger(file, await decrypt(await importAes(raw), file.recovery));
  } catch { throw new Error("رمز الاسترداد غير صحيح أو النسخة تالفة."); }
  finally { raw?.fill(0); }
}
export async function sealVault(file: RasdVaultFile, keyBytes: Uint8Array, ledger: LocalLedger, purchaseInstallments?: readonly LocalInstallmentRecord[]): Promise<RasdVaultFile> {
  validateLedger(ledger);
  // Main's device session always supplies its authenticated records on every save.
  // Refuse a legacy caller that would otherwise overwrite a versioned wrapper.
  if (purchaseInstallments === undefined) {
    const current = await unlockWithDeviceKey(file, keyBytes);
    try {
      if (current.purchaseInstallments !== undefined) throw new Error("يلزم حفظ سجل أقساط المبيعات مع الخزنة.");
    } finally { current.keyBytes.fill(0); }
  }
  const payload = purchaseInstallments === undefined ? ledger : {
    schema: "rasd-device-payload-v2", ledger, purchaseInstallments: decodePurchaseInstallments(purchaseInstallments),
  };
  const plain = encoder.encode(JSON.stringify(payload));
  try { return { ...file, vault: await encrypt(await importAes(keyBytes), plain) }; }
  finally { plain.fill(0); }
}
export async function setNewPassword(file: RasdVaultFile, keyBytes: Uint8Array, password: string): Promise<RasdVaultFile> {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error("كلمة المرور الجديدة يجب أن تحتوي 12 حرفًا على الأقل.");
  const salt = randomBytes(16), kdf = await keyFromPassword(password, salt);
  return { ...file, password: {
    salt: encode64(salt), iterations: KDF_ITERATIONS, wrappedKey: await encrypt(kdf, keyBytes),
  } };
}
