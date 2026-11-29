import { Capacitor, registerPlugin } from "@capacitor/core";
import { parseVaultFile, type RasdVaultFile } from "./crypto";

type ExportResult = { status: "cancelled" } | { status: "verified"; bytes: number };
interface DocumentBridge { save(options: { data: string }): Promise<unknown>; }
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
