import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("verify", Path(__file__).with_name("verify-local-release.py"))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)

class ReleaseChecks(unittest.TestCase):
    def test_package_variants_and_rejections(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            manifest = root / "manifest.xml"
            valid = '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.lovable.rasd.local" android:versionCode="7" android:versionName="1.0.7"><application android:allowBackup="false" android:fullBackupContent="@xml/rasd_no_backup" android:dataExtractionRules="@xml/rasd_no_transfer"/></manifest>'
            for extension in (".apk", ".aab"):
                artifact = root / ("test" + extension)
                prefix = "base/" if extension == ".aab" else ""
                def archive(config, js=b"local code"):
                    with ZipFile(artifact, "w") as z:
                        z.writestr(prefix+"assets/capacitor.config.json", json.dumps(config))
                        z.writestr(prefix+"assets/public/index.html", '<script src="assets/index-test.js"></script>')
                        z.writestr(prefix+"assets/public/assets/index-test.js", js)
                config = {"appId":verify.PACKAGE}
                manifest.write_text(valid)
                archive(config)
                verify.check_package(artifact, manifest, "7", "1.0.7")
                for invalid in (valid.replace("rasd.local", "rasd"), valid.replace('allowBackup="false"', 'allowBackup="true"'), valid.replace('versionCode="7"', 'versionCode="8"'), valid.replace("<application ", '<application android:debuggable="true" ')):
                    manifest.write_text(invalid)
                    with self.assertRaises(ValueError):
                        verify.check_package(artifact, manifest, "7", "1.0.7")
                manifest.write_text(valid)
                for bad in ({**config,"server":{"url":"https://example.org"}},{**config,"android":{"webContentsDebuggingEnabled":True}}):
                    archive(bad)
                    with self.assertRaises(ValueError):
                        verify.check_package(artifact, manifest, "7", "1.0.7")
                archive(config, b"supabase.co")
                with self.assertRaises(ValueError):
                    verify.check_package(artifact, manifest, "7", "1.0.7")

if __name__ == "__main__":
    unittest.main()
