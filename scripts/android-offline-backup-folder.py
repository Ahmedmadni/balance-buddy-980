#!/usr/bin/env python3
"""Exercise real SAF tree grant on a disposable offline CI emulator."""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import time
import xml.etree.ElementTree as ET

spec = importlib.util.spec_from_file_location("persistence", Path(__file__).with_name("android-offline-vault-persistence.py"))
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
FOLDER = "RasdCiBackupFolder9271"
SENTINEL = "/sdcard/" + FOLDER + "/keep.txt"

def backup_tab():
    ns = p.nodes()
    node = p.find_text(ns, "تبويب النسخ")
    if node is not None:
        p.tap(node)
        return
    view = next(n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView")
    x1,y1,x2,y2 = bounds(view)
    p.shell("input","tap",str(x1+round((x2-x1)*.1)),str(y2-round((y2-y1)*.04)))
    time.sleep(.5)

def bounds(node):
    return [int(v) for v in re.findall(r"\d+", node.get("bounds", ""))]

def central(label, click=False):
    # Controls may be above the current viewport after a preceding action.
    # Sweep upward first, then downward; never assume an offscreen node is below.
    for step in range(36):
        ns = p.nodes()
        view = next((n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView"), None)
        assert view is not None, "Expected backup WebView"
        x1,y1,x2,y2 = bounds(view)
        h=y2-y1
        node=next((n for n in ns if p.visible(n) and n.get("text")==label
                   and (not click or (n.get("class")=="android.widget.Button" and n.get("enabled")=="true"))),None)
        reverse=step < 18
        if node is not None:
            _,top,_,bottom=bounds(node)
            if top>=y1+.16*h and bottom<=y1+.84*h:
                if click: p.tap(node)
                return
            reverse=top<y1+.16*h
        x=(x1+x2)//2
        a,b=y1+int(.75*h),y1+int(.43*h)
        if reverse: a,b=b,a
        p.shell("input","swipe",str(x),str(a),str(x),str(b),"500")
        time.sleep(.4)
    evidence = Path("android-offline-evidence")
    evidence.mkdir(exist_ok=True)
    (evidence / "backup-folder-failure.xml").write_text(p.shell("cat","/sdcard/rasd-persistence.xml"),encoding="utf-8")
    raise AssertionError("Cannot locate central control: "+label)

def restart_unlock():
    p.start()
    p.wait_text("فتح الخزنة")
    p.enter(0,p.PASS)
    p.tap_text("فتح الخزنة")
    p.wait_text("1,234.56")
    backup_tab()

def picker_button(ns, label, enabled=True):
    return next((n for n in ns if p.visible(n) and n.get("class")=="android.widget.Button"
                 and n.get("text","").casefold()==label.casefold()
                 and (not enabled or n.get("enabled")=="true")),None)

def choose_tree():
    # API 35 may open internal storage directly, with a disabled uppercase
    # USE THIS FOLDER button at its restricted root. Select a child first.
    def location(ns):
        item=p.find_text(ns,FOLDER)
        if item is not None: return item
        for label in ("Show roots","Show navigation drawer","Open from"):
            node=p.find_text(ns,label)
            if node is not None: return node
        return None
    item=p.wait_for(location,"SAF tree location")
    if FOLDER not in item.get("text",""):
        p.tap(item)
        model=p.shell("getprop","ro.product.model").strip()
        def storage(ns):
            for label in ("Internal shared storage","Internal storage",model):
                if label:
                    node=p.find_text(ns,label)
                    if node is not None: return node
            return None
        p.tap(p.wait_for(storage,"internal storage root"))
        item=p.wait_for(lambda ns: p.find_text(ns,FOLDER),"synthetic backup folder")
    p.tap(item)
    p.tap(p.wait_for(lambda ns: picker_button(ns,"Use this folder"),"enabled folder selection"))
    p.tap(p.wait_for(lambda ns: picker_button(ns,"Allow"),"explicit grant confirmation"))

def main():
    assert os.environ.get("GITHUB_ACTIONS")=="true", "CI only"
    assert p.shell("getprop","ro.kernel.qemu").strip()=="1" or p.shell("getprop","ro.boot.qemu").strip()=="1"
    saved=p.envelope()
    p.shell("mkdir","-p","/sdcard/"+FOLDER)
    p.shell("sh","-c", "'echo rasd-synthetic-folder-sentinel > "+SENTINEL+"'")
    assert p.shell("cat",SENTINEL).strip()=="rasd-synthetic-folder-sentinel"
    restart_unlock()
    central("اختيار مجلد النسخ",True)
    # Cancel first: no grant must appear.
    p.wait_for(lambda ns: picker_button(ns,"Use this folder",False),"tree picker")
    p.shell("input","keyevent","4")
    p.wait_text("اختيار مجلد النسخ")
    restart_unlock()
    central("اختيار مجلد النسخ",True)
    choose_tree()
    p.wait_text("إذن المجلد محفوظ")
    restart_unlock()
    central("إذن المجلد محفوظ")
    def files():
        return {name for name in p.shell("ls","-1","/sdcard/"+FOLDER).splitlines()
                if re.fullmatch(r"rasd-folder-[a-f0-9-]+\.rasd",name)}
    original=files()
    outputs={}
    for _ in range(2):
        central("حفظ نسخة في المجلد الآن",True)
        def saved_file(ns):
            names=files()-original-set(outputs)
            if len(names)!=1: return None
            name=next(iter(names))
            raw=p.adb("exec-out","cat","/sdcard/"+FOLDER+"/"+name)
            try:
                if json.loads(raw)!=json.loads(saved): return None
            except json.JSONDecodeError:
                return None
            button=p.find_text(ns,"حفظ نسخة في المجلد الآن")
            if button is None or button.get("enabled")!="true": return None
            return name,raw
        name,raw=p.wait_for(saved_file,"new verified encrypted folder copy")
        assert p.WALLET not in raw and p.PASS not in raw
        # A matching file and re-enabled button do not prove that the
        # provider readback succeeded: the native call might have rejected.
        # The action clears the previous banner at its start. Scroll back
        # toward the top and require the fresh verified-success message.
        success = "تم حفظ نسخة جديدة في المجلد والتحقق من قراءتها"
        for _ in range(12):
            ns = p.nodes()
            if p.find_text(ns, success) is not None:
                break
            view = next((n for n in ns if p.visible(n) and n.get("class") == "android.webkit.WebView"), None)
            assert view is not None, "Expected backup WebView after folder export"
            x1,y1,x2,y2 = bounds(view)
            x = (x1+x2)//2
            h = y2-y1
            p.shell("input","swipe",str(x),str(y1+int(.24*h)),str(x),str(y1+int(.76*h)),"450")
            time.sleep(.5)
        p.wait_text(success)
        assert p.envelope() == saved, "Folder write changed the committed vault"
        outputs[name]=raw
    assert len(outputs)==2 and files()==original|set(outputs)

    # Explicitly opt in to a weekly persisted JobScheduler backup. The first
    # one-shot job must create and verify a third encrypted snapshot offline.
    central("تفعيل أو تحديث النسخ الدوري",True)
    central("النسخ الدوري مفعّل والجدولة مسجلة في Android.")
    jobs = p.shell("dumpsys","jobscheduler")
    assert "RasdPeriodicBackupJobService" in jobs, "Persisted local backup service not registered"
    def backup_prefs():
        return p.shell("run-as",p.APP,"cat","shared_prefs/rasd_backup_folder_v1.xml")
    def timestamp(key):
        node = ET.fromstring(backup_prefs()).find("long[@name='"+key+"']")
        return int(node.get("value")) if node is not None else None
    # If Android has not started the first job yet, dispatch the actual
    # registered initial job. It may finish naturally before the shell call.
    initial_job_id = str(int("52415345",16))
    if timestamp("periodic_last_attempt") is None:
        try:
            p.shell("cmd","jobscheduler","run","-f",p.APP,initial_job_id)
        except subprocess.CalledProcessError:
            # A completed/started initial job is acceptable only with
            # evidence of its real native attempt. Readback is required below.
            assert timestamp("periodic_last_attempt") is not None
    prefs = backup_prefs()
    assert 'name="periodic_consent_tree"' in prefs and 'name="periodic_interval">weekly</string>' in prefs
    scheduler_prefs = p.shell("run-as",p.APP,"cat","shared_prefs/rasd_periodic_scheduler_v1.xml")
    assert 'name="periodic_registered" value="true"' in scheduler_prefs
    def scheduled_file(ns):
        names=files()-original-set(outputs)
        if len(names)!=1: return None
        name=next(iter(names))
        raw=p.adb("exec-out","cat","/sdcard/"+FOLDER+"/"+name)
        try:
            if json.loads(raw)!=json.loads(saved): return None
        except json.JSONDecodeError:
            return None
        attempt, verified = timestamp("periodic_last_attempt"), timestamp("periodic_last_verified")
        if attempt is None or verified is None or verified < attempt:
            return None
        return name,raw
    scheduled_name,scheduled_raw=p.wait_for(scheduled_file,"first scheduled encrypted backup with verified native readback",timeout=120)
    outputs[scheduled_name]=scheduled_raw
    prefs = p.shell("run-as",p.APP,"cat","shared_prefs/rasd_backup_folder_v1.xml")
    assert re.search(r'name="periodic_last_attempt" value="[1-9][0-9]*"',prefs)
    assert re.search(r'name="periodic_last_verified" value="[1-9][0-9]*"',prefs)
    assert p.envelope()==saved, "Scheduled backup changed the committed vault"
    verified_before_restart = timestamp("periodic_last_verified")
    restart_unlock()
    central("النسخ الدوري مفعّل والجدولة مسجلة في Android.")
    jobs_after_restart = p.shell("dumpsys","jobscheduler")
    assert "RasdPeriodicBackupJobService" in jobs_after_restart
    assert timestamp("periodic_last_verified")==verified_before_restart, "Reopening replaced verified backup history"
    assert files()==original|set(outputs), "Reopening created an early duplicate backup"
    print("PASS: after force-stop, previously authorized schedule registered again and verified history preserved.")
    central("إيقاف النسخ الدوري",True)
    p.wait_text("النسخ الدوري متوقف.")
    prefs = p.shell("run-as",p.APP,"cat","shared_prefs/rasd_backup_folder_v1.xml")
    assert "periodic_consent_tree" not in prefs and "periodic_interval" not in prefs
    scheduler_prefs = p.shell("run-as",p.APP,"cat","shared_prefs/rasd_periodic_scheduler_v1.xml")
    assert 'name="periodic_registered" value="false"' in scheduler_prefs
    central("إلغاء إذن مجلد النسخ",True)
    p.wait_text("لم يُحدد مجلد")
    restart_unlock()
    central("لم يُحدد مجلد")
    assert p.shell("cat",SENTINEL).strip()=="rasd-synthetic-folder-sentinel", "Revocation changed existing document"
    for name,raw in outputs.items():
        assert p.adb("exec-out","cat","/sdcard/"+FOLDER+"/"+name)==raw, "Revocation changed backup"
    assert p.envelope()==saved,"Folder management changed the vault"
    print("PASS: two manual and one scheduled encrypted snapshots written and verified offline.")
    print("PASS: weekly consent, persisted JobScheduler execution, durable attempt/success timestamps and opt-out.")
    print("PASS: SAF tree selection, restart, cancellation and revocation without deleting existing files.")

if __name__=="__main__":
    main()
