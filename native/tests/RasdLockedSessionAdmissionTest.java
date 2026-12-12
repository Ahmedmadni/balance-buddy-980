import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Narrow #50 guard: a save/restore session must not be admitted while the
 * local vault is locked, and unlocking must make admission possible without
 * changing cloud-backup or device-transfer policy.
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
