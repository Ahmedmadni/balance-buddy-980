import type { RasdVaultFile } from "./crypto";
import { createSerialQueue, enqueueAuthorized } from "./serial-queue";
import {
  commitVaultFiles, inspectVaultFiles, promoteVaultCandidate,
  type VaultFiles, type VaultFileName, type VaultInspection,
} from "./vault-transaction";

/**
 * Production queue for the app-private encrypted file adapter. A caller must
 * supply a live session predicate; no default permission. Once admitted the
 * durable journal must finish even if the session locks, then UI separately
 * checks the *same* predicate before adopting decrypted state.
 */
export function createDeviceVaultTransactions(adapter: VaultFiles) {
  const exclusive = createSerialQueue();
  function inspectDeviceVault(): Promise<VaultInspection> {
    return exclusive(() => inspectVaultFiles(adapter));
  }
  function saveDeviceVault(file: RasdVaultFile, authorized: () => boolean): Promise<void> {
    return enqueueAuthorized(exclusive, authorized,
      () => commitVaultFiles(adapter, file), "انتهت جلسة الحفظ.");
  }
  function recoverDeviceVault(source: VaultFileName, decryptedCandidate: RasdVaultFile, authorized: () => boolean): Promise<void> {
    return enqueueAuthorized(exclusive, authorized,
      () => promoteVaultCandidate(adapter, source, decryptedCandidate), "انتهت جلسة الاسترداد.");
  }
  return { exclusive, inspectDeviceVault, saveDeviceVault, recoverDeviceVault };
}
