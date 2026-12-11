package app.lovable.rasd.local;

import java.util.HashMap;
import java.util.Map;
import static app.lovable.rasd.local.RasdPeriodicBackupPolicy.Decision.*;

public final class RasdPeriodicBackupConsentBoundaryTest {
    private static void expect(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }

    public static void main(String[] args) {
        String tree = "content://test/tree/one";
        Map<String, Object> values = new HashMap<>();
        values.put(RasdPeriodicBackupState.CONSENT_TREE, tree);
        values.put(RasdPeriodicBackupState.INTERVAL, "daily");

        // A first explicit opt-in may be due before the first successful write.
        RasdPeriodicBackupState first = RasdPeriodicBackupState.read(values, tree);
        expect(first.enabled, "explicit consent should be enabled");
        expect(first.decision(true, 1_000L) == DUE,
                "first scheduled attempt should be due");

        // A failed attempt must suppress an immediate duplicate retry.
        values.put(RasdPeriodicBackupState.LAST_ATTEMPT, 1_000L);
        RasdPeriodicBackupState retry = RasdPeriodicBackupState.read(values, tree);
        expect(retry.decision(true, 1_000L + RasdPeriodicBackupPolicy.RETRY - 1L) == RETRY_LATER,
                "retry window must be enforced");

        // A successful verification controls the next daily due window.
        values.put(RasdPeriodicBackupState.LAST_VERIFIED, 1_000L);
        RasdPeriodicBackupState verified = RasdPeriodicBackupState.read(values, tree);
        expect(verified.decision(true, 1_000L + RasdPeriodicBackupPolicy.DAY - 1L) == NOT_DUE,
                "daily interval must not run early");
        expect(verified.decision(true, 1_000L + RasdPeriodicBackupPolicy.DAY) == DUE,
                "daily interval should run at its boundary");

        // A clock rollback must fail closed rather than write to the provider.
        expect(verified.decision(true, 999L) == INVALID_CLOCK,
                "clock rollback must fail closed");

        System.out.println("PASS: periodic consent boundaries, retry throttling and clock rollback");
    }
}
