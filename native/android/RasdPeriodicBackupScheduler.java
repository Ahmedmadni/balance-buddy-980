package app.lovable.rasd.local;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

/** Best-effort, local-only Android JobScheduler integration. No network constraint,
 * persisted jobs survive reboot; timing is controlled by Android and is not exact.
 */
final class RasdPeriodicBackupScheduler {
    private static final String PREFS = "rasd_periodic_scheduler_v1";
    private static final String REGISTERED = "periodic_registered";

    static boolean schedule(Context context, String interval) {
        final long period;
        final long flex;
        try {
            period = RasdPeriodicBackupSchedule.periodMillis(interval);
            flex = RasdPeriodicBackupSchedule.flexMillis(interval);
        } catch (IllegalArgumentException invalid) { return false; }
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return false;
        ComponentName service = new ComponentName(context, RasdPeriodicBackupJobService.class);
        JobInfo.Builder periodic = new JobInfo.Builder(RasdPeriodicBackupSchedule.PERIODIC_JOB_ID, service)
                .setPersisted(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_NONE);
        if (Build.VERSION.SDK_INT >= 24) periodic.setPeriodic(period, flex);
        else periodic.setPeriodic(period);
        if (scheduler.schedule(periodic.build()) != JobScheduler.RESULT_SUCCESS) {
            cancelAll(context);
            return false;
        }
        JobInfo initial = new JobInfo.Builder(RasdPeriodicBackupSchedule.INITIAL_JOB_ID, service)
                .setPersisted(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_NONE)
                .setMinimumLatency(10_000L)
                .setOverrideDeadline(5 * 60_000L)
                .build();
        if (scheduler.schedule(initial) != JobScheduler.RESULT_SUCCESS) {
            cancelAll(context);
            return false;
        }
        if (!context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putBoolean(REGISTERED, true).commit()) {
            cancelAll(context);
            return false;
        }
        return isPeriodicScheduled(context);
    }

    static boolean scheduleRetry(Context context, long delayMillis) {
        if (delayMillis < 1L) delayMillis = 1L;
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return false;
        JobInfo retry = new JobInfo.Builder(RasdPeriodicBackupSchedule.RETRY_JOB_ID,
                new ComponentName(context, RasdPeriodicBackupJobService.class))
                .setPersisted(true)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_NONE)
                .setMinimumLatency(delayMillis)
                .setOverrideDeadline(delayMillis + 30 * 60_000L)
                .build();
        return scheduler.schedule(retry) == JobScheduler.RESULT_SUCCESS;
    }

    static void cancelRetry(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler != null) scheduler.cancel(RasdPeriodicBackupSchedule.RETRY_JOB_ID);
    }

    static void cancelAll(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler != null) {
            scheduler.cancel(RasdPeriodicBackupSchedule.PERIODIC_JOB_ID);
            scheduler.cancel(RasdPeriodicBackupSchedule.INITIAL_JOB_ID);
            scheduler.cancel(RasdPeriodicBackupSchedule.RETRY_JOB_ID);
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putBoolean(REGISTERED, false).commit();
    }

    static boolean isPeriodicScheduled(Context context) {
        JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) return false;
        if (Build.VERSION.SDK_INT >= 24)
            return scheduler.getPendingJob(RasdPeriodicBackupSchedule.PERIODIC_JOB_ID) != null;
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(REGISTERED, false);
    }

    private RasdPeriodicBackupScheduler() {}
}
