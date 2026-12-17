import { describe, expect, test } from "bun:test";
import { createSerialQueue, enqueueAuthorized } from "./serial-queue";

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

describe("production serialized vault admission", () => {
  test("rechecks save authorization after an earlier queued write releases", async () => {
    const queue = createSerialQueue();
    const blocker = deferred();
    let locked = false;
    let writes = 0;

    const first = queue(async () => blocker.promise);
    const staleSave = enqueueAuthorized(
      queue, () => !locked,
      async () => { writes++; },
      "انتهت جلسة الحفظ.",
    );

    locked = true;
    blocker.release();
    await first;
    await expect(staleSave).rejects.toThrow("انتهت جلسة الحفظ.");
    expect(writes).toBe(0);
  });

  test("rechecks restore authorization at queue admission and does not poison later work", async () => {
    const queue = createSerialQueue();
    const blocker = deferred();
    let revision = 4;
    let promoted = 0;

    const first = queue(async () => blocker.promise);
    const staleRestore = enqueueAuthorized(
      queue, () => revision === 4,
      async () => { promoted++; },
      "انتهت جلسة الاسترداد.",
    );

    revision++;
    blocker.release();
    await first;
    await expect(staleRestore).rejects.toThrow("انتهت جلسة الاسترداد.");
    expect(promoted).toBe(0);

    await enqueueAuthorized(queue, () => revision === 5,
      async () => { promoted++; }, "انتهت جلسة الاسترداد.");
    expect(promoted).toBe(1);
  });

  test("an admitted durable transaction finishes after lock without allowing stale UI adoption", async () => {
    const queue = createSerialQueue();
    let locked = false;
    let durableWrites = 0;
    let adopted = false;
    const started = deferred();
    const finish = deferred();
    const transaction = enqueueAuthorized(
      queue, () => !locked,
      async () => {
        started.release();
        durableWrites++;
        await finish.promise;
        durableWrites++;
      },
      "انتهت جلسة الحفظ.",
    );
    await started.promise;
    locked = true;
    finish.release();
    await transaction;
    if (!locked) adopted = true;
    expect(durableWrites).toBe(2);
    expect(adopted).toBe(false);
  });
});
