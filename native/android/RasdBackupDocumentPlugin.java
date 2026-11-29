package app.lovable.rasd.local;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.provider.DocumentsContract;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/** Explicit encrypted export and optional local periodic scheduling.
 * Never requests broad storage permissions or claims remote sync; the
 * user-selected SAF tree is the only destination and selection alone writes nothing. */
@CapacitorPlugin(name = "RasdBackupDocument")
public class RasdBackupDocumentPlugin extends Plugin {
    private static final int MAX_BYTES = 32 * 1024 * 1024;
    private final AtomicBoolean busy = new AtomicBoolean(false);

    static final String FOLDER_PREFS = "rasd_backup_folder_v1";
    static final String FOLDER_URI = "tree_uri";
    private static final int TREE_FLAGS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private SharedPreferences folderPrefs() {
        return folderPrefs(getContext());
    }

    private static SharedPreferences folderPrefs(Context context) {
        return context.getSharedPreferences(FOLDER_PREFS, Context.MODE_PRIVATE);
    }

    static SharedPreferences.Editor resetPeriodicState(SharedPreferences.Editor editor) {
        return editor.remove(RasdPeriodicBackupState.CONSENT_TREE)
                .remove(RasdPeriodicBackupState.INTERVAL)
                .remove(RasdPeriodicBackupState.LAST_ATTEMPT)
                .remove(RasdPeriodicBackupState.LAST_VERIFIED);
    }

    private Uri savedTree() {
        return savedTree(getContext());
    }

    static Uri savedTree(Context context) {
        String value = folderPrefs(context).getString(FOLDER_URI, null);
        return value == null ? null : Uri.parse(value);
    }

    private boolean hasTreeGrant(Uri tree) {
        return hasTreeGrant(getContext(), tree);
    }

