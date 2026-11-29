export interface LockClockReading {
  wall: number;
  monotonic: number;
}

/** Keep the original background deadline across repeated inactive events.
 * Wall time covers suspension; monotonic time covers ordinary wall-clock changes.
 * A clock rollback or invalid reading is treated as an expired deadline.
 */
export class BackgroundLockDeadline {
  private since: LockClockReading | null = null;

  constructor(private readonly timeoutMs = 60_000) {}

  inactive(now: LockClockReading): number {
    if (this.since === null) this.since = { ...now };
    return this.remaining(now);
  }

  private remaining(now: LockClockReading): number {
    if (!this.since) return this.timeoutMs;
    const wall = now.wall - this.since.wall;
    const monotonic = now.monotonic - this.since.monotonic;
    if (!Number.isFinite(wall) || !Number.isFinite(monotonic) || wall < 0 || monotonic < 0) return 0;
    return Math.max(0, this.timeoutMs - Math.max(wall, monotonic));
  }

  resume(now: LockClockReading): boolean {
    const expired = this.since !== null && this.remaining(now) === 0;
    this.since = null;
    return expired;
  }
}
