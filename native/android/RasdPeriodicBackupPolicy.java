package app.lovable.rasd.local;

/** Native schedule gate. No scheduling, storage, or WebView access here.
 * The caller must supply the actual persisted grant and explicit consent.
 * A missing timestamp is null; corrupt or future values fail closed.
 */
final class RasdPeriodicBackupPolicy {
    static final long DAY = 86_400_000L;
    static final long RETRY = 3_600_000L;
    enum Decision { DISABLED, NO_DESTINATION, INVALID_CLOCK, NOT_DUE, RETRY_LATER, DUE }

    static Decision decide(boolean enabled, boolean granted, String interval,
            Long lastVerifiedAt, Long lastAttemptAt, long now) {
        if (!enabled) return Decision.DISABLED;
        if (!granted) return Decision.NO_DESTINATION;
        if (!"daily".equals(interval) && !"weekly".equals(interval))
            return Decision.INVALID_CLOCK;
        if (now < 0 || invalidTime(lastVerifiedAt, now) || invalidTime(lastAttemptAt, now))
            return Decision.INVALID_CLOCK;
        long period = "weekly".equals(interval) ? 7 * DAY : DAY;
        if (lastVerifiedAt != null && now - lastVerifiedAt < period)
            return Decision.NOT_DUE;
        if (lastAttemptAt != null && now - lastAttemptAt < RETRY)
            return Decision.RETRY_LATER;
        return Decision.DUE;
    }

    private static boolean invalidTime(Long value, long now) {
        return value != null && (value < 0 || value > now);
    }

    private RasdPeriodicBackupPolicy() {}
}
