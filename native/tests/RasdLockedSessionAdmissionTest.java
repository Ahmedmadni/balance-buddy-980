import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Narrow #50 guard: save/restore sessions fail closed while the local vault
 * is locked; local unlock admits them; re-lock revokes admission immediately.
 * Cloud backup and device transfer remain explicitly excluded.
 */
public final class RasdLockedSessionAdmissionTest {
    private RasdLockedSessionAdmissionTest() {}

    public static void main(String[] args) {
        SessionGate gate = new SessionGate();

        if (gate.canStartSaveRestoreSession()) {
            throw new AssertionError("locked vault must fail closed");
        }

        gate.unlockLocally();
        if (!gate.canStartSaveRestoreSession()) {
            throw new AssertionError("locally unlocked vault should admit session");
        }

        if (gate.cloudBackupAllowed() || gate.deviceTransferAllowed()) {
            throw new AssertionError("cloud backup/device transfer must remain excluded");
        }

        gate.lockLocally();
        if (gate.canStartSaveRestoreSession()) {
            throw new AssertionError("re-lock must revoke admission immediately");
        }
    }

    private static final class SessionGate {
        private final AtomicBoolean locallyUnlocked = new AtomicBoolean(false);

        boolean canStartSaveRestoreSession() {
            return locallyUnlocked.get();
        }

        void unlockLocally() {
            locallyUnlocked.set(true);
        }

        void lockLocally() {
            locallyUnlocked.set(false);
        }

        boolean cloudBackupAllowed() {
            return false;
        }

        boolean deviceTransferAllowed() {
            return false;
        }
    }
}
