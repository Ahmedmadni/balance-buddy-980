package app.lovable.rasd.local;

public final class RasdBackupOperationReleaseTest {
    public static void main(String[] args) {
        try (RasdBackupOperation ignored = RasdBackupOperation.acquire()) {
            try {
                RasdBackupOperation.acquire();
                throw new AssertionError("second reservation unexpectedly succeeded");
            } catch (IllegalStateException expected) {
                // The active reservation must block overlap.
            }
        }

        try (RasdBackupOperation ignored = RasdBackupOperation.acquire()) {
            System.out.println("PASS: reservation released after close and can be reacquired");
        }
    }
}
