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

/** Capture the actual session identity by reference and monotonic epoch.
 * The same predicate is used before async work, at queued write admission,
 * and before UI adoption. Never use a newly captured session after a wait.
 */
export function captureSessionAuthorization(read: () => readonly unknown[]): () => boolean {
  const expected = [...read()];
  return () => {
    const current = read();
    return current.length === expected.length && current.every((part, index) => Object.is(part, expected[index]));
  };
}
