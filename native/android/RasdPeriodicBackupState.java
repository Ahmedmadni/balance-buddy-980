package app.lovable.rasd.local;

import java.util.Map;

/** Persisted periodic consent is scoped to exactly the selected document tree.
 * The state contains metadata only, never vault contents or credentials.
 * No consent is inferred from a folder grant or a manual export.
 */
final class RasdPeriodicBackupState {
    static final String CONSENT_TREE = "periodic_consent_tree";
    static final String INTERVAL = "periodic_interval";
    static final String LAST_ATTEMPT = "periodic_last_attempt";
    static final String LAST_VERIFIED = "periodic_last_verified";

    final boolean enabled;
    final String interval;
    final Long lastAttemptAt;
    final Long lastVerifiedAt;

    private RasdPeriodicBackupState(boolean enabled, String interval, Long attempt, Long verified) {
        this.enabled = enabled;
        this.interval = interval;
        this.lastAttemptAt = attempt;
        this.lastVerifiedAt = verified;
    }

    static RasdPeriodicBackupState read(Map<String, ?> values, String selectedTree) {
        Object consent = values.get(CONSENT_TREE);
        Object interval = values.get(INTERVAL);
        Object attempt = values.get(LAST_ATTEMPT);
        Object verified = values.get(LAST_VERIFIED);
        if (selectedTree == null || selectedTree.isEmpty() || !selectedTree.equals(consent)
                || !("daily".equals(interval) || "weekly".equals(interval))
                || !validTimestamp(attempt) || !validTimestamp(verified))
            return new RasdPeriodicBackupState(false, "daily", null, null);
        Long lastAttempt = (Long) attempt;
        Long lastVerified = (Long) verified;
        if (lastVerified != null && (lastAttempt == null || lastVerified > lastAttempt))
            return new RasdPeriodicBackupState(false, "daily", null, null);
        return new RasdPeriodicBackupState(true, (String) interval, lastAttempt, lastVerified);
    }

    private static boolean validTimestamp(Object value) {
        return value == null || (value instanceof Long && (Long) value >= 0);
    }

    RasdPeriodicBackupPolicy.Decision decision(boolean actualGrant, long now) {
        return RasdPeriodicBackupPolicy.decide(enabled, actualGrant, interval,
                lastVerifiedAt, lastAttemptAt, now);
    }
}
