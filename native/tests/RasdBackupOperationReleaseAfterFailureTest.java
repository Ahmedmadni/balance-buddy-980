package app.lovable.rasd.local;

public final class RasdBackupOperationReleaseAfterFailureTest {
    public static void main(String[] args) throws Exception {
        try (RasdBackupOperation ignored = RasdBackupOperation.acquire()) {
            throw new ExpectedFailure();
        } catch (ExpectedFailure expected) {
            // The reservation must be released by try-with-resources even when the owner fails.
        }
        try (RasdBackupOperation ignored = RasdBackupOperation.acquire()) {
            System.out.println("PASS: reservation released after owner failure");
        }
    }

    private static final class ExpectedFailure extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }
}
