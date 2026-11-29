package app.lovable.rasd.local;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import java.util.concurrent.atomic.AtomicBoolean;

/** Runs encrypted, committed snapshots only after explicit folder consent.
 * The job never needs a WebView, JS payload, password, or decrypted ledger.
 */
public final class RasdPeriodicBackupJobService extends JobService {
    private static final String FOLDER_PREFS = "rasd_backup_folder_v1";
    private static final String FOLDER_URI = "tree_uri";
    private static final String CONSENT_TREE = RasdPeriodicBackupState.CONSENT_TREE;
    private static final String INTERVAL = RasdPeriodicBackupState.INTERVAL;
    private static final String LAST_ATTEMPT = RasdPeriodicBackupState.LAST_ATTEMPT;
    private static final String LAST_VERIFIED = RasdPeriodicBackupState.LAST_VERIFIED;

    private final AtomicBoolean active = new AtomicBoolean(false);
    private volatile Thread worker;
    private volatile AtomicBoolean cancelled;

    @Override
    public boolean onStartJob(JobParameters params) {
        if (!active.compareAndSet(false, true)) {
            // A prior job is still unwinding after an OS stop; keep one bounded
            // retry only while the user's exact folder consent remains valid.
            Uri tree = savedTree(this);
            if (isStillAuthorized(this, tree))
                RasdPeriodicBackupScheduler.scheduleRetry(getApplicationContext(), 60_000L);
            return false;
        }
        AtomicBoolean token = new AtomicBoolean(false);
        cancelled = token;
        Thread thread = new Thread(() -> runBackup(params, token), "rasd-periodic-backup");
        worker = thread;
        try {
            thread.start();
            return true;
        } catch (RuntimeException failure) {
            worker = null;
            cancelled = null;
            active.set(false);
            return false;
        }
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        AtomicBoolean token = cancelled;
        if (token != null) token.set(true);
        Thread thread = worker;
        if (thread != null) thread.interrupt();
        // Android may retry a system-stopped job; an explicit user disable
        // clears consent and cancels all three job IDs.
        Uri tree = savedTree(this);
        return isStillAuthorized(this, tree);
    }

    static Uri savedTree(Context context) {
        String value = context.getSharedPreferences(FOLDER_PREFS, Context.MODE_PRIVATE)
                .getString(FOLDER_URI, null);
        return value == null ? null : Uri.parse(value);
    }

    static boolean isStillAuthorized(Context context, Uri tree) {
        if (!RasdBackupDocumentPlugin.hasTreeGrant(context, tree)) return false;
        RasdPeriodicBackupState state = RasdPeriodicBackupState.read(
                context.getSharedPreferences(FOLDER_PREFS, Context.MODE_PRIVATE).getAll(),
                tree == null ? null : tree.toString());
        return state.enabled;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(FOLDER_PREFS, Context.MODE_PRIVATE);
    }

    private static boolean clearConsent(Context context) {
        return prefs(context).edit().remove(CONSENT_TREE).remove(INTERVAL)
                .remove(LAST_ATTEMPT).remove(LAST_VERIFIED).commit();
    }

    private void runBackup(JobParameters params, AtomicBoolean token) {
        Context context = getApplicationContext();
        boolean retry = false;
        long retryDelay = RasdPeriodicBackupSchedule.RETRY_DELAY;
        try (RasdBackupOperation reservation = RasdBackupOperation.acquire()) {
            if (token.get()) return;
            Uri tree = savedTree(context);
            if (!RasdBackupDocumentPlugin.hasTreeGrant(context, tree)) {
                clearConsent(context);
                RasdPeriodicBackupScheduler.cancelAll(context);
                return;
            }
            SharedPreferences statePrefs = prefs(context);
            RasdPeriodicBackupState state = RasdPeriodicBackupState.read(
                    statePrefs.getAll(), tree.toString());
            if (!state.enabled) {
                clearConsent(context);
                RasdPeriodicBackupScheduler.cancelAll(context);
                return;
            }

            long now = System.currentTimeMillis();
            RasdPeriodicBackupPolicy.Decision decision = state.decision(true, now);
            if (decision == RasdPeriodicBackupPolicy.Decision.INVALID_CLOCK) {
                clearConsent(context);
                RasdPeriodicBackupScheduler.cancelAll(context);
                return;
            }
            if (decision == RasdPeriodicBackupPolicy.Decision.DISABLED ||
                    decision == RasdPeriodicBackupPolicy.Decision.NO_DESTINATION) {
                clearConsent(context);
                RasdPeriodicBackupScheduler.cancelAll(context);
                return;
            }
            if (decision == RasdPeriodicBackupPolicy.Decision.NOT_DUE) return;
            if (decision == RasdPeriodicBackupPolicy.Decision.RETRY_LATER) {
                if (state.lastAttemptAt != null) {
                    retryDelay = Math.max(1L, RasdPeriodicBackupSchedule.RETRY_DELAY
                            - (now - state.lastAttemptAt));
                }
                retry = true;
                return;
            }
            if (token.get() || !isStillAuthorized(context, tree)) return;
            if (!statePrefs.edit().putLong(LAST_ATTEMPT, now).commit())
                throw new IllegalStateException("Unable to persist backup attempt");

            final Uri selectedTree = tree;
            int bytes = RasdBackupDocumentPlugin.writeCommittedToFolder(context,
                    () -> token.get() || !isStillAuthorized(context, selectedTree));
            if (bytes <= 0 || token.get() || !isStillAuthorized(context, tree))
                throw new IllegalStateException("Periodic backup authorization changed");
            if (!statePrefs.edit().putLong(LAST_VERIFIED, System.currentTimeMillis()).commit())
                throw new IllegalStateException("Unable to persist verified backup");
            RasdPeriodicBackupScheduler.cancelRetry(context);
        } catch (Exception failure) {
            Uri tree = savedTree(context);
            if (!token.get() && isStillAuthorized(context, tree)) {
                // Record a failed attempt even when the shared reservation was busy.
                prefs(context).edit().putLong(LAST_ATTEMPT, System.currentTimeMillis()).commit();
                retry = true;
            }
        } finally {
            if (retry && !token.get() && isStillAuthorized(context, savedTree(context)))
                RasdPeriodicBackupScheduler.scheduleRetry(context, retryDelay);
            worker = null;
            cancelled = null;
            active.set(false);
            // onStopJob owns rescheduling after Android explicitly stops this job.
            if (!token.get()) jobFinished(params, false);
        }
    }
}
