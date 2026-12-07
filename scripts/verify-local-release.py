"""Fail-closed checks for local Android release artifacts. No signing secrets read."""
import argparse
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

NS = "{http://schemas.android.com/apk/res/android}"
PACKAGE = "app.lovable.rasd.local"
DOMAINS = {"root", "file", "database", "sharedpref", "external", "device_root",
           "device_file", "device_database", "device_sharedpref"}
REMOTE = re.compile(rb"supabase\.co|balance-buddy-980\.lovable\.app|auth/v1/authorize", re.I)

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def check_exclusions(node):
    require(node is not None, "Missing backup exclusion section")
    require(not node.findall("include"), "Unexpected backup inclusion")
    require({e.get("domain") for e in node.findall("exclude") if e.get("path") == "."} == DOMAINS,
            "Incomplete backup exclusions")

def check_source(root):
    app = ET.parse(root / "AndroidManifest.xml").getroot().find("application")
    require(app is not None, "No application")
    for k, v in {"allowBackup": "false", "fullBackupContent": "@xml/rasd_no_backup",
                 "dataExtractionRules": "@xml/rasd_no_transfer"}.items():
        require(app.get(NS + k) == v, "Incorrect source backup rule: " + k)
    check_exclusions(ET.parse(root / "res/xml/rasd_no_backup.xml").getroot())
    extraction = ET.parse(root / "res/xml/rasd_no_transfer.xml").getroot()
    check_exclusions(extraction.find("cloud-backup"))
    check_exclusions(extraction.find("device-transfer"))

def check_package(path, manifest, version_code, version_name):
    root = ET.parse(manifest).getroot()
    require(root.get("package") == PACKAGE, "Unexpected Android package")
    require(root.get(NS + "versionCode") == version_code, "Incorrect version code")
    require(root.get(NS + "versionName") == version_name, "Incorrect version name")
    app = root.find("application")
    require(app is not None, "Missing packaged application")
    require(app.get(NS + "debuggable", "false") == "false", "Debuggable release")
    require(app.get(NS + "allowBackup") == "false", "System backup not disabled")
    for attr in ("fullBackupContent", "dataExtractionRules"):
        require(app.get(NS + attr, "") not in ("", "false", "0", "@null"), "Missing backup rule: " + attr)
    prefix = "base/" if path.suffix == ".aab" else ""
    with ZipFile(path) as bundle:
        require(len(bundle.namelist()) == len(set(bundle.namelist())), "Duplicate archive entries")
        config = json.loads(bundle.read(prefix + "assets/capacitor.config.json"))
        require(config.get("appId") == PACKAGE, "Incorrect Capacitor package")
        require(not config.get("server"), "Remote server override in local application")
        require(not config.get("android", {}).get("webContentsDebuggingEnabled"), "WebView debug enabled")
        public = prefix + "assets/public/"
        index = bundle.read(public + "index.html")
        require(b"assets/index-" in index and not REMOTE.search(index), "Missing local entry")
        assets = [name for name in bundle.namelist() if name.startswith(public + "assets/") and not name.endswith("/")]
        require(any(name.endswith(".js") for name in assets), "Missing JavaScript bundle")
        for name in assets:
            require(not REMOTE.search(bundle.read(name)), "Hosted endpoint in local runtime: " + name)

def main():
    parser = argparse.ArgumentParser()
    modes = parser.add_subparsers(dest="mode", required=True)
    source = modes.add_parser("source")
    source.add_argument("root", type=Path)
    package = modes.add_parser("package")
    package.add_argument("artifact", type=Path)
    package.add_argument("manifest", type=Path)
    package.add_argument("version_code")
    package.add_argument("version_name")
    args = parser.parse_args()
    if args.mode == "source":
        check_source(args.root)
    else:
        check_package(args.artifact, args.manifest, args.version_code, args.version_name)
    print("PASS: local release isolation and backup policy", args.mode)

if __name__ == "__main__":
    main()
