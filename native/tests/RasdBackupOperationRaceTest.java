package app.lovable.rasd.local;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

public final class RasdBackupOperationRaceTest {
    public static void main(String[] args) throws Exception {
        final int workers = 32;
        final int rounds = 200;
        AtomicInteger acquired = new AtomicInteger();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        for (int round = 0; round < rounds; round++) {
            CountDownLatch ready = new CountDownLatch(workers);
            CountDownLatch start = new CountDownLatch(1);
            CountDownLatch done = new CountDownLatch(workers);
            AtomicInteger successful = new AtomicInteger();
            for (int i = 0; i < workers; i++) {
                Thread thread = new Thread(() -> {
                    ready.countDown();
                    try {
                        start.await();
                        try (RasdBackupOperation ignored = RasdBackupOperation.acquire()) {
                            successful.incrementAndGet();
                            Thread.yield();
                        }
                    } catch (IllegalStateException expected) {
                        // Exactly one contender may own the reservation.
                    } catch (Throwable t) {
                        failure.compareAndSet(null, t);
                    } finally {
                        done.countDown();
                    }
                });
                thread.start();
            }
            ready.await();
            start.countDown();
            done.await();
            if (successful.get() != 1) {
                throw new AssertionError("expected exactly one reservation, got " + successful.get());
            }
            acquired.incrementAndGet();
        }
        if (failure.get() != null) throw new AssertionError(failure.get());
        System.out.println("PASS: " + acquired.get() + " reservation race rounds; no overlap observed");
    }
}
