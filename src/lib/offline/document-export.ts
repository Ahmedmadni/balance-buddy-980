import { Capacitor, registerPlugin } from "@capacitor/core";
import { parseVaultFile, type RasdVaultFile } from "./crypto";

type ExportResult = { status: "cancelled" } | { status: "verified"; bytes: number };
interface DocumentBridge {
  save(options: { data: string }): Promise<unknown>;
  folderStatus(): Promise<unknown>;
  chooseFolder(): Promise<unknown>;
  clearFolder(): Promise<unknown>;
  saveToFolder(): Promise<unknown>;
  periodicStatus(): Promise<unknown>;
  configurePeriodic(options: { enabled: boolean; interval: "daily" | "weekly" }): Promise<unknown>;
}
const bridge = registerPlugin<DocumentBridge>("RasdBackupDocument");

export function supportsDocumentExport(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"
    && Capacitor.isPluginAvailable("RasdBackupDocument");
}

/** Serialize only the encrypted format's own fields, never UI/ledger data. */
export function documentPayload(file: RasdVaultFile): string {
  const source = parseVaultFile(JSON.stringify(file));
  const part = (p: {iv: string; data: string}) => ({iv: p.iv, data: p.data});
  return JSON.stringify({
    format: source.format, version: source.version, createdAt: source.createdAt,
    password: { salt: source.password.salt, iterations: source.password.iterations,
      wrappedKey: part(source.password.wrappedKey) },
    recovery: part(source.recovery), vault: part(source.vault),
  });
}

export function validateDocumentResult(value: unknown, expectedBytes: number): ExportResult {
  if (typeof value === "object" && value !== null && "status" in value) {
    if (value.status === "cancelled") return {status: "cancelled"};
    if (value.status === "verified" && "bytes" in value && value.bytes === expectedBytes
        && Number.isSafeInteger(expectedBytes) && expectedBytes > 0)
      return {status: "verified", bytes: expectedBytes};
  }
  throw new Error("لم يؤكد Android سلامة النسخة المكتوبة.");
}

export async function exportEncryptedDocument(file: RasdVaultFile): Promise<ExportResult> {
  if (!supportsDocumentExport()) throw new Error("حفظ المستند المباشر متاح في Android المحلي فقط.");
  const data = documentPayload(file);
  const bytes = new TextEncoder().encode(data).length;
  if (bytes > 32 * 1024 * 1024) throw new Error("النسخة أكبر من الحد المسموح.");
  return validateDocumentResult(await bridge.save({data}), bytes);
}

export type BackupFolderStatus = "none" | "granted" | "revoked";
export function validateFolderStatus(value: unknown): BackupFolderStatus {
  if (typeof value === "object" && value !== null && "status" in value &&
      (value.status === "none" || value.status === "granted" || value.status === "revoked"))
    return value.status;
  throw new Error("لم يؤكد Android حالة إذن المجلد.");
}
function requireFolderBridge() {
  if (!supportsDocumentExport()) throw new Error("اختيار مجلد النسخ متاح في Android المحلي فقط.");
}
export async function getBackupFolderStatus(): Promise<BackupFolderStatus> {
  requireFolderBridge();
  return validateFolderStatus(await bridge.folderStatus());
}
export async function chooseBackupFolder(): Promise<"granted" | "cancelled"> {
  requireFolderBridge();
  const result = await bridge.chooseFolder();
  if (typeof result === "object" && result !== null && "status" in result &&
      (result.status === "granted" || result.status === "cancelled")) return result.status;
  throw new Error("لم يؤكد Android اختيار المجلد.");
}
export async function clearBackupFolder(): Promise<void> {
  requireFolderBridge();
  if (validateFolderStatus(await bridge.clearFolder()) !== "none")
    throw new Error("لم يؤكد Android إلغاء إذن المجلد.");
}

export function validateFolderWrite(value: unknown): number {
  if (typeof value === "object" && value !== null && "status" in value && value.status === "verified"
      && "bytes" in value && typeof value.bytes === "number" && Number.isSafeInteger(value.bytes)
      && value.bytes > 0 && value.bytes <= 32 * 1024 * 1024) return value.bytes;
  throw new Error("لم يؤكد Android كتابة النسخة في المجلد.");
}

export async function saveCommittedBackupToFolder(): Promise<number> {
  requireFolderBridge();
  return validateFolderWrite(await bridge.saveToFolder());
}

/** Consent is distinct from an installed or running scheduler. */
export type PeriodicConsent = {
  enabled: boolean;
  interval: "daily" | "weekly";
  folderGranted: boolean;
  schedulerActive: boolean;
  lastAttemptAt: number | null;
  lastVerifiedAt: number | null;
};

export function validatePeriodicConsent(value: unknown): PeriodicConsent {
  if (typeof value === "object" && value !== null
      && "enabled" in value && typeof value.enabled === "boolean"
      && "interval" in value && (value.interval === "daily" || value.interval === "weekly")
      && "folderGranted" in value && typeof value.folderGranted === "boolean"
      && "schedulerActive" in value && typeof value.schedulerActive === "boolean"
      && "lastAttemptAt" in value && (value.lastAttemptAt === null ||
        (typeof value.lastAttemptAt === "number" && Number.isSafeInteger(value.lastAttemptAt) && value.lastAttemptAt >= 0))
      && "lastVerifiedAt" in value && (value.lastVerifiedAt === null ||
        (typeof value.lastVerifiedAt === "number" && Number.isSafeInteger(value.lastVerifiedAt) && value.lastVerifiedAt >= 0))
      && (!value.enabled || value.folderGranted)
      && (value.lastVerifiedAt === null || value.lastAttemptAt !== null))
    return { enabled: value.enabled, interval: value.interval,
      folderGranted: value.folderGranted, schedulerActive: value.schedulerActive,
      lastAttemptAt: value.lastAttemptAt, lastVerifiedAt: value.lastVerifiedAt };
  throw new Error("لم يؤكد Android حالة الموافقة على النسخ الدوري.");
}

export async function getPeriodicConsent(): Promise<PeriodicConsent> {
  requireFolderBridge();
  return validatePeriodicConsent(await bridge.periodicStatus());
}

// The local-only Android JobScheduler bridge is explicit opt-in; no browser fallback exists.
export async function configurePeriodicConsent(enabled: boolean, interval: "daily" | "weekly"): Promise<PeriodicConsent> {
  requireFolderBridge();
  if (typeof enabled !== "boolean" || (interval !== "daily" && interval !== "weekly"))
    throw new Error("إعدادات النسخ الدوري غير صالحة.");
  const state = validatePeriodicConsent(await bridge.configurePeriodic({ enabled, interval }));
  if (state.enabled !== enabled || (enabled && (state.interval !== interval || !state.schedulerActive)) || (!enabled && state.schedulerActive))
    throw new Error("لم يؤكد Android حفظ الإعداد المطلوب.");
  return state;
}
