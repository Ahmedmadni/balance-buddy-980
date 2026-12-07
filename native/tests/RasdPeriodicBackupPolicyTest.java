package app.lovable.rasd.local;

import static app.lovable.rasd.local.RasdPeriodicBackupPolicy.Decision.*;

public final class RasdPeriodicBackupPolicyTest {
    private static final long DAY = RasdPeriodicBackupPolicy.DAY;
    private static final long NOW = 10 * DAY;
    private static int checks;

    private static void check(RasdPeriodicBackupPolicy.Decision expected, boolean enabled,
            boolean granted, String interval, Long verified, Long attempt, long now) {
        RasdPeriodicBackupPolicy.Decision actual =
            RasdPeriodicBackupPolicy.decide(enabled, granted, interval, verified, attempt, now);
        if (actual != expected) throw new AssertionError(expected + " != " + actual);
        checks++;
    }

    public static void main(String[] args) {
        check(DISABLED, false, true, "daily", null, null, NOW);
        check(NO_DESTINATION, true, false, "daily", null, null, NOW);
        check(INVALID_CLOCK, true, true, null, null, null, NOW);
        check(INVALID_CLOCK, true, true, "hourly", null, null, NOW);
        check(INVALID_CLOCK, true, true, "daily", null, null, -1);
        check(INVALID_CLOCK, true, true, "daily", -1L, null, NOW);
        check(INVALID_CLOCK, true, true, "daily", NOW + 1, null, NOW);
        check(INVALID_CLOCK, true, true, "daily", null, NOW + 1, NOW);
        check(INVALID_CLOCK, true, true, "daily", null, -1L, NOW);
        check(DUE, true, true, "daily", null, null, NOW);
        check(NOT_DUE, true, true, "daily", NOW - DAY + 1, null, NOW);
        check(DUE, true, true, "daily", NOW - DAY, null, NOW);
        check(NOT_DUE, true, true, "weekly", NOW - 7 * DAY + 1, null, NOW);
        check(DUE, true, true, "weekly", NOW - 7 * DAY, null, NOW);
        check(RETRY_LATER, true, true, "daily", NOW - DAY, NOW - 3_599_999L, NOW);
        check(DUE, true, true, "daily", NOW - DAY, NOW - 3_600_000L, NOW);
        check(RETRY_LATER, true, true, "weekly", null, NOW, NOW);
        check(NOT_DUE, true, true, "daily", NOW, NOW, NOW);
        check(DUE, true, true, "daily", 0L, null, Long.MAX_VALUE);
        System.out.println("PASS: native periodic backup policy " + checks + "/" + checks);
    }
}
