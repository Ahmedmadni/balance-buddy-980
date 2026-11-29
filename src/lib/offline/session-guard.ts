// A decrypted result that arrives after invalidation must never be adopted.
export function requireCurrentDecryption(
  value: { keyBytes: Uint8Array },
  stillCurrent: () => boolean,
  message: string,
): void {
  if (!stillCurrent()) {
    value.keyBytes.fill(0);
    throw new Error(message);
  }
}
