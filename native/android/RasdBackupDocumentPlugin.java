package app.lovable.rasd.local;

import android.app.Activity;
import android.content.ContentResolver;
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

/** Explicit user-selected export; never requests broad storage permissions,
 * persists URI grants, or claims remote sync. Only encrypted envelopes leave. */
@CapacitorPlugin(name = "RasdBackupDocument")
public class RasdBackupDocumentPlugin extends Plugin {
    private static final int MAX_BYTES = 32 * 1024 * 1024;
    private final AtomicBoolean busy = new AtomicBoolean(false);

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
            try {
                byte[] expected = envelope(call);
                ContentResolver resolver = getContext().getContentResolver();
                try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
                    if (out == null) throw new IllegalStateException();
                    out.write(expected);
                    out.flush();
                }
                // Reopen only after close. Reject short, changed or oversized
                // content without loading a second full envelope in memory.
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long count = 0;
                try (InputStream in = resolver.openInputStream(uri)) {
                    if (in == null) throw new IllegalStateException();
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        count += read;
                        if (count > expected.length) throw new IllegalStateException();
                        digest.update(buffer, 0, read);
                    }
                }
                if (count != expected.length || !MessageDigest.isEqual(digest.digest(),
                    MessageDigest.getInstance("SHA-256").digest(expected))) throw new IllegalStateException();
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
