package app.lovable.rasd.local;

import java.util.HashMap;
import java.util.Map;
import static app.lovable.rasd.local.RasdPeriodicBackupPolicy.Decision.*;

public final class RasdPeriodicBackupStateTest {
    private static void expect(boolean value) {
        if (!value) throw new AssertionError("Invalid persisted periodic backup state");
    }
    public static void main(String[] args) {
        String tree = "content://test/tree/one";
        Map<String, Object> values = new HashMap<>();
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        expect("weekly".equals(RasdPeriodicBackupState.read(values, tree).interval));
        values.put(RasdPeriodicBackupState.INTERVAL, "daily");
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        values.put(RasdPeriodicBackupState.CONSENT_TREE, tree);
        expect(!RasdPeriodicBackupState.read(values, null).enabled);
        expect(!RasdPeriodicBackupState.read(values, "content://test/tree/two").enabled);
        expect(RasdPeriodicBackupState.read(values, tree).decision(false, 100) == NO_DESTINATION);
        expect(RasdPeriodicBackupState.read(values, tree).decision(true, 100) == DUE);
        values.put(RasdPeriodicBackupState.LAST_VERIFIED, 90L);
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        values.put(RasdPeriodicBackupState.LAST_ATTEMPT, 80L);
        expect(RasdPeriodicBackupState.read(values, tree).decision(true, 100) == NOT_DUE);
        values.put(RasdPeriodicBackupState.LAST_ATTEMPT, 110L);
        expect(RasdPeriodicBackupState.read(values, tree).decision(true, 100) == INVALID_CLOCK);
        values.put(RasdPeriodicBackupState.LAST_ATTEMPT, 95L);
        expect(RasdPeriodicBackupState.read(values, tree).enabled);
        values.put(RasdPeriodicBackupState.LAST_ATTEMPT, "95");
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        values.put(RasdPeriodicBackupState.LAST_ATTEMPT, -1L);
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        values.remove(RasdPeriodicBackupState.LAST_ATTEMPT);
        values.remove(RasdPeriodicBackupState.LAST_VERIFIED);
        values.put(RasdPeriodicBackupState.INTERVAL, "hourly");
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        values.put(RasdPeriodicBackupState.INTERVAL, "weekly");
        expect(RasdPeriodicBackupState.read(values, tree).enabled);
        values.remove(RasdPeriodicBackupState.CONSENT_TREE);
        expect(!RasdPeriodicBackupState.read(values, tree).enabled);
        System.out.println("PASS: periodic consent scoped to exact tree; absent, invalid and stale consent fail closed");
    }
}
