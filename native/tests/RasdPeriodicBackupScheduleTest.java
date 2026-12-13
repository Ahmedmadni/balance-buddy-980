package app.lovable.rasd.local;

public final class RasdPeriodicBackupScheduleTest {
    private static void expect(boolean value) {
        if (!value) throw new AssertionError("Invalid Android backup schedule");
    }
    public static void main(String[] args) {
        expect(RasdPeriodicBackupSchedule.periodMillis("daily") == 86_400_000L);
        expect(RasdPeriodicBackupSchedule.periodMillis("weekly") == 604_800_000L);
        expect(RasdPeriodicBackupSchedule.flexMillis("daily") == 3_600_000L);
        expect(RasdPeriodicBackupSchedule.flexMillis("weekly") == 86_400_000L);
        expect(RasdPeriodicBackupSchedule.PERIODIC_JOB_ID != RasdPeriodicBackupSchedule.INITIAL_JOB_ID);
        expect(RasdPeriodicBackupSchedule.PERIODIC_JOB_ID != RasdPeriodicBackupSchedule.RETRY_JOB_ID);
        expect(RasdPeriodicBackupSchedule.INITIAL_JOB_ID != RasdPeriodicBackupSchedule.RETRY_JOB_ID);
        expect(RasdPeriodicBackupSchedule.RETRY_DELAY == 3_600_000L);
        boolean rejected = false;
        try { RasdPeriodicBackupSchedule.periodMillis("hourly"); }
        catch (IllegalArgumentException expected) { rejected = true; }
        expect(rejected);
        for (String invalid : new String[] { null, "", "hourly" }) {
            rejected = false;
            try { RasdPeriodicBackupSchedule.flexMillis(invalid); }
            catch (IllegalArgumentException expected) { rejected = true; }
            expect(rejected);
        }
        System.out.println("PASS: Android daily/weekly persisted schedule specification 12/12");
    }
}
