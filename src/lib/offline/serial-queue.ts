/**
 * Serializes complete vault operations and checks session admission only when
 * an operation reaches the head of the queue. A request queued before lock
 * must not inherit authorization from the time it was submitted.
 */
export type SerialQueue = <T>(operation: () => Promise<T>) => Promise<T>;

export function createSerialQueue(): SerialQueue {
  let tail: Promise<void> = Promise.resolve();
  return function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}

export function enqueueAuthorized<T>(
  queue: SerialQueue,
  authorized: () => boolean,
  operation: () => Promise<T>,
  message: string,
): Promise<T> {
  return queue(() => {
    // Runtime fail-closed too: missing/non-function or non-boolean truthy
    // values can arrive from JS or an incorrectly typed caller.
    if (typeof authorized !== "function" || authorized() !== true) throw new Error(message);
    return operation();
  });
}