    static boolean hasTreeGrant(Context context, Uri tree) {
        if (tree == null || !"content".equals(tree.getScheme()) || !DocumentsContract.isTreeUri(tree)) return false;
        for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
            if (tree.equals(permission.getUri()) && permission.isReadPermission() && permission.isWritePermission()) return true;
        }
        return false;
    }

    private void releaseTree(Uri tree) {
        if (tree == null) return;
        ContentResolver resolver = getContext().getContentResolver();
        for (UriPermission permission : resolver.getPersistedUriPermissions()) {
            if (!tree.equals(permission.getUri())) continue;
            int flags = (permission.isReadPermission() ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0)
                | (permission.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0);
            if (flags != 0) resolver.releasePersistableUriPermission(tree, flags);
        }
    }

    private void folderResult(PluginCall call, String status) {
        JSObject response = new JSObject();
        response.put("status", status);
        call.resolve(response);
    }

    @PluginMethod
    public void folderStatus(PluginCall call) {
        try {
            Uri tree = savedTree();
            folderResult(call, tree == null ? "none" : hasTreeGrant(tree) ? "granted" : "revoked");
        } catch (Exception ignored) { call.reject("تعذر التحقق من إذن مجلد النسخ."); }
    }

    // Consent metadata and the actual persisted Android schedule are reported separately.
    private static JSObject periodicResult(Context context) {
        Uri tree = savedTree(context);
        boolean granted = hasTreeGrant(context, tree);
        RasdPeriodicBackupState state = RasdPeriodicBackupState.read(
                folderPrefs(context).getAll(), tree == null ? null : tree.toString());
        JSObject result = new JSObject();
        result.put("enabled", state.enabled && granted);
        result.put("interval", state.interval);
        result.put("folderGranted", granted);
        result.put("schedulerActive", RasdPeriodicBackupScheduler.isPeriodicScheduled(context));
        result.put("lastAttemptAt", state.lastAttemptAt == null ? org.json.JSONObject.NULL : state.lastAttemptAt);
        result.put("lastVerifiedAt", state.lastVerifiedAt == null ? org.json.JSONObject.NULL : state.lastVerifiedAt);
        return result;
    }

    @PluginMethod
    public void periodicStatus(PluginCall call) {
        try {
            // Force-stop can remove Android jobs even when consent is durable.
            // Restore registration only under the same reservation as folder
            // mutations, and only for the exact still-authorized tree.
            RasdBackupOperation reservation;
            try { reservation = RasdBackupOperation.acquire(); }
            catch (IllegalStateException occupied) {
                call.resolve(periodicResult(getContext()));
                return;
            }
            try (RasdBackupOperation held = reservation) {
                Uri tree = savedTree();
                SharedPreferences prefs = folderPrefs();
                RasdPeriodicBackupState state = RasdPeriodicBackupState.read(
                        prefs.getAll(), tree == null ? null : tree.toString());
                if (!hasTreeGrant(tree)) {
                    if (!resetPeriodicState(prefs.edit()).commit()) throw new IllegalStateException();
                    RasdPeriodicBackupScheduler.cancelAll(getContext());
                } else if (!state.enabled) {
                    RasdPeriodicBackupScheduler.cancelAll(getContext());
                } else if (!RasdPeriodicBackupScheduler.isPeriodicScheduled(getContext())) {
                    // A successful prior backup remains authoritative. The
                    // initial job rechecks due time before any provider write.
                    RasdPeriodicBackupScheduler.schedule(getContext(), state.interval);
                }
                call.resolve(periodicResult(getContext()));
            }
        } catch (Exception ignored) { call.reject("تعذر قراءة إعدادات النسخ الدوري."); }
    }

    @PluginMethod
    public void configurePeriodic(PluginCall call) {
        // Only explicit booleans and supported intervals; no default opt-in.
        Object enabled = call.getData().opt("enabled");
        Object interval = call.getData().opt("interval");
        if (!(enabled instanceof Boolean) ||
                !("daily".equals(interval) || "weekly".equals(interval))) {
            call.reject("إعدادات النسخ الدوري غير صالحة."); return;
        }
        if (!busy.compareAndSet(false, true)) { call.reject("توجد عملية نسخ أخرى قيد التنفيذ."); return; }
        // Disabling only changes consent metadata and cancels jobs. Do it even
        // if a worker currently owns the snapshot reservation; its cancellation
        // checkpoint observes the cleared consent before continuing its write.
        if (!(Boolean) enabled) {
            try {
                if (!resetPeriodicState(folderPrefs().edit()).commit()) throw new IllegalStateException();
                // Clear consent first so onStopJob cannot request a retry.
                RasdPeriodicBackupScheduler.cancelAll(getContext());
                call.resolve(periodicResult(getContext()));
            } catch (Exception ignored) {
                call.reject("لم يكتمل إيقاف النسخ الدوري؛ أعد المحاولة.");
            } finally { busy.set(false); }
            return;
        }
        try (RasdBackupOperation reservation = RasdBackupOperation.acquire()) {
            SharedPreferences prefs = folderPrefs();
            Uri tree = savedTree();
            if ((Boolean) enabled) {
                if (!hasTreeGrant(tree)) throw new IllegalStateException();
                RasdPeriodicBackupState old = RasdPeriodicBackupState.read(prefs.getAll(), tree.toString());
                SharedPreferences.Editor editor = prefs.edit();
                if (!old.enabled) resetPeriodicState(editor);
                // Changing frequency preserves verified history for this exact tree.
                if (!editor.putString(RasdPeriodicBackupState.CONSENT_TREE, tree.toString())
                        .putString(RasdPeriodicBackupState.INTERVAL, (String) interval).commit())
                    throw new IllegalStateException();
                if (!hasTreeGrant(tree)) {
                    if (!resetPeriodicState(prefs.edit()).commit()) throw new IllegalStateException();
                    RasdPeriodicBackupScheduler.cancelAll(getContext());
                    throw new IllegalStateException();
                }
                if (!RasdPeriodicBackupScheduler.schedule(getContext(), (String) interval)) {
                    // If changing an already-active schedule failed, restore its
                    // previous interval and verified timestamps before retrying it.
                    if (old.enabled) {
                        SharedPreferences.Editor rollback = prefs.edit()
                                .putString(RasdPeriodicBackupState.CONSENT_TREE, tree.toString())
                                .putString(RasdPeriodicBackupState.INTERVAL, old.interval);
                        if (old.lastAttemptAt == null) rollback.remove(RasdPeriodicBackupState.LAST_ATTEMPT);
                        else rollback.putLong(RasdPeriodicBackupState.LAST_ATTEMPT, old.lastAttemptAt);
                        if (old.lastVerifiedAt == null) rollback.remove(RasdPeriodicBackupState.LAST_VERIFIED);
                        else rollback.putLong(RasdPeriodicBackupState.LAST_VERIFIED, old.lastVerifiedAt);
                        if (!rollback.commit()) throw new IllegalStateException();
                    }
                    // A first opt-in remains saved but visibly inactive so the
                    // user can retry; no backup is claimed until a job is registered.
                    RasdPeriodicBackupScheduler.cancelAll(getContext());
                    if (old.enabled) RasdPeriodicBackupScheduler.schedule(getContext(), old.interval);
                }
            } else {
                if (!resetPeriodicState(prefs.edit()).commit()) throw new IllegalStateException();
                // Cancel again after the consent write so an onStopJob callback
                // cannot leave a persisted retry behind.
                RasdPeriodicBackupScheduler.cancelAll(getContext());
            }
            call.resolve(periodicResult(getContext()));
        } catch (Exception ignored) { call.reject("لم يكتمل حفظ إعدادات النسخ الدوري."); }
        finally { busy.set(false); }
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        if (!busy.compareAndSet(false, true)) { call.reject("توجد عملية نسخ أخرى قيد التنفيذ."); return; }
        try {
            // Replacement requires explicit removal of the old grant first.
            if (savedTree() != null) throw new IllegalStateException();
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(TREE_FLAGS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startActivityForResult(call, intent, "folderSelected");
        } catch (Exception ignored) {
            busy.set(false);
            call.reject("تعذر اختيار المجلد. ألغِ المجلد السابق أولًا إن وجد.");
        }
    }

    @ActivityCallback
    private void folderSelected(PluginCall call, ActivityResult result) {
        if (call == null) { busy.set(false); return; }
        Uri tree = null;
        boolean acquired = false;
        RasdBackupOperation reservation = null;
        try {
            if (result.getResultCode() == Activity.RESULT_CANCELED) { folderResult(call, "cancelled"); return; }
            reservation = RasdBackupOperation.acquire();
            Intent intent = result.getData();
            tree = intent == null ? null : intent.getData();
            if (result.getResultCode() != Activity.RESULT_OK || tree == null
                || !"content".equals(tree.getScheme()) || !DocumentsContract.isTreeUri(tree)
                || (intent.getFlags() & TREE_FLAGS) != TREE_FLAGS || savedTree() != null)
                throw new IllegalStateException();
            // Track only the grant obtained through this explicit picker.
            getContext().getContentResolver().takePersistableUriPermission(tree, TREE_FLAGS);
            acquired = true;
            if (!hasTreeGrant(tree) || !resetPeriodicState(folderPrefs().edit()).putString(FOLDER_URI, tree.toString()).commit())
                throw new IllegalStateException();
            RasdPeriodicBackupScheduler.cancelAll(getContext());
            folderResult(call, "granted");
        } catch (Exception ignored) {
            if (acquired) {
                try { releaseTree(tree); } catch (Exception releaseError) {
                    // Preserve the URI for a later explicit cleanup attempt.
                    if (tree != null) resetPeriodicState(folderPrefs().edit()).putString(FOLDER_URI, tree.toString()).commit();
                }
            }
            call.reject("لم يثبت Android إذن القراءة والكتابة الدائم للمجلد.");
        } finally {
            if (reservation != null) reservation.close();
            busy.set(false);
        }
    }

    @PluginMethod
    public void clearFolder(PluginCall call) {
        if (!busy.compareAndSet(false, true)) { call.reject("توجد عملية نسخ أخرى قيد التنفيذ."); return; }
        try {
            // Revoke consent before stopping jobs so their onStopJob callback
            // cannot request a retry. If another export owns the lock, the
            // folder grant remains and the user can retry this removal.
            if (!resetPeriodicState(folderPrefs().edit()).commit()) throw new IllegalStateException();
            RasdPeriodicBackupScheduler.cancelAll(getContext());
            try (RasdBackupOperation reservation = RasdBackupOperation.acquire()) {
                releaseTree(savedTree());
                if (!folderPrefs().edit().remove(FOLDER_URI).commit()) throw new IllegalStateException();
                RasdPeriodicBackupScheduler.cancelAll(getContext());
            }
            folderResult(call, "none");
        } catch (Exception ignored) { call.reject("أُوقفت الموافقة الدورية؛ لم يكتمل إلغاء إذن المجلد، أعد المحاولة."); }
        finally { busy.set(false); }
    }

    private static void exactKeys(JSONObject obj, String... keys) throws Exception {
        if (obj.length() != keys.length) throw new IllegalArgumentException();
        for (String key : keys) if (!obj.has(key) || obj.isNull(key)) throw new IllegalArgumentException();
    }

    private static void encryptedPart(JSONObject obj) throws Exception {
        exactKeys(obj, "iv", "data");
        if (!(obj.get("iv") instanceof String) || !(obj.get("data") instanceof String)
            || !obj.getString("iv").matches("[A-Za-z0-9_-]{16}")
            || !obj.getString("data").matches("[A-Za-z0-9_-]+")) throw new IllegalArgumentException();
    }

    private static void validateCommittedEnvelope(byte[] bytes) throws Exception {
        JSONObject obj = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
        exactKeys(obj, "format", "version", "createdAt", "password", "recovery", "vault");
        if (!"rasd-android-local-v1".equals(obj.getString("format")) || obj.getInt("version") != 1)
            throw new IllegalArgumentException();
        JSONObject password = obj.getJSONObject("password");
        exactKeys(password, "salt", "iterations", "wrappedKey");
        if (!(obj.get("createdAt") instanceof String) || !(password.get("salt") instanceof String)
            || !password.getString("salt").matches("[A-Za-z0-9_-]{22}") || password.getInt("iterations") != 600000)
            throw new IllegalArgumentException();
        encryptedPart(password.getJSONObject("wrappedKey"));
        encryptedPart(obj.getJSONObject("recovery"));
        encryptedPart(obj.getJSONObject("vault"));
    }

    /** Explicit one-shot write to the already chosen tree. No JS payload,
     * keys, or ledger data cross the bridge. No schedule is enabled here.
     */
    @PluginMethod
    public void saveToFolder(PluginCall call) {
        if (!busy.compareAndSet(false, true)) { call.reject("توجد عملية نسخ أخرى قيد التنفيذ."); return; }
        new Thread(() -> {
            try (RasdBackupOperation reservation = RasdBackupOperation.acquire()) {
                int bytes = writeCommittedToFolder(getContext());
                JSObject response = new JSObject();
                response.put("status", "verified");
                response.put("bytes", bytes);
                call.resolve(response);
            } catch (Exception ignored) {
                call.reject("لم يكتمل حفظ النسخة في المجلد أو التحقق منها. لا تعتمد الملف الناتج؛ الخزنة الأصلية لم تتغير.");
            } finally { busy.set(false); }
        }, "rasd-folder-export").start();
    }

    // Shared native writer, deliberately independent of PluginCall and WebView.
    // Callers must own the backup operation reservation for the entire write.
    interface BackupCancellation { boolean cancelled(); }

    private static void checkNotCancelled(BackupCancellation cancellation) throws Exception {
        if (Thread.currentThread().isInterrupted() || (cancellation != null && cancellation.cancelled()))
            throw new InterruptedException("Backup operation cancelled");
    }

    static int writeCommittedToFolder(Context context) throws Exception {
        return writeCommittedToFolder(context, () -> false);
    }

    static int writeCommittedToFolder(Context context, BackupCancellation cancellation) throws Exception {
        checkNotCancelled(cancellation);
        Uri tree = savedTree(context);
        if (!hasTreeGrant(context, tree)) throw new IllegalStateException();
        byte[] expected = RasdAtomicVaultPlugin.committedBackupSnapshot(context, MAX_BYTES);
        validateCommittedEnvelope(expected);
        checkNotCancelled(cancellation);
        if (!tree.equals(savedTree(context)) || !hasTreeGrant(context, tree)) throw new IllegalStateException();
        ContentResolver resolver = context.getContentResolver();
        Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String name = "rasd-folder-" + UUID.randomUUID() + ".rasd";
        Uri document = DocumentsContract.createDocument(resolver, parent, "application/octet-stream", name);
        if (document == null || !"content".equals(document.getScheme())
            || !tree.getAuthority().equals(document.getAuthority())) throw new IllegalStateException();
        checkNotCancelled(cancellation);
        if (!tree.equals(savedTree(context)) || !hasTreeGrant(context, tree)) throw new IllegalStateException();
        writeAndVerify(resolver, document, expected, cancellation);
        checkNotCancelled(cancellation);
        if (!tree.equals(savedTree(context)) || !hasTreeGrant(context, tree)) throw new IllegalStateException();
        return expected.length;
    }

    private static void writeAndVerify(ContentResolver resolver, Uri uri, byte[] expected) throws Exception {
        writeAndVerify(resolver, uri, expected, () -> false);
    }

    private static void writeAndVerify(ContentResolver resolver, Uri uri, byte[] expected,
            BackupCancellation cancellation) throws Exception {
        try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
            if (out == null) throw new IllegalStateException();
            for (int offset = 0; offset < expected.length; offset += 8192) {
                checkNotCancelled(cancellation);
                int length = Math.min(8192, expected.length - offset);
                out.write(expected, offset, length);
            }
            checkNotCancelled(cancellation);
            out.flush();
        }
        checkNotCancelled(cancellation);
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        long count = 0;
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) throw new IllegalStateException();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) != -1) {
                checkNotCancelled(cancellation);
                count += read;
                if (count > expected.length) throw new IllegalStateException();
                digest.update(buffer, 0, read);
            }
        }
        checkNotCancelled(cancellation);
        if (count != expected.length || !MessageDigest.isEqual(digest.digest(),
            MessageDigest.getInstance("SHA-256").digest(expected))) throw new IllegalStateException();
    }

    private byte[] envelope(PluginCall call) throws Exception {
        String raw = call.getString("data");
        if (raw == null || raw.length() > MAX_BYTES) throw new IllegalArgumentException();
        JSONObject obj = new JSONObject(raw);
        if (!"rasd-android-local-v1".equals(obj.getString("format")) || obj.getInt("version") != 1)
            throw new IllegalArgumentException();
        obj.getJSONObject("password").getJSONObject("wrappedKey").getString("data");
        obj.getJSONObject("recovery").getString("data");
        obj.getJSONObject("vault").getString("data");
        byte[] bytes = raw.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) throw new IllegalArgumentException();
        return bytes;
    }

    @PluginMethod
    public void save(PluginCall call) {
        if (!busy.compareAndSet(false, true)) {
            call.reject("توجد عملية تصدير أخرى قيد التنفيذ."); return;
        }
        try {
            envelope(call);
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/octet-stream");
            intent.putExtra(Intent.EXTRA_TITLE, "rasd-backup-" + UUID.randomUUID() + ".rasd");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(call, intent, "documentSelected");
        } catch (Exception ignored) {
            busy.set(false);
            call.reject("تعذر فتح منتقي مستندات Android.");
        }
    }

    @ActivityCallback
    private void documentSelected(PluginCall call, ActivityResult result) {
        if (call == null) { busy.set(false); return; }
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            busy.set(false);
            JSObject response = new JSObject();
            response.put("status", "cancelled");
            call.resolve(response);
            return;
        }
        Intent intent = result.getData();
        Uri uri = intent == null ? null : intent.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            busy.set(false);
            call.reject("لم يرجع منتقي الملفات مستندًا صالحًا."); return;
        }
        new Thread(() -> {
            try (RasdBackupOperation reservation = RasdBackupOperation.acquire()) {
                byte[] expected = envelope(call);
                ContentResolver resolver = getContext().getContentResolver();
                writeAndVerify(resolver, uri, expected);
                JSObject response = new JSObject();
                response.put("status", "verified");
                response.put("bytes", expected.length);
                call.resolve(response);
            } catch (Exception ignored) {
                // Never remove a provider document automatically. It may
                // contain a partial copy; the original vault remains untouched.
                call.reject("لم يكتمل التحقق من النسخة المكتوبة. لا تعتمد الملف الناتج؛ الخزنة الأصلية لم تتغير.");
            } finally { busy.set(false); }
        }, "rasd-document-export").start();
    }
}
