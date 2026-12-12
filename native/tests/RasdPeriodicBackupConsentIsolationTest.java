package app.lovable.rasd.local;

import java.util.HashMap;
import java.util.Map;
import static app.lovable.rasd.local.RasdPeriodicBackupPolicy.Decision.*;

public final class RasdPeriodicBackupConsentIsolationTest {
    private static void expect(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }

    public static void main(String[] args) {
        String approvedTree = "content://test/tree/approved";
        String foreignTree = "content://test/tree/foreign";
        Map<String, Object> values = new HashMap<>();
        values.put(RasdPeriodicBackupState.CONSENT_TREE, approvedTree);
        values.put(RasdPeriodicBackupState.LAST_VERIFIED, 10_000L);

        RasdPeriodicBackupState approved = RasdPeriodicBackupState.read(values, approvedTree);
        expect(approved.enabled, "matching consent tree must remain enabled");
        expect(approved.decision(true, 10_000L + RasdPeriodicBackupPolicy.DAY) == DUE,
                "matching consent tree should remain schedulable");

        RasdPeriodicBackupState foreign = RasdPeriodicBackupState.read(values, foreignTree);
        expect(!foreign.enabled, "changed SAF tree must revoke periodic consent");
        expect(foreign.decision(true, 10_000L + RasdPeriodicBackupPolicy.DAY) == NOT_DUE,
                "revoked consent must fail closed without scheduling");

        System.out.println("PASS: periodic consent is isolated to the approved SAF tree");
    }
}
