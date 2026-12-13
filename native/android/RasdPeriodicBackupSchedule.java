package app.lovable.rasd.local;

/** Platform-neutral constants for the best-effort Android periodic schedule. */
final class RasdPeriodicBackupSchedule {
    static final int PERIODIC_JOB_ID = 0x52415344;
    static final int INITIAL_JOB_ID = 0x52415345;
    static final int RETRY_JOB_ID = 0x52415346;
    static final long HOUR = 3_600_000L;
    static final long DAY = 86_400_000L;
    static final long WEEK = 7 * DAY;
    static final long RETRY_DELAY = HOUR;

    static long periodMillis(String interval) {
        if ("daily".equals(interval)) return DAY;
        if ("weekly".equals(interval)) return WEEK;
        throw new IllegalArgumentException("Unsupported periodic backup interval");
    }

    static long flexMillis(String interval) {
        return periodMillis(interval) == WEEK ? DAY : HOUR;
    }

    private RasdPeriodicBackupSchedule() {}
}
