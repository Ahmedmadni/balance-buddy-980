package app.lovable.rasd.local;

import java.util.concurrent.atomic.AtomicReference;

/** Process-wide reservation for native backup writes and folder grant mutations.
 * Never hold it while waiting for the system picker. A stale or repeated close
 * cannot release a different operation. No worker is registered here.
 */
final class RasdBackupOperation implements AutoCloseable {
    private static final AtomicReference<RasdBackupOperation> ACTIVE = new AtomicReference<>();

    static RasdBackupOperation acquire() {
        RasdBackupOperation reservation = new RasdBackupOperation();
        if (!ACTIVE.compareAndSet(null, reservation))
            throw new IllegalStateException("Backup operation already active");
        return reservation;
    }

    @Override public void close() {
        ACTIVE.compareAndSet(this, null);
    }

    private RasdBackupOperation() {}
}
