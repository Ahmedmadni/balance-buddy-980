import { documentPayload } from "./document-export";
import { inspectVaultFiles, type VaultFiles } from "./vault-transaction";

export type BackupInterval = "daily" | "weekly";
export interface PeriodicBackupPolicy {
  enabled: boolean;
  interval: BackupInterval;
  destinationGranted: boolean;
  lastVerifiedAt: number | null;
  lastAttemptAt: number | null;
}
export type BackupDecision = "disabled" | "no-destination" | "invalid-clock" | "not-due" | "retry-later" | "due";
const DAY = 24 * 60 * 60 * 1000;
const RETRY = 60 * 60 * 1000;
export const defaultPeriodicBackupPolicy = (): PeriodicBackupPolicy => ({
  enabled: false, interval: "daily", destinationGranted: false,
  lastVerifiedAt: null, lastAttemptAt: null,
});

function validTime(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** No implicit consent, catch-up burst, or success timestamp on failure.
 * The native scheduler must also check the persisted document-tree grant.
 */
export function periodicBackupDecision(policy: PeriodicBackupPolicy, now: number): BackupDecision {
  if (policy.enabled !== true) return "disabled";
  if (policy.destinationGranted !== true) return "no-destination";
  if (policy.interval !== "daily" && policy.interval !== "weekly") return "invalid-clock";
  if (!validTime(now) || [policy.lastVerifiedAt, policy.lastAttemptAt].some(
      time => time !== null && (!validTime(time) || time > now)))
    return "invalid-clock";
  const interval = policy.interval === "weekly" ? 7 * DAY : DAY;
  if (policy.lastVerifiedAt !== null && now - policy.lastVerifiedAt < interval) return "not-due";
  if (policy.lastAttemptAt !== null && now - policy.lastAttemptAt < RETRY) return "retry-later";
  return "due";
}

export interface EncryptedBackupDestination {
  /** Must create a fresh document, never replace an existing backup.
   * Return its content re-read after closing the output stream.
   */
  writeNewAndReadBack(name: string, encrypted: string): Promise<string>;
}
export type PeriodicBackupResult =
  | { status: Exclude<BackupDecision, "due"> }
  | { status: "vault-unavailable" | "permission-changed" }
  | { status: "verified"; name: string; bytes: number };

/** Reference transaction for the native implementation. No key, password,
 * plaintext ledger or private-vault writes. Caller must serialize inspection
 * with vault saves and persist attempt/success timestamps under a native lock.
 * Permission predicate must refer to the same explicit destination grant.
 */
export async function runPeriodicBackup(
  policy: PeriodicBackupPolicy, now: number, vault: VaultFiles,
  destination: EncryptedBackupDestination, stillAuthorized: () => boolean,
): Promise<PeriodicBackupResult> {
  const decision = periodicBackupDecision(policy, now);
  if (decision !== "due") return {status: decision};
  if (!stillAuthorized()) return {status: "permission-changed"};
  const snapshot = await inspectVaultFiles(vault);
  if (snapshot.kind !== "ready") return {status: "vault-unavailable"};
  const encrypted = documentPayload(snapshot.file);
  const bytes = new TextEncoder().encode(encrypted).length;
  if (bytes > 32 * 1024 * 1024) throw new Error("النسخة أكبر من الحد المسموح.");
  const name = "rasd-periodic-" + new Date(now).toISOString().slice(0,10) + "-" + crypto.randomUUID() + ".rasd";
  if (!stillAuthorized()) return {status: "permission-changed"};
  const readback = await destination.writeNewAndReadBack(name, encrypted);
  if (readback !== encrypted) throw new Error("لم يتطابق الملف المكتوب مع النسخة المشفرة.");
  if (!stillAuthorized()) return {status: "permission-changed"};
  return {status: "verified", name, bytes};
}
