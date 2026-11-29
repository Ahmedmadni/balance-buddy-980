import { describe, expect, test } from "bun:test";
import { BackgroundLockDeadline } from "./background-lock";

describe("offline background lock deadline", () => {
  test("repeated inactive events do not extend original deadline", () => {
    const clock = new BackgroundLockDeadline();
    expect(clock.inactive({ wall: 1000, monotonic: 100 })).toBe(60000);
    expect(clock.inactive({ wall: 31000, monotonic: 30100 })).toBe(30000);
    expect(clock.resume({ wall: 61000, monotonic: 60100 })).toBe(true);
  });

  test("wall time detects suspension even when monotonic time barely advances", () => {
    const clock = new BackgroundLockDeadline();
    clock.inactive({ wall: 1000, monotonic: 100 });
    expect(clock.resume({ wall: 62000, monotonic: 150 })).toBe(true);
  });

  test("monotonic time prevents extending the deadline by adjusting wall time", () => {
    const clock = new BackgroundLockDeadline();
    clock.inactive({ wall: 1000, monotonic: 100 });
    expect(clock.resume({ wall: 2000, monotonic: 60100 })).toBe(true);
  });

  test("clock rollback or invalid reading fails closed", () => {
    const clock = new BackgroundLockDeadline();
    clock.inactive({ wall: 1000, monotonic: 100 });
    expect(clock.resume({ wall: 999, monotonic: 101 })).toBe(true);
    clock.inactive({ wall: 1000, monotonic: 100 });
    expect(clock.resume({ wall: NaN, monotonic: 101 })).toBe(true);
  });

  test("short background visit preserves session and resets the next deadline", () => {
    const clock = new BackgroundLockDeadline();
    expect(clock.resume({ wall: 1000, monotonic: 100 })).toBe(false);
    clock.inactive({ wall: 1000, monotonic: 100 });
    expect(clock.resume({ wall: 2000, monotonic: 1100 })).toBe(false);
    expect(clock.inactive({ wall: 90000, monotonic: 89100 })).toBe(60000);
    expect(clock.resume({ wall: 149999, monotonic: 149099 })).toBe(false);
  });
});
