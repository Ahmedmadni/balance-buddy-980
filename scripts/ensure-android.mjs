/**
 * Prepare a reproducible Android shell and ensure the Google OAuth callback
 * is registered in the real manifest (not only in web/router configuration).
 * Called by android:sync and android:sync:prod.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const localOnly = process.env.CAP_LOCAL_ONLY === "1";
const nativePackage = localOnly ? "app.lovable.rasd.local" : "app.lovable.rasd";
const manifestPath = "android/app/src/main/AndroidManifest.xml";
const stringsPath = "android/app/src/main/res/values/strings.xml";
const scheme = nativePackage;
const webDir = "dist/client";
// TanStack Start is SSR and emits no static index.html. Capacitor requires one
// to generate/sync the shell even though the Android production app uses server.url.
mkdirSync(webDir, { recursive: true });
if (!existsSync(webDir + "/index.html")) {
  writeFileSync(webDir + "/index.html", `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>رصد</title></head><body style="font-family:system-ui;text-align:center;padding:3rem"><h2>رصد</h2><p>يتطلب فتح البرنامج الاتصال بالإنترنت.</p></body></html>`);
}

// When the hosted app cannot load, Capacitor may show this *local* page.
// No native plugins are used by errorPath; this is not offline ledger support.
const hostedUrl = new URL("/auth", process.env.CAP_SERVER_URL || "https://balance-buddy-980.lovable.app").href;
if (!hostedUrl.startsWith("https://")) throw new Error("Offline retry target must be HTTPS");
writeFileSync(webDir + "/offline.html", `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>رصد — تعذر الاتصال</title>
<style>
:root { color-scheme: light dark; } * { box-sizing: border-box; }
body { margin:0; min-height:100dvh; background:#111827; color:#f8fafc; font: 16px system-ui, sans-serif;
  display:grid; place-items:center; padding:24px; text-align:center; }
main { max-width:410px; background:#1f2937; border:1px solid #475569; border-radius:20px; padding:30px 22px; }
h1 { font-size:24px; margin:0 0 12px; } p { line-height:1.8; color:#cbd5e1; margin:0 0 16px; }
button { min-height:48px; border:0; border-radius:12px; padding:12px 25px; font:inherit; background:#38bdf8; color:#082f49; font-weight:700; }
small { display:block; margin-top:18px; color:#94a3b8; line-height:1.7; }
</style>
</head>
<body><main role="main">
<h1>تعذر الاتصال برصد</h1>
<p>البرنامج يتطلب الإنترنت لعرض بياناتك وتسجيل العمليات. تحقق من الشبكة ثم حاول مجددا.</p>
<button id="retry" type="button">إعادة المحاولة</button>
<small>لم يتم إنشاء عمليات مالية دون اتصال، ولن نحفظ إدخالات غير مؤكدة.</small>
</main>
<script>
document.getElementById("retry").addEventListener("click",function(){
  location.replace(${JSON.stringify(hostedUrl)});
});
</script></body></html>`);

if (!existsSync(manifestPath)) {
  const added = spawnSync("npx", ["cap", "add", "android"], { stdio: "inherit", shell: process.platform === "win32" });
  if (added.status !== 0) throw new Error("Capacitor Android platform generation failed");
}
if (!existsSync(manifestPath)) throw new Error("AndroidManifest.xml was not generated");
let manifest = readFileSync(manifestPath, "utf8");
if (!localOnly && !manifest.includes('android:scheme="' + scheme + '"')) {
  const filter = [
    '            <intent-filter>',
    '                <action android:name="android.intent.action.VIEW" />',
    '                <category android:name="android.intent.category.DEFAULT" />',
    '                <category android:name="android.intent.category.BROWSABLE" />',
    '                <data android:scheme="' + scheme + '" android:host="auth" android:path="/callback" />',
    '            </intent-filter>',
  ].join("\n");
  const activity = /<activity\b[^>]*>/;
  if (!activity.test(manifest)) throw new Error("MainActivity tag not found in AndroidManifest.xml");
  manifest = manifest.replace(activity, (match) => match + "\n" + filter);
  writeFileSync(manifestPath, manifest);
}
if (existsSync(stringsPath)) {
  let xml = readFileSync(stringsPath, "utf8");
  xml = xml.replace(/<string name="custom_url_scheme">[^<]*<\/string>/, '<string name="custom_url_scheme">' + scheme + '</string>');
  writeFileSync(stringsPath, xml);
}
if (!localOnly) console.log("Android OAuth deep link installed:", scheme + "://auth/callback");
else console.log("Rasd local-only Android mode: no OAuth link or remote hosted entry");

// Native privacy protection for Android's recent-apps snapshot. Keep screenshots
// available while the user is actively viewing their own financial reports.
const javaPackagePath = nativePackage.replaceAll(".", "/");
const activityJava = "android/app/src/main/java/" + javaPackagePath + "/MainActivity.java";
if (!existsSync(activityJava)) {
  throw new Error("MainActivity.java not found; verify Capacitor package layout before release");
}
let activitySource = readFileSync(activityJava, "utf8");
if (!activitySource.includes("FLAG_SECURE")) {
  if (!activitySource.includes("import com.getcapacitor.BridgeActivity;")) {
    throw new Error("Unexpected MainActivity.java: cannot add privacy lifecycle handlers");
  }
  activitySource = activitySource.replace(
    "import com.getcapacitor.BridgeActivity;",
    "import com.getcapacitor.BridgeActivity;\nimport android.view.WindowManager;"
  );
  const opening = /public class MainActivity extends BridgeActivity\s*\{/;
  if (!opening.test(activitySource)) throw new Error("MainActivity class not found for privacy hardening");
  activitySource = activitySource.replace(opening, (match) => match + `
    // Prevent Android's Recents thumbnail from exposing finance data.
    @Override
    public void onPause() {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        super.onPause();
    }

    // Allow screenshots while the owner is actively using the application.
    @Override
    public void onResume() {
        super.onResume();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
`);
  writeFileSync(activityJava, activitySource);
}

// Capture only the original cloud backup attributes before applying
// stricter local-only rules. This lets a later hosted build restore them.
const localManifestStatePath = "android/.rasd-local-manifest-state.json";
if (localOnly && !existsSync(localManifestStatePath)) {
  const applicationTag = manifest.match(/<application\b[^>]*>/)?.[0];
  if (!applicationTag) throw new Error("Android application element missing");
  const original = {};
  for (const name of ["allowBackup", "fullBackupContent", "dataExtractionRules"]) {
    const match = applicationTag.match(new RegExp('android:' + name + '\\s*=\\s*"([^"]*)"'));
    original[name] = match ? match[1] : null;
  }
  writeFileSync(localManifestStatePath, JSON.stringify(original));
}

// Local financial data and recovery codes must never enter screenshots or
// Recents snapshots, including the transition before onPause. Keep the
// existing screenshot policy unchanged for the legacy hosted application.
if (localOnly) {
  activitySource = readFileSync(activityJava, "utf8");
  activitySource = activitySource.replace(
    "getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);",
    "getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);"
  );
  if (!activitySource.includes("import android.os.Bundle;")) {
    activitySource = activitySource.replace("import com.getcapacitor.BridgeActivity;",
      "import com.getcapacitor.BridgeActivity;\nimport android.os.Bundle;");
  }
  if (!activitySource.includes("// Rasd local secure window")) {
    const create = /public void onCreate\(Bundle savedInstanceState\)\s*\{/;
    const secure = "\n        // Rasd local secure window\n        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);";
    if (create.test(activitySource)) {
      activitySource = activitySource.replace(create, match => match + secure);
    } else {
      // The printer registration below generates onCreate on a fresh shell.
      // Install the flag there after registration is generated.
    }
  }
  writeFileSync(activityJava, activitySource);
}

const printerJavaPath = "android/app/src/main/java/" + javaPackagePath + "/RasdPrintPlugin.java";
const printerJavaSource = `package ${nativePackage};

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Opens the Android system printing UI (including Save as PDF). */
@CapacitorPlugin(name = "RasdPrinter")
public class RasdPrintPlugin extends Plugin {
    @PluginMethod
    public void printPage(PluginCall call) {
        String requestedName = call.getString("name");
        final String jobName = requestedName == null || requestedName.isEmpty() ? "Rasd Report" : requestedName;
        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                if (webView == null) {
                    call.reject("Print WebView is unavailable");
                    return;
                }
                PrintManager manager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                if (manager == null) {
                    call.reject("Android PrintManager is unavailable");
                    return;
                }
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
                manager.print(jobName, adapter, new PrintAttributes.Builder().build());
                call.resolve();
            } catch (Exception e) {
                call.reject("Unable to open Android print dialog", e);
            }
        });
    }
}
`;
if (!existsSync(printerJavaPath) || readFileSync(printerJavaPath, "utf8") !== printerJavaSource) {
  writeFileSync(printerJavaPath, printerJavaSource);
}
activitySource = readFileSync(activityJava, "utf8");
if (!activitySource.includes("registerPlugin(RasdPrintPlugin.class)")) {
  if (!activitySource.includes("import android.os.Bundle;")) {
    activitySource = activitySource.replace(
      "import com.getcapacitor.BridgeActivity;",
      "import com.getcapacitor.BridgeActivity;\nimport android.os.Bundle;"
    );
  }
  const mainClass = /public class MainActivity extends BridgeActivity\s*\{/;
  if (!mainClass.test(activitySource)) throw new Error("Cannot register RasdPrintPlugin in MainActivity");
  activitySource = activitySource.replace(mainClass, (match) => match + `
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RasdPrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
`);
  writeFileSync(activityJava, activitySource);
}

if (localOnly) {
  activitySource = readFileSync(activityJava, "utf8");
  if (!activitySource.includes("// Rasd local secure window")) {
    const create = /public void onCreate\(Bundle savedInstanceState\)\s*\{/;
    if (!create.test(activitySource)) throw new Error("Missing onCreate for secure window");
    activitySource = activitySource.replace(create, match => match +
      "\n        // Rasd local secure window\n        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);");
  }
  if (activitySource.includes("clearFlags(WindowManager.LayoutParams.FLAG_SECURE)"))
    throw new Error("Local secure window must remain enabled");
  writeFileSync(activityJava, activitySource);
}

/**
 * Offline-only, Keystore-backed device unlock. The source is bundled from our
 * auditable Java template; it is never registered in the cloud APK.
 * Android's protected KeyStore permission is checked by the OS.
 */
if (localOnly) {
  const deviceUnlockPath = "android/app/src/main/java/" + javaPackagePath + "/RasdDeviceUnlockPlugin.java";
  const source = readFileSync("native/android/RasdDeviceUnlockPlugin.java", "utf8");
  if (!source.startsWith("package " + nativePackage + ";")) {
    throw new Error("Device unlock Java package mismatch. Build only isolated offline APK.");
  }
  if (!existsSync(deviceUnlockPath) || readFileSync(deviceUnlockPath, "utf8") !== source) {
    writeFileSync(deviceUnlockPath, source);
  }
  activitySource = readFileSync(activityJava, "utf8");
  if (!activitySource.includes("registerPlugin(RasdDeviceUnlockPlugin.class)")) {
    if (!activitySource.includes("registerPlugin(RasdPrintPlugin.class);")) {
      throw new Error("Cannot find Capacitor plugin registration in MainActivity");
    }
    activitySource = activitySource.replace(
      "registerPlugin(RasdPrintPlugin.class);",
      "registerPlugin(RasdPrintPlugin.class);\n        registerPlugin(RasdDeviceUnlockPlugin.class);"
    );
    writeFileSync(activityJava, activitySource);
  }
  manifest = readFileSync(manifestPath, "utf8");
  if (!manifest.includes("android.permission.USE_BIOMETRIC")) {
    if (!manifest.includes("<application")) throw new Error("Android application element missing");
    manifest = manifest.replace("<application",
      '<uses-permission android:name="android.permission.USE_BIOMETRIC" />\n    <application');
    writeFileSync(manifestPath, manifest);
  }
  console.log("Offline Rasd device-backed quick unlock registered (Android 11+).");
}

if (localOnly) {
  const pluginPath = "android/app/src/main/java/" + javaPackagePath + "/RasdAtomicVaultPlugin.java";
  const source = readFileSync("native/android/RasdAtomicVaultPlugin.java", "utf8");
  if (!source.startsWith("package " + nativePackage + ";")) throw new Error("Atomic vault package mismatch");
  writeFileSync(pluginPath, source);
  activitySource = readFileSync(activityJava, "utf8");
  if (!activitySource.includes("registerPlugin(RasdAtomicVaultPlugin.class)")) {
    if (!activitySource.includes("registerPlugin(RasdDeviceUnlockPlugin.class);")) throw new Error("Local bridge registration missing");
    activitySource = activitySource.replace("registerPlugin(RasdDeviceUnlockPlugin.class);",
      "registerPlugin(RasdDeviceUnlockPlugin.class);\n        registerPlugin(RasdAtomicVaultPlugin.class);");
    writeFileSync(activityJava, activitySource);
  }
}

if (localOnly) {
  const pluginPath = "android/app/src/main/java/" + javaPackagePath + "/RasdAppLockPlugin.java";
  const source = readFileSync("native/android/RasdAppLockPlugin.java", "utf8");
  if (!source.startsWith("package " + nativePackage + ";")) throw new Error("App lock package mismatch");
  writeFileSync(pluginPath, source);
  activitySource = readFileSync(activityJava, "utf8");
  if (!activitySource.includes("registerPlugin(RasdAppLockPlugin.class)")) {
    if (!activitySource.includes("registerPlugin(RasdAtomicVaultPlugin.class);"))
      throw new Error("App lock bridge requires the local vault bridge");
    activitySource = activitySource.replace("registerPlugin(RasdAtomicVaultPlugin.class);",
      "registerPlugin(RasdAtomicVaultPlugin.class);\n        registerPlugin(RasdAppLockPlugin.class);");
    writeFileSync(activityJava, activitySource);
  }
  manifest = readFileSync(manifestPath, "utf8");
  // Do not copy convenience credentials, attempt counters or encrypted vault
  // snapshots via Android automatic backup. User-controlled exports remain.
  manifest = manifest.replace(/<application\b[^>]*>/, tag => {
    const attribute = /\bandroid:allowBackup\s*=\s*"[^"]*"/;
    return attribute.test(tag) ? tag.replace(attribute, 'android:allowBackup="false"')
      : tag.replace("<application", '<application android:allowBackup="false"');
  });
  if (!manifest.includes('android:allowBackup="false"')) throw new Error("Cannot disable system vault backup");
  // Explicit exclusions for both cloud backup and device-to-device transfer.
  // On some Android 12+ devices allowBackup=false alone is not sufficient
  // to exclude OEM device transfer. Exclude all app-owned data domains.
  const domains = ["root","file","database","sharedpref","external",
    "device_root","device_file","device_database","device_sharedpref"];
  const excludes = domains.map(domain => '    <exclude domain="' + domain + '" path="." />').join("\n");
  const xmlDir = "android/app/src/main/res/xml";
  mkdirSync(xmlDir, { recursive: true });
  writeFileSync(xmlDir + "/rasd_no_backup.xml", '<?xml version="1.0" encoding="utf-8"?>\n<full-backup-content>\n' + excludes + '\n</full-backup-content>\n');
  writeFileSync(xmlDir + "/rasd_no_transfer.xml", '<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n  <cloud-backup>\n' + excludes + '\n  </cloud-backup>\n  <device-transfer>\n' + excludes + '\n  </device-transfer>\n</data-extraction-rules>\n');
  manifest = manifest.replace(/<application\b[^>]*>/, tag => {
    for (const [name, value] of [["fullBackupContent","@xml/rasd_no_backup"],["dataExtractionRules","@xml/rasd_no_transfer"]]) {
      const attr = new RegExp('\\bandroid:' + name + '\\s*=\\s*"[^"]*"');
      const replacement = 'android:' + name + '="' + value + '"';
      tag = attr.test(tag) ? tag.replace(attr,replacement) : tag.replace("<application","<application " + replacement);
    }
    return tag;
  });
  if (!manifest.includes('android:dataExtractionRules="@xml/rasd_no_transfer"') ||
      !manifest.includes('android:fullBackupContent="@xml/rasd_no_backup"')) throw new Error("Cannot apply explicit backup exclusions");
  writeFileSync(manifestPath, manifest);
}

// User-selected document export belongs only to the independent local APK.
if (localOnly) {
  // Native schedule policy is packaged only in the isolated APK. It has
  // no worker registration or automatic consent in this preparatory batch.
  const operationSource = readFileSync("native/android/RasdBackupOperation.java", "utf8");
  if (!operationSource.startsWith("package " + nativePackage + ";")) throw new Error("Backup operation package mismatch");
  writeFileSync("android/app/src/main/java/" + javaPackagePath + "/RasdBackupOperation.java", operationSource);
  const stateSource = readFileSync("native/android/RasdPeriodicBackupState.java", "utf8");
  if (!stateSource.startsWith("package " + nativePackage + ";")) throw new Error("Backup state package mismatch");
  writeFileSync("android/app/src/main/java/" + javaPackagePath + "/RasdPeriodicBackupState.java", stateSource);
  const policySource = readFileSync("native/android/RasdPeriodicBackupPolicy.java", "utf8");
  if (!policySource.startsWith("package " + nativePackage + ";")) throw new Error("Backup policy package mismatch");
  writeFileSync("android/app/src/main/java/" + javaPackagePath + "/RasdPeriodicBackupPolicy.java", policySource);
  const pluginPath = "android/app/src/main/java/" + javaPackagePath + "/RasdBackupDocumentPlugin.java";
  const source = readFileSync("native/android/RasdBackupDocumentPlugin.java", "utf8");
  if (!source.startsWith("package " + nativePackage + ";")) throw new Error("Backup document package mismatch");
  writeFileSync(pluginPath, source);
  activitySource = readFileSync(activityJava, "utf8");
  if (!activitySource.includes("registerPlugin(RasdBackupDocumentPlugin.class)")) {
    if (!activitySource.includes("registerPlugin(RasdAppLockPlugin.class);"))
      throw new Error("Local document export requires the local bridges");
    activitySource = activitySource.replace("registerPlugin(RasdAppLockPlugin.class);",
      "registerPlugin(RasdAppLockPlugin.class);\n        registerPlugin(RasdBackupDocumentPlugin.class);");
    writeFileSync(activityJava, activitySource);
  }
}

// Persisted optional backup scheduling is installed only in the isolated
// local APK. The legacy hosted application never receives this service.
if (localOnly) {
  for (const [sourcePath, className] of [
    ["native/android/RasdPeriodicBackupSchedule.java", "RasdPeriodicBackupSchedule.java"],
    ["native/android/RasdPeriodicBackupScheduler.java", "RasdPeriodicBackupScheduler.java"],
    ["native/android/RasdPeriodicBackupJobService.java", "RasdPeriodicBackupJobService.java"],
  ]) {
    const source = readFileSync(sourcePath, "utf8");
    if (!source.startsWith("package " + nativePackage + ";"))
      throw new Error(className + " package mismatch");
    writeFileSync("android/app/src/main/java/" + javaPackagePath + "/" + className, source);
  }
  manifest = readFileSync(manifestPath, "utf8");
  if (!manifest.includes('android.permission.RECEIVE_BOOT_COMPLETED')) {
    manifest = manifest.replace("<application",
      '<!-- RASD_LOCAL_PERIODIC_BOOT_PERMISSION -->\n    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />\n    <application');
  }
  const serviceName = nativePackage + ".RasdPeriodicBackupJobService";
  if (!manifest.includes('android:name="' + serviceName + '"')) {
    const service = '    <service android:name="' + serviceName +
      '" android:permission="android.permission.BIND_JOB_SERVICE" android:exported="true" />';
    if (!manifest.includes("</application>")) throw new Error("Android application closing tag missing");
    manifest = manifest.replace("</application>", service + "\n    </application>");
  }
  if (!manifest.includes('android.permission.RECEIVE_BOOT_COMPLETED') ||
      !manifest.includes('android:name="' + serviceName + '"') ||
      !manifest.includes('android:permission="android.permission.BIND_JOB_SERVICE"'))
    throw new Error("Cannot register persisted local periodic backup service");
  writeFileSync(manifestPath, manifest);
}

if (!localOnly) {
  // Do not leak the offline-only persisted worker into the hosted/cloud APK,
  // even when developers build both variants in the same working directory.
  manifest = readFileSync(manifestPath, "utf8");
  manifest = manifest.replace(/^\s*<service\b[^>]*android:name="app\.lovable\.rasd\.local\.RasdPeriodicBackupJobService"[^>]*\/>\s*$/m, "");
  manifest = manifest.replace(/^\s*<!-- RASD_LOCAL_PERIODIC_BOOT_PERMISSION -->\s*<uses-permission\b[^>]*android:name="android\.permission\.RECEIVE_BOOT_COMPLETED"[^>]*\/>\s*$/m, "");
  // Restore the exact cloud backup attributes captured before local-only
  // generation, preserving any pre-existing hosted-app policy.
  if (existsSync(localManifestStatePath)) {
    const original = JSON.parse(readFileSync(localManifestStatePath, "utf8"));
    manifest = manifest.replace(/<application\b[^>]*>/, tag => {
      for (const name of ["allowBackup", "fullBackupContent", "dataExtractionRules"]) {
        tag = tag.replace(new RegExp('\\s+android:' + name + '\\s*=\\s*"[^"]*"'), "");
        if (original[name] !== null)
          tag = tag.replace("<application", '<application android:' + name + '="' + original[name] + '"');
      }
      return tag;
    });
    rmSync(localManifestStatePath, { force: true });
  } else {
    manifest = manifest.replaceAll(' android:allowBackup="false"', "");
    manifest = manifest.replaceAll(' android:fullBackupContent="@xml/rasd_no_backup"', "");
    manifest = manifest.replaceAll(' android:dataExtractionRules="@xml/rasd_no_transfer"', "");
  }
  writeFileSync(manifestPath, manifest);
  // The entire app.lovable.rasd.local package is the isolated offline APK.
  // Remove it from a hosted build so no local plugin has dangling references.
  rmSync("android/app/src/main/java/app/lovable/rasd/local", { recursive: true, force: true });
  rmSync("android/app/src/main/res/xml/rasd_no_backup.xml", { force: true });
  rmSync("android/app/src/main/res/xml/rasd_no_transfer.xml", { force: true });
}
