package app.lovable.rasd.local;

import java.util.concurrent.atomic.AtomicReference;

public final class RasdBackupOperationTest {
    private static void rejected() {
        try (RasdBackupOperation unexpected = RasdBackupOperation.acquire()) {
            throw new AssertionError("Overlapping reservation succeeded");
        } catch (IllegalStateException expected) {}
    }

    public static void main(String[] args) throws Exception {
        RasdBackupOperation first = RasdBackupOperation.acquire();
        rejected();
        AtomicReference<Throwable> error = new AtomicReference<>();
        Thread contender = new Thread(() -> {
            try { rejected(); } catch (Throwable failure) { error.set(failure); }
        });
        contender.start();
        contender.join();
        if (error.get() != null) throw new AssertionError(error.get());
        first.close();
        try (RasdBackupOperation second = RasdBackupOperation.acquire()) {
            first.close();
            rejected();
        }
        try (RasdBackupOperation third = RasdBackupOperation.acquire()) {
            rejected();
            throw new UnsupportedOperationException("Synthetic provider failure");
        } catch (UnsupportedOperationException expected) {}
        try (RasdBackupOperation fourth = RasdBackupOperation.acquire()) {
            rejected();
        }
        System.out.println("PASS: native backup reservation rejects overlapping callers, stale close and releases after failure");
    }
}
