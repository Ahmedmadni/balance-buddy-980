import { InstallmentDebtSummary } from "./InstallmentDebtSummary";
import { LocalInstallments } from "./LocalInstallments";
import type { LocalInstallmentRecord } from "../src/lib/offline/purchase-installment-records";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Wallet, LockKeyhole, ShieldCheck, Plus, ArrowDownLeft, ArrowUpRight, HandCoins, Save, FileDown, FileUp, KeyRound, LogOut } from "lucide-react";
import {
  createVault, parseVaultFile, sealVault, setNewPassword, unlockWithPassword, unlockWithDeviceKey,
  unlockWithRecoveryCode, type RasdVaultFile, type OpenedVault,
} from "../src/lib/offline/crypto";
import {
  emptyLedger, parseSAR, ledgerBalances, appendClassifiedEntry, correctClassifiedEntry, removeEntry, type LocalEntry, appendTransfer, correctTransfer, removeTransfer, type LocalTransfer, type LocalLedger, type LocalWallet, appendCategory, renameCategory, removeCategory, type LocalCategory, appendDebt, correctDebt, removeDebt, debtTotals, debtOutstandingMinor, appendDebtSettlement, reverseDebtSettlement, setInstallmentPlan, removeInstallmentPlan, type LocalDebt,
} from "../src/lib/offline/ledger";
import {
  inspectDeviceVault, recoverDeviceVault, saveDeviceVault, shareEncryptedBackup,
  restoreDeviceBackup, hasRestoreSafetyCopy, exportRestoreSafetyCopy, retireRestoreSafetyCopy,
} from "../src/lib/offline/device-store";
import { previewEncryptedBackup, isRestoreConfirmation, type BackupPreview } from "../src/lib/offline/backup-restore";
import { type VaultCandidate, type VaultFileName } from "../src/lib/offline/vault-transaction";
import {
  probeDeviceUnlock, enableDeviceUnlock, unlockDeviceKey, disableDeviceUnlock,
  type DeviceUnlockProbe,
} from "../src/lib/offline/device-unlock";
import { AppPatternGrid } from "./AppPatternGrid";
import { LocalReports } from "./LocalReports";
import { projectSavedInstallments } from "../src/lib/offline/installment-projection";
import { localCivilDate, formatReportMinor } from "../src/lib/offline/report-periods";
import { requireCurrentDecryption } from "../src/lib/offline/session-guard";
import { BackgroundLockDeadline } from "../src/lib/offline/background-lock";
import { exportEncryptedDocument, supportsDocumentExport, getBackupFolderStatus, chooseBackupFolder, clearBackupFolder, saveCommittedBackupToFolder, getPeriodicConsent, configurePeriodicConsent, type BackupFolderStatus, type PeriodicConsent } from "../src/lib/offline/document-export";
import {
  enrollAppLock, removeAppLock, unlockAppLock, probeAppLock, invalidateAppLocks,
  supportsAppLockPlatform, validAppCredential, type AppLockMethod, type AppLockProbe,
} from "../src/lib/offline/app-lock";
import logoSrc from "../assets/logo.svg";
import "./styles.css";

type Stage = "loading" | "setup" | "locked" | "open" | "show-recovery" | "recover-vault" | "failed";
type Tab = "home" | "wallets" | "entries" | "debts" | "backup" | "reports" | "installment-sales";
const today = () => localCivilDate(new Date());
const stamp = () => new Date().toISOString();
const fmt = (halalas: number) => Number.isSafeInteger(halalas) ? formatReportMinor(halalas) : (halalas / 100).toLocaleString("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}) + " ر.س";
const errorText = (e: unknown) => e instanceof Error ? e.message : "تعذّر تنفيذ العملية على الجهاز.";

function OfflineRasd() {
  const [stage, setStage] = useState<Stage>("loading");
  const [installmentFocus, setInstallmentFocus] = useState<string>();
  const [saleFromEntry, setSaleFromEntry] = useState(false);
  const [tab, setTab] = useState<Tab>("home");
  const [sectionNavigation, setSectionNavigation] = useState(0);
  // Reset scroll only for deliberate section navigation. Setup, recovery,
  // lock and unlock must retain their existing WebView scroll behavior.
  function navigateSection(next: Tab) {
    if (next !== "installment-sales") setSaleFromEntry(false);
    setTab(next);
    setSectionNavigation(revision => revision + 1);
  }
  useLayoutEffect(() => {
    if (sectionNavigation !== 0) window.scrollTo(0, 0);
  }, [sectionNavigation]);
  const [file, setFile] = useState<RasdVaultFile | null>(null);
  const [deviceAccess, setDeviceAccess] = useState<DeviceUnlockProbe>({
    supported: false, enabled: false, matchesVault: false,
  });
  const opened = useRef<OpenedVault | null>(null);
  const pendingCreation = useRef<Awaited<ReturnType<typeof createVault>> | null>(null);
  const fileRef = useRef<RasdVaultFile | null>(null);
  const busyRef = useRef(false);
  const lockEpoch = useRef(0);
  const [appLockEpoch, setAppLockEpoch] = useState(0);
  const [appLockMethod, setAppLockMethod] = useState<AppLockMethod>("pin");
  const [appLockSecret, setAppLockSecret] = useState("");
  const [appLockConfirm, setAppLockConfirm] = useState("");
  const [appLockMaster, setAppLockMaster] = useState("");
  const [currentMaster, setCurrentMaster] = useState("");
  const [deviceMaster, setDeviceMaster] = useState("");
  const [appLockStatus, setAppLockStatus] = useState<Record<AppLockMethod, AppLockProbe>>({
    pin: { enabled:false, blocked:false }, pattern: { enabled:false, blocked:false },
  });
  const clearAppLockForm = useCallback(() => {
    setAppLockSecret(""); setAppLockConfirm(""); setAppLockMaster("");
    setAppLockEpoch(old => old+1);
  }, []);
  const refreshAppLock = useCallback(async (snapshot: RasdVaultFile) => {
    try {
      const [pin,pattern] = await Promise.all([probeAppLock(snapshot,"pin"),probeAppLock(snapshot,"pattern")]);
      if (fileRef.current === snapshot) {
        setAppLockStatus({pin,pattern});
        setAppLockMethod(old => (old==="pin" ? pin.enabled || !pattern.enabled : pattern.enabled || !pin.enabled) ? old : old==="pin"?"pattern":"pin");
      }
    } catch {
      if (fileRef.current === snapshot) setAppLockStatus({
        pin:{enabled:false,blocked:false},pattern:{enabled:false,blocked:false},
      });
    }
  }, []);
  const [ledger, setLedger] = useState<LocalLedger>(emptyLedger());
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const [verify, setVerify] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(false);
  const [recoveryCandidates, setRecoveryCandidates] = useState<VaultCandidate[]>([]);
  const [recoverySource, setRecoverySource] = useState<VaultFileName>("pending");
  const recoveryRevision = useRef(0);
  const verifiedCandidate = useRef<{ source: VaultFileName; file: RasdVaultFile; value: OpenedVault } | null>(null);
  const [verifiedSummary, setVerifiedSummary] = useState<{ wallets: number; entries: number; debts: number; transfers?: number; categories?: number; settlements?: number; installmentPlans?: number } | null>(null);
  const [recoveryDecision, setRecoveryDecision] = useState("");
  const [importing, setImporting] = useState<RasdVaultFile | null>(null);
  const [importPassword, setImportPassword] = useState("");
  const [importConfirm, setImportConfirm] = useState("");
  const [importMethod, setImportMethod] = useState<"password"|"recovery">("password");
  const [importMaster, setImportMaster] = useState("");
  const [importPreview, setImportPreview] = useState<BackupPreview|null>(null);
  const importRevision = useRef(0);
  const [folderStatus, setFolderStatus] = useState<BackupFolderStatus | "unknown">("unknown");
  const [periodicConsent, setPeriodicConsent] = useState<PeriodicConsent | null>(null);
  const [periodicInterval, setPeriodicInterval] = useState<"daily" | "weekly">("weekly");
  const [safetyPresent, setSafetyPresent] = useState(false);
  const [safetyMaster, setSafetyMaster] = useState("");
  const [safetyConfirmation, setSafetyConfirmation] = useState("");
  const [safetyShareOpened, setSafetyShareOpened] = useState(false);
  const clearImport = useCallback(() => {
    importRevision.current++;
    setImporting(null); setImportPassword(""); setImportConfirm(""); setImportMaster("");
    setImportPreview(null); setImportMethod("password");
    setSafetyMaster(""); setSafetyConfirmation(""); setSafetyShareOpened(false);
  }, []);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [wallet, setWallet] = useState("");
  const [transferFrom, setTransferFrom] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferNote, setTransferNote] = useState("");
  const [transferDate, setTransferDate] = useState(today);
  const [editingTransfer, setEditingTransfer] = useState<string | null>(null);
  const [deletingTransfer, setDeletingTransfer] = useState<string | null>(null);
  const transferDetails = useRef<HTMLDetailsElement>(null);
  const clearTransferForm = useCallback(() => {
    setTransferFrom(""); setTransferTo(""); setTransferAmount(""); setTransferNote(""); setTransferDate(today());
    setEditingTransfer(null); setDeletingTransfer(null);
  }, []);
  const [kind, setKind] = useState<"income" | "expense">("expense");
  const [entryCategory, setEntryCategory] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryKind, setCategoryKind] = useState<LocalCategory["kind"]>("expense");
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<string | null>(null);
  const clearCategoryForm = useCallback(() => {
    setCategoryName(""); setCategoryKind("expense"); setEditingCategory(null); setDeletingCategory(null);
  }, []);
  const [direction, setDirection] = useState<"owed_to_me" | "i_owe">("owed_to_me");
  const [date, setDate] = useState(today());
  const [editingEntry, setEditingEntry] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<string | null>(null);
  const entryForm = useRef<HTMLDivElement>(null);
  const clearEntryForm = useCallback(() => {
    setEditingEntry(null); setDeletingEntry(null); setWallet(""); setEntryCategory("");
    setKind("expense"); setAmount(""); setNote(""); setDate(today());
  }, []);
  const [dueDate, setDueDate] = useState("");
  const [editingDebt, setEditingDebt] = useState<string | null>(null);
  const [deletingDebt, setDeletingDebt] = useState<string | null>(null);
  const [settlingDebt, setSettlingDebt] = useState<string | null>(null);
  const [settlementWallet, setSettlementWallet] = useState("");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementDate, setSettlementDate] = useState(today());
  const [settlementNote, setSettlementNote] = useState("");
  const [reversingSettlement, setReversingSettlement] = useState<string | null>(null);
  const [planDebtId, setPlanDebtId] = useState<string | null>(null);
  const [planCount, setPlanCount] = useState("");
  const [planFirstDue, setPlanFirstDue] = useState("");
  const [planRemoveConfirm, setPlanRemoveConfirm] = useState(false);
  const debtForm = useRef<HTMLDivElement>(null);
  const clearDebtForm = useCallback(() => {
    setEditingDebt(null); setDeletingDebt(null); setSettlingDebt(null); setReversingSettlement(null);
    setPlanDebtId(null); setPlanCount(""); setPlanFirstDue(""); setPlanRemoveConfirm(false);
    setSettlementWallet(""); setSettlementAmount(""); setSettlementDate(today()); setSettlementNote("");
    setName(""); setAmount(""); setNote(""); setDirection("owed_to_me"); setDueDate("");
  }, []);

  useEffect(() => {
    if (settlingDebt!==null||reversingSettlement!==null||planDebtId!==null) debtForm.current?.scrollIntoView({block:"start"});
  }, [settlingDebt,reversingSettlement,planDebtId]);

  const lock = useCallback(() => {
    lockEpoch.current++;
    recoveryRevision.current++;
    clearAppLockForm();
    clearImport();
    setVerify(""); setRecoveryInput(""); setImportPassword(""); setImportConfirm(""); setCurrentMaster(""); setDeviceMaster("");
    setName(""); setAmount(""); setNote(""); setWallet("");
    clearTransferForm();
    clearEntryForm(); clearCategoryForm(); clearDebtForm();
    setKind("expense"); setDirection("owed_to_me"); setDate(today()); setDueDate("");
    setInfo(""); setError("");
    setPeriodicConsent(null);
    opened.current?.keyBytes.fill(0);
    opened.current = null;
    verifiedCandidate.current?.value.keyBytes.fill(0);
    verifiedCandidate.current = null;
    setVerifiedSummary(null);
    pendingCreation.current?.keyBytes.fill(0);
    pendingCreation.current = null;
    setRecoveryCode(""); setRecoveryConfirmed(false); setRecoveryDecision("");
    setLedger(emptyLedger());
    setPassword("");
    setStage(old => old === "open" ? "locked" : old === "show-recovery" ? "setup" : old);
  }, [clearAppLockForm, clearImport, clearTransferForm, clearEntryForm, clearCategoryForm, clearDebtForm]);

  useEffect(() => {
    let active = true;
    if (stage === "open" && tab === "backup") {
      setFolderStatus("unknown");
      setPeriodicConsent(null);
      if (supportsDocumentExport()) void getBackupFolderStatus()
        .then(status => { if (active) setFolderStatus(status); })
        .catch(() => { if (active) setFolderStatus("unknown"); });
      if (supportsDocumentExport()) void getPeriodicConsent()
        .then(state => { if (active) { setPeriodicConsent(state); setPeriodicInterval(state.interval); } })
        .catch(() => { if (active) setPeriodicConsent(null); });
      void hasRestoreSafetyCopy().then(present=>{if(active)setSafetyPresent(present);})
        .catch(e=>{if(active)setError(errorText(e));});
    }
    return ()=>{active=false;};
  }, [stage,tab,file]);
  useEffect(() => {
    let active = true;
    if (file) void probeDeviceUnlock(file).then(status => {
      if (active) setDeviceAccess(status);
    });
    if (file) void refreshAppLock(file);
    return () => { active = false; };
  }, [file, refreshAppLock]);

  useEffect(() => {
    let active = true;
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
      setStage("failed");
      setError("هذه النسخة محلية ومخصصة لتطبيق Android المثبّت فقط.");
      return;
    }
    let listener: { remove: () => Promise<void> } | undefined;
    let backgroundTimeout: ReturnType<typeof setTimeout> | undefined;
    let eventRevision = 0;
    let lifecycleFailed = false;
    const deadline = new BackgroundLockDeadline();
    const now = () => ({ wall: Date.now(), monotonic: performance.now() });
    const clearBackgroundTimeout = () => {
      if (backgroundTimeout !== undefined) clearTimeout(backgroundTimeout);
      backgroundTimeout = undefined;
    };
    const applyAppState = (isActive: boolean) => {
      if (!active || lifecycleFailed) return;
      clearBackgroundTimeout();
      if (!isActive) {
        const remaining = deadline.inactive(now());
        if (remaining === 0) lock();
        else backgroundTimeout = setTimeout(lock, remaining);
      } else {
        // Timers can suspend with WebView. Enforce elapsed time on resume.
        if (deadline.resume(now())) lock();
      }
    };
    // Do not expose vault entry points until lifecycle monitoring is installed.
    // An event arriving during getState supersedes that initial snapshot.
    void App.addListener("appStateChange", ({ isActive }) => {
      eventRevision++;
      applyAppState(isActive);
    }).then(async l => {
      if (!active) { await l.remove(); return; }
      listener = l;
      const revision = eventRevision;
      const state = await App.getState();
      if (!active) return;
      if (revision === eventRevision) applyAppState(state.isActive);
      return inspectDeviceVault();
    }).then(snapshot => {
      if (!active || !snapshot) return;
      if (snapshot.kind === "empty") {
        setStage("setup");
      } else if (snapshot.kind === "ready") {
        fileRef.current = snapshot.file;
        setFile(snapshot.file);
        setStage("locked");
        // Reconcile previously authorized Android jobs on launch, not only
        // when the owner visits Backup. A stopped process cannot run jobs
        // until reopened. No password or decrypted ledger is used here.
        if (supportsDocumentExport()) void getPeriodicConsent().catch(() => {
          // Registration failures must not prevent the owner opening the vault.
          // The Backup screen reports actual registration and can retry.
        });
      } else if (snapshot.kind === "recovery_required") {
        setRecoveryCandidates(snapshot.candidates);
        setRecoverySource(snapshot.candidates[0].source);
        setError("رصد اكتشف عملية حفظ غير مكتملة. لن يعرض أرصدة قديمة تلقائيًا. اختر النسخة وافتحها ثم أكد الاستعادة.");
        setStage("recover-vault");
      } else {
        setError("كل ملفات الخزنة المحلية غير سليمة. لم تُمسح أي نسخة؛ استخدم نسخة احتياطية خارجية معتمدة.");
        setStage("failed");
      }
    }).catch(e => {
      if (!active) return;
      lifecycleFailed = true;
      clearBackgroundTimeout();
      lock();
      setError(errorText(e));
      setStage("failed");
    });
    return () => {
      active = false;
      clearBackgroundTimeout();
      void listener?.remove();
    };
  }, [lock]);

  async function action(fn: () => Promise<void>, propagate = false) {
    if (busyRef.current) {
      if (propagate) throw new Error("هناك عملية حفظ جارية.");
      return;
    }
    busyRef.current = true;
    setBusy(true); setError(""); setInfo("");
    try { await fn(); } catch (e) { setError(errorText(e)); if (propagate) throw e; }
    finally { setBusy(false); busyRef.current = false; }
  }
  function adopt(v: RasdVaultFile, value: OpenedVault) {
    clearAppLockForm();
    clearTransferForm();
    clearEntryForm(); clearCategoryForm(); clearDebtForm();
    opened.current?.keyBytes.fill(0);
    opened.current = value;
    fileRef.current = v;
    setFile(v);
    setLedger(value.ledger);
    setPassword("");
    setVerify("");
    setRecoveryInput("");
    setStage("open");
    setSaleFromEntry(false);
    setTab("home");
  }
  function setRecoveryChoice(source: VaultFileName) {
    recoveryRevision.current++;
    verifiedCandidate.current?.value.keyBytes.fill(0);
    verifiedCandidate.current = null;
    setVerifiedSummary(null);
    setRecoveryDecision("");
    setRecoverySource(source);
    setPassword("");
    setRecoveryInput("");
  }

  function checkRecoveryCandidate() {
    void action(async () => {
      const epoch=lockEpoch.current, revision=recoveryRevision.current;
      const picked = recoveryCandidates.find(c => c.source === recoverySource);
      if (!picked) throw new Error("اختر ملفًا موجودًا للاسترداد.");
      if (verifiedCandidate.current) verifiedCandidate.current.value.keyBytes.fill(0);
      verifiedCandidate.current = null;
      setVerifiedSummary(null);
      const unlocked = recoveryInput.trim().startsWith("RSD-")
        ? await unlockWithRecoveryCode(picked.file, recoveryInput.trim())
        : await unlockWithPassword(picked.file, password);
      requireCurrentDecryption(unlocked,
        () => lockEpoch.current === epoch && recoveryRevision.current === revision,
        "انتهت جلسة فحص الاسترداد.");
      verifiedCandidate.current = { source: picked.source, file: picked.file, value: unlocked };
      setVerifiedSummary({
        wallets: unlocked.ledger.wallets.length,
        entries: unlocked.ledger.entries.length,
        debts: unlocked.ledger.debts.length,
        ...(unlocked.ledger.schema !== "rasd-ledger-v1" ? {transfers: unlocked.ledger.transfers.length} : {}),
        ...((unlocked.ledger.categories !== undefined) ? {categories: unlocked.ledger.categories.length} : {}),
        ...(unlocked.ledger.settlements !== undefined ? {settlements: unlocked.ledger.settlements.length} : {}),
        ...(unlocked.ledger.installmentPlans !== undefined ? {installmentPlans: unlocked.ledger.installmentPlans.length} : {}),
      });
      setPassword("");
      setRecoveryInput("");
      setRecoveryDecision("");
      setInfo("تم التحقق من سلامة النسخة بالتشفير. راجع عدد السجلات قبل الاعتماد.");
    });
  }

  function confirmRecoveryCandidate() {
    void action(async () => {
      const verified = verifiedCandidate.current;
      if (!verified || recoveryDecision.trim() !== "اعتماد")
        throw new Error("افحص النسخة واكتب «اعتماد» لتأكيد استعادتها.");
      const epoch=lockEpoch.current, revision=recoveryRevision.current;
      const authorized=()=>lockEpoch.current===epoch && recoveryRevision.current===revision && verifiedCandidate.current===verified;
      // Check identity and session before entering the serialized durable write.
      await revokeLocalShortcuts();
      await recoverDeviceVault(verified.source, verified.file, authorized);
      const mayAdopt=authorized();
      verifiedCandidate.current = null;
      setRecoveryCandidates([]);
      setVerifiedSummary(null);
      setRecoveryDecision("");
      if (!mayAdopt) {
        verified.value.keyBytes.fill(0);
        fileRef.current=verified.file; setFile(verified.file); lock(); setStage("locked");
        return;
      }
      adopt(verified.file, verified.value);
      setInfo("تم اعتماد نسخة محلية بعد التحقق. قد تكون بعض العمليات الأحدث غير موجودة؛ راجع السجلات قبل الاستخدام.");
    });
  }

  async function commit(next: LocalLedger, resetSharedForm = true, nextPurchasePlans?: LocalInstallmentRecord[]) {
    const session=opened.current, snapshot=fileRef.current, epoch=lockEpoch.current;
    if (!session || !snapshot) throw new Error("افتح الخزنة أولًا.");
    const authorized=()=>lockEpoch.current===epoch && opened.current===session && fileRef.current===snapshot;
    const purchasePlans = nextPurchasePlans ?? session.purchaseInstallments;
    const result = await sealVault(snapshot, session.keyBytes, next, purchasePlans);
    await saveDeviceVault(result,authorized);
    const mayAdopt=authorized();
    fileRef.current = result;
    setFile(result);
    // A transaction already in durable storage cannot be cancelled. Never
    // redisplay the financial ledger after a concurrent lock.
    if (!mayAdopt) { lock(); setStage("locked"); return; }
    session.ledger = next;
    session.purchaseInstallments = purchasePlans;
    setLedger(next);
    if (resetSharedForm) { setName(""); setAmount(""); setNote(""); }
    setInfo("تم الحفظ محليًا على الهاتف بعد تشفير البيانات.");
  }
  function create() {
    void action(async () => {
      if (password !== verify) throw new Error("كلمتا المرور غير متطابقتين.");
      const epoch = lockEpoch.current;
      const created = await createVault(password);
      if (lockEpoch.current !== epoch || fileRef.current) {
        created.keyBytes.fill(0);
        throw new Error("انتهت جلسة إنشاء الخزنة.");
      }
      pendingCreation.current = created;
      setRecoveryCode(created.recoveryCode);
      setPassword(""); setVerify("");
      setRecoveryConfirmed(false);
      setStage("show-recovery");
    });
  }
  function confirmCreation() {
    void action(async () => {
      const created = pendingCreation.current, epoch = lockEpoch.current;
      if (!created || !recoveryConfirmed) throw new Error("احفظ رمز الاسترداد أولًا.");
      const authorized = () => lockEpoch.current === epoch && pendingCreation.current === created && !fileRef.current;
      await saveDeviceVault(created.file, authorized);
      const mayAdopt = authorized();
      pendingCreation.current = null;
      setRecoveryCode(""); setRecoveryConfirmed(false);
      if (!mayAdopt) {
        created.keyBytes.fill(0);
        fileRef.current = created.file; setFile(created.file);
        lock(); setStage("locked"); return;
      }
      adopt(created.file, {keyBytes: created.keyBytes, ledger: created.ledger});
    });
  }
  function adoptIfCurrent(snapshot: RasdVaultFile, value: OpenedVault, epoch: number) {
    requireCurrentDecryption(value,
      () => lockEpoch.current === epoch && fileRef.current === snapshot,
      "انتهت محاولة الفتح؛ أعد المحاولة.");
    adopt(snapshot,value);
  }
  function unlock() {
    void action(async () => {
      const snapshot = fileRef.current, epoch = lockEpoch.current;
      if (!snapshot) throw new Error("الخزنة غير موجودة.");
      const value = await unlockWithPassword(snapshot, password);
      adoptIfCurrent(snapshot,value,epoch);
    });
  }
  function unlockWithDevice() {
    void action(async () => {
      const snapshot = fileRef.current, epoch = lockEpoch.current;
      if (!snapshot) throw new Error("الخزنة غير موجودة.");
      const rawKey = await unlockDeviceKey(snapshot);
      try {
        const value = await unlockWithDeviceKey(snapshot, rawKey);
        adoptIfCurrent(snapshot,value,epoch);
        setInfo("تم فتح رصد عبر قفل Android الآمن.");
      } finally {
        rawKey.fill(0);
      }
    });
  }
  function configureAppLock(remove: boolean) {
    void action(async () => {
      const snapshot = fileRef.current, session = opened.current, epoch = lockEpoch.current;
      if (!snapshot || !session) throw new Error("افتح الخزنة أولًا.");
      const stillAuthorized = () => lockEpoch.current === epoch && opened.current === session && fileRef.current === snapshot;
      try {
        if (remove) await removeAppLock(snapshot,appLockMethod,appLockMaster,stillAuthorized);
        else await enrollAppLock(snapshot,appLockMethod,appLockSecret,appLockConfirm,appLockMaster,stillAuthorized);
        if (stillAuthorized()) setInfo(remove ? "تم إلغاء وسيلة الدخول." : "تم إعداد وسيلة الدخول المستقلة.");
      } finally {
        clearAppLockForm();
        await refreshAppLock(snapshot);
      }
    });
  }
  function unlockWithAppLock() {
    void action(async () => {
      const snapshot = fileRef.current, epoch = lockEpoch.current;
      if (!snapshot) throw new Error("الخزنة غير موجودة.");
      let raw: Uint8Array | undefined;
      try {
        raw = await unlockAppLock(snapshot,appLockMethod,appLockSecret);
        const value = await unlockWithDeviceKey(snapshot,raw);
        adoptIfCurrent(snapshot,value,epoch);
      } finally {
        raw?.fill(0); clearAppLockForm();
        await refreshAppLock(snapshot);
      }
    });
  }
  async function revokeLocalShortcuts() {
    if (supportsAppLockPlatform()) await invalidateAppLocks();
    await disableDeviceUnlock();
  }
  function configureDeviceUnlock(remove: boolean) {
    void action(async () => {
      const snapshot = fileRef.current, session = opened.current, epoch = lockEpoch.current;
      if (!snapshot || !session) throw new Error("الخزنة مغلقة.");
      const authorized = () => lockEpoch.current === epoch && opened.current === session && fileRef.current === snapshot;
      const authenticated = await unlockWithPassword(snapshot,deviceMaster);
      try {
        if (!authorized()) throw new Error("انتهت جلسة إعداد قفل Android.");
        if (remove) await disableDeviceUnlock();
        else await enableDeviceUnlock(snapshot, authenticated.keyBytes);
        if (!authorized()) {
          if (!remove) await disableDeviceUnlock();
          throw new Error("انتهت جلسة إعداد قفل Android.");
        }
        const status = await probeDeviceUnlock(snapshot);
        setDeviceAccess(status);
        if (!remove && !status.matchesVault) throw new Error("لم يؤكد Android ربط المفتاح بالخزنة الحالية.");
        setInfo(remove ? "تم إلغاء فتح قفل الجهاز." : "تم تفعيل فتح رصد بقفل Android.");
      } finally {
        authenticated.keyBytes.fill(0); setDeviceMaster("");
      }
    });
  }
  function recover() {
    void action(async () => {
      const snapshot=fileRef.current, epoch=lockEpoch.current;
      if (!snapshot) throw new Error("الخزنة غير موجودة.");
      if (password.length < 12 || password !== verify)
        throw new Error("أدخل كلمة مرور جديدة من 12 حرفًا على الأقل وأكدها.");
      const authorized=()=>lockEpoch.current===epoch && fileRef.current===snapshot;
      const value = await unlockWithRecoveryCode(snapshot, recoveryInput.trim());
      let adopted=false;
      try {
        if (!authorized()) throw new Error("انتهت جلسة الاسترداد.");
        const updated = await setNewPassword(snapshot, value.keyBytes, password);
        if (!authorized()) throw new Error("انتهت جلسة الاسترداد.");
        await revokeLocalShortcuts();
        await saveDeviceVault(updated,authorized);
        if (!authorized()) {
          fileRef.current=updated;setFile(updated);lock();setStage("locked");
          return;
        }
        adopt(updated,value); adopted=true;
        setInfo("تم فتح الخزنة برمز الاسترداد وتغيير كلمة المرور بنجاح.");
      } finally { if(!adopted)value.keyBytes.fill(0); }
    });
  }
  function changePassword() {
    void action(async () => {
      const snapshot = fileRef.current, session = opened.current, epoch = lockEpoch.current;
      if (!snapshot || !session) throw new Error("الخزنة مغلقة.");
      if (password !== verify) throw new Error("كلمتا المرور غير متطابقتين.");
      const authenticated = await unlockWithPassword(snapshot,currentMaster);
      try {
        const updated = await setNewPassword(snapshot, authenticated.keyBytes, password);
        if (lockEpoch.current !== epoch || opened.current !== session || fileRef.current !== snapshot)
          throw new Error("انتهت جلسة تغيير كلمة المرور.");
        await revokeLocalShortcuts();
        if (lockEpoch.current !== epoch || opened.current !== session || fileRef.current !== snapshot)
          throw new Error("انتهت جلسة تغيير كلمة المرور.");
        const authorized=()=>lockEpoch.current===epoch && opened.current===session && fileRef.current===snapshot;
        await saveDeviceVault(updated,authorized);
        const mayAdopt=authorized();
        fileRef.current = updated; setFile(updated);
        if(!mayAdopt){lock();setStage("locked");return;}
        setPassword(""); setVerify("");
        setInfo("تم تغيير كلمة المرور وإلغاء اختصارات الدخول. رمز الاسترداد السابق ما زال صالحًا.");
      } finally {
        authenticated.keyBytes.fill(0);
        setCurrentMaster("");
      }
    });
  }
  function addWallet() {
    void action(async () => {
      if (!name.trim()) throw new Error("أدخل اسم المحفظة.");
      const opening = amount.trim() ? parseSAR(amount) : 0;
      const w: LocalWallet = { id: crypto.randomUUID(), name: name.trim(), openingMinor: opening, createdAt: stamp() };
      await commit({ ...ledger, wallets: [...ledger.wallets, w] });
    });
  }
  function beginEntryEdit(e: LocalEntry) {
    if (busyRef.current || !opened.current || deletingEntry !== null || editingCategory || deletingCategory) return;
    setEditingEntry(e.id); setWallet(e.walletId); setKind(e.kind); setEntryCategory(e.categoryId ?? "");
    const minor = BigInt(e.amountMinor);
    setAmount(String(minor / 100n) + "." + String(minor % 100n).padStart(2,"0"));
    setNote(e.note); setDate(e.date);
    entryForm.current?.scrollIntoView({block:"start"});
  }
  function addEntry() {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || deletingEntry !== null || editingCategory || deletingCategory) throw new Error("أكمل الإجراء الحالي أولًا.");
      if (!wallet || !current.wallets.some(w => w.id === wallet))
        throw new Error("اختر محفظة موجودة.");
      const data = {walletId:wallet, kind, amountMinor:parseSAR(amount), note:note.trim(), date};
      const id = editingEntry ?? crypto.randomUUID();
      const next = editingEntry !== null
        ? correctClassifiedEntry(current, id, data, entryCategory || null)
        : appendClassifiedEntry(current, {...data, id, createdAt:stamp()}, entryCategory || null);
      await commit(next);
      clearEntryForm();
    });
  }
  function saveCategory() {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || deletingCategory || editingEntry || deletingEntry) throw new Error("أكمل الإجراء الحالي أولًا.");
      const next = editingCategory
        ? renameCategory(current,editingCategory,categoryName.trim())
        : appendCategory(current,{id:crypto.randomUUID(),name:categoryName.trim(),kind:categoryKind,createdAt:stamp()});
      await commit(next,false);
      clearCategoryForm();
    });
  }
  function confirmCategoryDelete(id: string) {
    void action(async () => {
      if (deletingCategory !== id || editingCategory || !opened.current || editingEntry || deletingEntry)
        throw new Error("أكد حذف التصنيف أولًا.");
      await commit(removeCategory(opened.current.ledger,id),false);
      if (entryCategory === id) setEntryCategory("");
      clearCategoryForm();
    });
  }
  function confirmEntryDelete(id: string) {
    void action(async () => {
      if (deletingEntry !== id || !opened.current || editingEntry !== null || editingCategory || deletingCategory)
        throw new Error("أكد حذف الحركة أولًا.");
      await commit(removeEntry(opened.current.ledger,id));
      clearEntryForm();
    });
  }
  function beginTransferEdit(t: LocalTransfer) {
    if (busyRef.current || !opened.current) return;
    setDeletingTransfer(null); setEditingTransfer(t.id);
    setTransferFrom(t.fromWalletId); setTransferTo(t.toWalletId);
    const amount = BigInt(t.amountMinor);
    setTransferAmount(String(amount / 100n) + "." + String(amount % 100n).padStart(2,"0"));
    setTransferDate(t.date); setTransferNote(t.note);
    if (transferDetails.current) {
      transferDetails.current.open = true;
      transferDetails.current.scrollIntoView({block:"center"});
    }
  }
  function addTransfer() {
    void action(async () => {
      const data = {fromWalletId: transferFrom, toWalletId: transferTo,
        amountMinor: parseSAR(transferAmount), note: transferNote.trim(), date: transferDate};
      const current = opened.current?.ledger;
      if (!current) throw new Error("افتح الخزنة أولًا.");
      const next = editingTransfer
        ? correctTransfer(current, editingTransfer, data)
        : appendTransfer(current, {...data, id: crypto.randomUUID(), createdAt: stamp()});
      await commit(next);
      clearTransferForm();
    });
  }
  function confirmTransferDelete(id: string) {
    void action(async () => {
      if (deletingTransfer !== id || !opened.current) throw new Error("أكد حذف التحويل أولًا.");
      await commit(removeTransfer(opened.current.ledger,id));
      clearTransferForm();
    });
  }
  function openInstallmentPlan(debt: LocalDebt) {
    const current = opened.current?.ledger;
    if (busyRef.current || !current || editingDebt !== null || deletingDebt !== null ||
        settlingDebt !== null || reversingSettlement !== null || planDebtId !== null) return;
    const plan = current.installmentPlans?.find(p=>p.debtId===debt.id);
    clearDebtForm();
    setPlanDebtId(debt.id);
    setPlanCount(plan ? String(plan.count) : "");
    setPlanFirstDue(plan?.firstDue ?? debt.dueDate ?? today());
  }
  function saveInstallmentPlan() {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || planDebtId === null || planRemoveConfirm) throw new Error("انتهت جلسة خطة الأقساط.");
      if (!/^[0-9]{1,3}$/.test(planCount)) throw new Error("أدخل عدد أقساط صحيحًا من 1 إلى 600.");
      await commit(setInstallmentPlan(current,{debtId:planDebtId,count:Number(planCount),firstDue:planFirstDue}));
      clearDebtForm();
    });
  }
  function deleteInstallmentPlan() {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || planDebtId === null || !planRemoveConfirm) throw new Error("أكد إزالة خطة الأقساط أولًا.");
      await commit(removeInstallmentPlan(current,planDebtId));
      clearDebtForm();
    });
  }
  function beginDebtEdit(debt: LocalDebt) {
    if (busyRef.current || deletingDebt !== null || settlingDebt !== null || reversingSettlement !== null) return;
    setEditingDebt(debt.id); setName(debt.person); setDirection(debt.direction);
    setAmount(formatReportMinor(debt.amountMinor).replace(/,/g,"").replace(" ر.س","")); setNote(debt.note); setDueDate(debt.dueDate ?? "");
    debtForm.current?.scrollIntoView({block:"start"});
  }
  function beginDebtSettlement(debt: LocalDebt) {
    if (busyRef.current || editingDebt !== null || deletingDebt !== null || reversingSettlement !== null) return;
    const current = opened.current?.ledger;
    if (!current || current.wallets.length === 0) { setError("أضف محفظة قبل تسجيل السداد."); return; }
    const outstanding = debtOutstandingMinor(current,debt.id);
    if (outstanding <= 0) { setError("هذا الدين مسدد بالكامل."); return; }
    clearDebtForm();
    setSettlingDebt(debt.id); setSettlementWallet(current.wallets[0].id);
    setSettlementAmount(formatReportMinor(outstanding).replace(/,/g,"").replace(" ر.س","")); setSettlementDate(today());
    debtForm.current?.scrollIntoView({block:"start"});
  }
  function saveDebtSettlement(id: string) {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || settlingDebt !== id) throw new Error("انتهت جلسة تسجيل السداد.");
      const debt = current.debts.find(d=>d.id===id);
      if (!debt) throw new Error("الدين المطلوب غير موجود.");
      if (!current.wallets.some(w=>w.id===settlementWallet)) throw new Error("اختر محفظة صحيحة.");
      const amountMinor = parseSAR(settlementAmount);
      if (amountMinor > debtOutstandingMinor(current,id)) throw new Error("قيمة السداد تتجاوز المتبقي من الدين.");
      const next = appendDebtSettlement(current,{id:crypto.randomUUID(),debtId:id,walletId:settlementWallet,
        amountMinor,date:settlementDate,note:settlementNote.trim(),createdAt:stamp()});
      await commit(next); clearDebtForm();
    });
  }
  function confirmSettlementReversal(debtId: string, settlementId: string) {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || current.settlements === undefined || reversingSettlement !== settlementId)
        throw new Error("انتهت جلسة عكس التسوية.");
      if (!settlementNote.trim()) throw new Error("اكتب سبب عكس التسوية لحفظه في السجل.");
      const payment = current.settlements.find(p=>p.id===settlementId && p.debtId===debtId && !p.reversesId);
      if (!payment) throw new Error("التسوية غير موجودة أو سبق عكسها.");
      const next = reverseDebtSettlement(current,settlementId,{id:crypto.randomUUID(),date:today(),
        note:settlementNote.trim(),createdAt:stamp()});
      await commit(next); clearDebtForm();
    });
  }
  function addDebt() {
    void action(async () => {
      const current = opened.current?.ledger;
      if (!current || deletingDebt !== null || settlingDebt !== null || reversingSettlement !== null) throw new Error("افتح الخزنة وألغِ الإجراء الجاري أولًا.");
      const data = {person:name.trim(),direction,amountMinor:parseSAR(amount),note:note.trim(),dueDate:dueDate || null};
      const next = editingDebt
        ? correctDebt(current,editingDebt,data)
        : appendDebt(current,{...data,id:crypto.randomUUID(),createdAt:stamp()});
      await commit(next);
      clearDebtForm();
    });
  }
  function confirmDebtDelete(id: string) {
    void action(async () => {
      if (deletingDebt !== id || !opened.current) throw new Error("أكد حذف الدين أولًا.");
      await commit(removeDebt(opened.current.ledger,id));
      clearDebtForm();
    });
  }
  async function chooseBackup(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target.files?.[0];
    event.target.value = "";
    if (!input || busyRef.current) return;
    clearImport(); setError(""); setInfo("");
    const epoch = lockEpoch.current, revision = importRevision.current;
    try {
      if (input.size > 32 * 1024 * 1024) throw new Error("ملف النسخة كبير جدًا.");
      const backup = parseVaultFile(await input.text());
      if (lockEpoch.current !== epoch || importRevision.current !== revision) return;
      setImporting(backup);
      setInfo("ملف مشفر صالح مبدئيًا. تحقق من محتواه قبل الاستعادة.");
    } catch (e) { if (importRevision.current === revision) setError(errorText(e)); }
  }
  function previewBackup() {
    void action(async () => {
      if (!importing) throw new Error("اختر ملف النسخة أولًا.");
      const epoch = lockEpoch.current, revision = importRevision.current;
      setImportPreview(null); setImportConfirm("");
      const preview = await previewEncryptedBackup(importing,{kind:importMethod,secret:importMethod==="recovery"?importPassword.trim():importPassword});
      if (lockEpoch.current !== epoch || importRevision.current !== revision) throw new Error("انتهت جلسة المعاينة.");
      setImportPreview(preview);
    });
  }
  function restoreBackup() {
    void action(async () => {
      if (!importing || !importPreview) throw new Error("تحقق من النسخة واعرض معاينتها أولًا.");
      const snapshot = fileRef.current, session = opened.current, epoch = lockEpoch.current, revision = importRevision.current;
      const authorized = () => lockEpoch.current === epoch && opened.current === session && fileRef.current === snapshot && importRevision.current === revision;
      const recovered = await restoreDeviceBackup({
        backup:importing, preview:importPreview, credential:{kind:importMethod,secret:importMethod==="recovery"?importPassword.trim():importPassword},
        expectedCurrent:snapshot,currentMaster:importMaster,confirmation:importConfirm,stillAuthorized:authorized,
        revokeShortcuts:revokeLocalShortcuts,
      });
      const mayAdopt = authorized();
      clearImport();
      if (!mayAdopt) {
        recovered.keyBytes.fill(0);
        fileRef.current=importing; setFile(importing); lock(); setStage("locked");
        setInfo("حُفظت النسخة المشفرة. افتح الخزنة مجددًا للتحقق من بياناتها.");
        return;
      }
      adopt(importing,recovered);
      // The restore form may be scrolled down; show the adopted Home summary.
      navigateSection("home");
      setInfo("اكتملت استعادة النسخة المشفرة محليًا. راجع المحافظ والأرصدة.");
    });
  }
  function saveBackupDocument() {
    void action(async () => {
      const snapshot = fileRef.current, session = opened.current, epoch = lockEpoch.current;
      if (!snapshot || !session) throw new Error("افتح الخزنة أولًا.");
      const result = await exportEncryptedDocument(snapshot);
      if (lockEpoch.current !== epoch || opened.current !== session || fileRef.current !== snapshot) return;
      setInfo(result.status === "verified"
        ? "تمت كتابة النسخة المشفرة والتحقق من قراءتها من المزوّد. لا يثبت ذلك اكتمال رفعها للسحابة."
        : "أُلغيت عملية الحفظ؛ لم تعتمد نسخة جديدة.");
    });
  }
  function saveToChosenFolder() {
    void action(async () => {
      const session = opened.current, epoch = lockEpoch.current;
      if (!session) throw new Error("افتح الخزنة أولًا.");
      await saveCommittedBackupToFolder();
      if (lockEpoch.current !== epoch || opened.current !== session) return;
      setInfo("تم حفظ نسخة جديدة في المجلد والتحقق من قراءتها. لا يثبت ذلك اكتمال الرفع السحابي.");
    });
  }
  function managePeriodicBackup(enabled: boolean) {
    void action(async () => {
      const session = opened.current, epoch = lockEpoch.current;
      if (!session) throw new Error("افتح الخزنة أولًا.");
      if (enabled && folderStatus !== "granted") throw new Error("اختر مجلدًا وامنح إذن القراءة والكتابة أولًا.");
      const state = await configurePeriodicConsent(enabled, periodicInterval);
      if (lockEpoch.current !== epoch || opened.current !== session) return;
      setPeriodicConsent(state);
      setPeriodicInterval(state.interval);
      setInfo(enabled
        ? state.interval !== periodicInterval
          ? "تعذر تغيير التواتر؛ أبقى Android الجدول السابق دون تغييره."
          : state.schedulerActive
            ? "تم تفعيل النسخ الدوري على Android. سيُنشئ رصد نسخة مشفرة أولية ثم يتابع وفق الجدول الذي يسمح به النظام؛ التوقيت غير مضمون بالدقيقة."
            : "حُفظت الموافقة لكن لم يؤكد Android تسجيل الجدولة؛ لم نعتبر النسخ الدوري نشطًا."
        : "تم إيقاف النسخ الدوري وإلغاء المهام المجدولة. لم تُحذف النسخ الموجودة؛ لا تعتمد أي ملف جزئي من محاولة أُوقفت أثناء الكتابة.");
    });
  }
  function manageBackupFolder(clear: boolean) {
    void action(async () => {
      const session = opened.current, epoch = lockEpoch.current;
      if (!session) throw new Error("افتح الخزنة أولًا.");
      try {
        if (clear) await clearBackupFolder();
        else await chooseBackupFolder();
      } catch (failure) {
        if (clear && lockEpoch.current === epoch && opened.current === session) {
          const [status, periodic] = await Promise.all([getBackupFolderStatus(), getPeriodicConsent()]);
          setFolderStatus(status);
          setPeriodicConsent(periodic);
          setPeriodicInterval(periodic.interval);
        }
        throw failure;
      }
      const status = await getBackupFolderStatus();
      const periodic = await getPeriodicConsent();
      if (lockEpoch.current !== epoch || opened.current !== session) return;
      setFolderStatus(status);
      setPeriodicConsent(periodic);
      setPeriodicInterval(periodic.interval);
      if (clear) setInfo("أُلغي إذن مجلد النسخ. لم تُحذف أي نسخة.");
    });
  }
  function manageSafetyCopy(retire: boolean) {
    void action(async()=>{
      const snapshot=fileRef.current, session=opened.current, epoch=lockEpoch.current, revision=importRevision.current;
      if (!snapshot || !session) throw new Error("افتح الخزنة أولًا.");
      const authorized=()=>lockEpoch.current===epoch && opened.current===session && fileRef.current===snapshot && importRevision.current===revision;
      if(retire) {
        if(!safetyShareOpened) throw new Error("صدّر نسخة الأمان أولًا.");
        await retireRestoreSafetyCopy(snapshot,safetyMaster,safetyConfirmation,authorized);
        setSafetyPresent(false); setSafetyShareOpened(false); setSafetyConfirmation("");
        setInfo("تم تحرير ملف الأمان المستقل بناءً على تأكيدك حفظه خارجيًا.");
      } else {
        await exportRestoreSafetyCopy(snapshot,safetyMaster,authorized);
        if(authorized()) {
          setSafetyShareOpened(true);
          setInfo("فُتحت نافذة المشاركة. تحقق بنفسك من حفظ نسخة الأمان قبل تحريرها.");
        }
      }
      setSafetyMaster("");
    });
  }
  const importForm = importing && <>
    <Field label="وسيلة التحقق من النسخة"><select disabled={busy} value={importMethod} onChange={e=>{importRevision.current++;setImportMethod(e.target.value as "password"|"recovery");setImportPassword("");setImportPreview(null);setImportConfirm("");}}>
      <option value="password">كلمة المرور</option><option value="recovery">رمز الاسترداد</option>
    </select></Field>
    <Field label={importMethod==="password"?"كلمة مرور النسخة":"رمز استرداد النسخة"}><input disabled={busy} type="password" value={importPassword} onChange={e=>{importRevision.current++;setImportPassword(e.target.value);setImportPreview(null);setImportConfirm("");}}/></Field>
    <button className="secondary full" disabled={busy||!importPassword} onClick={previewBackup}>فحص ومعاينة النسخة</button>
    {!!importPreview && <>
      <p role="status">تم التحقق من النسخة: {importPreview.summary.wallets} محافظ، {importPreview.summary.entries} حركات، {importPreview.summary.debts} ديون{importPreview.summary.transfers !== undefined ? `، ${importPreview.summary.transfers} تحويلات` : ""}{importPreview.summary.categories !== undefined ? `، ${importPreview.summary.categories} تصنيفات` : ""}{importPreview.summary.settlements !== undefined ? `، ${importPreview.summary.settlements} تسويات` : ""}{importPreview.summary.installmentPlans !== undefined ? `، ${importPreview.summary.installmentPlans} خطط أقساط` : ""}{importPreview.summary.purchaseInstallments !== undefined ? `، ${importPreview.summary.purchaseInstallments} خطة أقساط مبيعات` : ""}. إجمالي الأرصدة: {fmt(importPreview.summary.balanceMinor)}.</p>
      {!!file && <Field label="كلمة المرور الرئيسية للخزنة الحالية"><input disabled={busy} type="password" autoComplete="current-password" value={importMaster} onChange={e=>setImportMaster(e.target.value)}/></Field>}
      <Field label="للتأكيد، اكتب «استبدال» أو RESTORE"><input disabled={busy} value={importConfirm} onChange={e=>setImportConfirm(e.target.value)} /></Field>
      <button className="danger full" disabled={busy||!isRestoreConfirmation(importConfirm)||!!file&&!importMaster} onClick={restoreBackup}><FileUp size={18}/> استعادة النسخة المشفرة</button>
    </>}
  </>;
  const balances = ledgerBalances(ledger);
  const totalBalance = balances.totalMinor;
  let debtSummary: ReturnType<typeof debtTotals> | null = null;
  try { debtSummary = debtTotals(ledger); } catch { /* Preserve access to legacy records with oversized totals. */ }
  const owed = debtSummary === null ? "يتجاوز حدود الدقة" : fmt(debtSummary.receivableMinor);
  const payable = debtSummary === null ? "يتجاوز حدود الدقة" : fmt(debtSummary.payableMinor);
  const reversingPayment = ledger.settlements!==undefined&&reversingSettlement!==null ? ledger.settlements.find(p=>p.id===reversingSettlement&&!p.reversesId) : undefined;
  const activeDebt = ledger.debts.find(d=>d.id===(settlingDebt??reversingPayment?.debtId));
  const planDebt = stage === "open" && tab === "debts" ? ledger.debts.find(d=>d.id===planDebtId) : undefined;
  const savedPlan = planDebt && ledger.installmentPlans?.find(p=>p.debtId===planDebt.id);
  const installmentRows = savedPlan ? projectSavedInstallments(ledger,savedPlan.debtId,today()) : [];
  const loginSection = stage === "setup" || stage === "locked" || stage === "show-recovery";

  return <div className="app" dir="rtl">
    <header className="masthead">
      <div className="brand"><img src={logoSrc} alt="" /><div><strong>رصد</strong><small>النسخة المحلية — Android</small></div></div>
      {stage === "open" && <button className="subtle" onClick={lock}><LogOut size={18}/> قفل</button>}
    </header>
    <main className="content">
      <div className="offline-note">بياناتك محفوظة ومشفّرة على الجهاز. لا يلزم تسجيل Google أو الاتصال بالإنترنت.</div>
      <div className="migration-note">نسخة محلية تجريبية مستقلة: بياناتك الموجودة سابقًا في Supabase لا تُحذف، لكنها لا تنتقل تلقائيًا إلى هذه النسخة.</div>
      {!!error && <div className="message error" role="alert">{error}</div>}
      {!!info && <div className="message good" role="status">{info}</div>}
      {stage === "loading" && <section className="panel"><p>جار فتح مخزن البيانات المحلي…</p></section>}
      {stage === "failed" && <section className="panel"><h2>تعذر فتح مخزن رصد المحلي</h2><p>لن يتم إنشاء خزنة جديدة فوق ملف غير قابل للقراءة. راجع سلامة الجهاز والنسخ الاحتياطية.</p></section>}
      {stage === "recover-vault" && <section className="panel signin">
        <div className="centered"><ShieldCheck size={32}/><h1>استرداد حفظ غير مكتمل</h1></div>
        <p>تعثر آخر حفظ على الجهاز. توجد ملفات مشفرة يمكن فحصها، لكن لن يعتمد رصد أي ملف تلقائيًا؛ قد تختلف الأرصدة والعمليات بين النسخ.</p>
        <Field label="اختر الملف الذي تريد فحصه">
          <select disabled={busy} value={recoverySource} onChange={e=>setRecoveryChoice(e.target.value as VaultFileName)}>
            {recoveryCandidates.map(c=><option key={c.source} value={c.source}>{
              c.source==="pending"?"الملف المؤقت — ربما يحوي أحدث عملية":
              c.source==="previous"?"نسخة الأمان السابقة — ربما أقدم من آخر عملية":
              "الملف الرئيسي — آخر بيانات محفوظة يمكن قراءتها"
            }</option>)}
          </select>
        </Field>
        <Field label="كلمة مرور النسخة المحددة">
          <input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/>
        </Field>
        <Field label="أو رمز الاسترداد (اختياري بدل كلمة المرور)">
          <input type="password" autoComplete="off" dir="ltr" autoCapitalize="none" value={recoveryInput} onChange={e=>setRecoveryInput(e.target.value.trim())}/>
        </Field>
        <button className="secondary full" disabled={busy} onClick={checkRecoveryCandidate}>فحص وفك تشفير النسخة المحددة</button>
        {!!verifiedSummary && <>
          <div className="message good" role="status">
            نسخة قابلة لفك التشفير: {verifiedSummary.wallets} محافظ، {verifiedSummary.entries} حركات، {verifiedSummary.debts} ديون{verifiedSummary.transfers !== undefined ? `، ${verifiedSummary.transfers} تحويلات` : ""}{verifiedSummary.categories !== undefined ? `، ${verifiedSummary.categories} تصنيفات` : ""}{verifiedSummary.settlements !== undefined ? `، ${verifiedSummary.settlements} تسويات` : ""}{verifiedSummary.installmentPlans !== undefined ? `، ${verifiedSummary.installmentPlans} خطط أقساط` : ""}.
            تحقق من عدد السجلات قبل استبدال الملف الرئيسي.
          </div>
          <Field label="للتأكيد اكتب «اعتماد»"><input value={recoveryDecision} onChange={e=>setRecoveryDecision(e.target.value)}/></Field>
          <button className="danger full" disabled={busy||recoveryDecision.trim()!=="اعتماد"} onClick={confirmRecoveryCandidate}>
            اعتماد النسخة المحددة بعد المراجعة
          </button>
        </>}
        <p className="muted">إن لم تتأكد من النسخة الصحيحة فلا تعتمد أيًا منها. احتفظ بالجهاز وملفات الخزنة كما هي، أو استخدم نسخة احتياطية موثوقة.</p>
      </section>}
      {loginSection && <section className="panel signin">
        <div className="centered"><LockKeyhole size={32}/><h1>{stage==="setup"?"إنشاء خزنتك المحلية":stage==="show-recovery"?"احفظ رمز استرداد الخزنة":"فتح رصد"}</h1></div>
        {stage === "setup" && <>
          <p>أنشئ كلمة مرور رئيسية قوية. لن تُرسل إلى أي خادم ولا يمكن استرجاعها بدون رمز الاسترداد.</p>
          <Field label="كلمة المرور الرئيسية (12 حرفًا على الأقل)"><input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} /></Field>
          <Field label="تأكيد كلمة المرور"><input type="password" autoComplete="new-password" value={verify} onChange={e=>setVerify(e.target.value)} /></Field>
          <button className="primary full" disabled={busy} onClick={create}><ShieldCheck size={18}/> إنشاء خزنة مشفرة</button>
        </>}
        {stage === "show-recovery" && <>
          <p>اكتب هذا الرمز واحتفظ به خارج الهاتف. لن تُحفظ الخزنة قبل تأكيد حفظ الرمز. إذا انتهت الجلسة قبل التأكيد، ابدأ الإنشاء مجددًا. إذا نسيت كلمة المرور وفقدت الرمز، لا توجد جهة تستطيع فك تشفير بياناتك.</p>
          <code className="recovery-code" dir="ltr">{recoveryCode}</code>
          <label className="check"><input type="checkbox" checked={recoveryConfirmed} onChange={e=>setRecoveryConfirmed(e.target.checked)}/> حفظت الرمز في مكان آمن بعيدًا عن الهاتف</label>
          <button className="primary full" disabled={busy || !recoveryConfirmed} onClick={confirmCreation}>فتح رصد</button>
        </>}
        {stage === "locked" && <>
          <Field label="كلمة المرور"><input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")unlock()}}/></Field>
          <button className="primary full" disabled={busy} onClick={unlock}><LockKeyhole size={18}/> فتح الخزنة</button>
          {deviceAccess.matchesVault && deviceAccess.supported &&
            <button className="secondary full" disabled={busy} onClick={unlockWithDevice}>
              <ShieldCheck size={18}/> فتح ببصمة أو رمز/نمط قفل الهاتف
            </button>}
          {(appLockStatus.pin.enabled || appLockStatus.pattern.enabled) && <section className="app-lock-controls">
            <h3>فتح رصد برمز أو نمط مستقل</h3>
            <Field label="طريقة الفتح"><select disabled={busy} value={appLockMethod} onChange={e=>{clearAppLockForm();setAppLockMethod(e.target.value as AppLockMethod)}}>
              <option value="pin" disabled={!appLockStatus.pin.enabled}>رمز PIN</option>
              <option value="pattern" disabled={!appLockStatus.pattern.enabled}>النمط</option>
            </select></Field>
            {appLockStatus[appLockMethod].blocked ? <p>أُوقفت هذه الوسيلة بعد محاولات خاطئة. افتح بكلمة المرور الرئيسية وأعد إعدادها.</p> :
              appLockStatus[appLockMethod].enabled && <>
                {appLockMethod==="pin" ? <Field label="رمز رصد"><input type="password" inputMode="numeric" maxLength={12} autoComplete="off" value={appLockSecret} onChange={e=>setAppLockSecret(e.target.value)}/></Field> :
                  <AppPatternGrid key={appLockEpoch} value={appLockSecret} onChange={setAppLockSecret} disabled={busy} label="ارسم نمط رصد"/>}
                <button className="secondary full" disabled={busy||!appLockSecret} onClick={unlockWithAppLock}>فتح بالرمز أو النمط</button>
              </>}
          </section>}
          <details><summary>نسيت كلمة المرور؟ استخدم رمز الاسترداد</summary>
            <p>الاسم وتاريخ الميلاد وأسئلة الأقارب ليست بديلًا آمنًا للمفتاح السري.</p>
            <Field label="رمز الاسترداد"><input type="password" autoComplete="off" dir="ltr" autoCapitalize="none" value={recoveryInput} onChange={e=>setRecoveryInput(e.target.value.trim())}/></Field>
            <Field label="كلمة مرور جديدة (12 حرفًا على الأقل)"><input type="password" value={password} onChange={e=>setPassword(e.target.value)}/></Field>
            <Field label="تأكيد الجديدة"><input type="password" value={verify} onChange={e=>setVerify(e.target.value)}/></Field>
            <button className="secondary full" disabled={busy} onClick={recover}><KeyRound size={18}/> استرداد وتغيير كلمة المرور</button>
          </details>
        </>}
      </section>}
      {stage === "open" && <>
        {tab === "home" && <>
          <div className="summary-card"><span>إجمالي أرصدة المحافظ</span><strong>{fmt(totalBalance)}</strong><small>العملة: ريال سعودي — جميع الحسابات محلية</small></div>
          <div className="stats"><div><small>المبالغ المستحقة لك</small><b>{owed}</b></div><div><small>المبالغ المستحقة عليك</small><b>{payable}</b></div></div>
          <button className="primary full" disabled={busy} onClick={()=>{clearDebtForm();setInstallmentFocus(undefined);navigateSection("installment-sales")}}>أقساط المبيعات</button>
          <button className="secondary full" disabled={busy} onClick={()=>{clearDebtForm();navigateSection("reports")}}>عرض التقارير المالية</button>
          <section className="panel"><h2>آخر العمليات</h2>{ledger.entries.length===0?<p className="muted">لا توجد عمليات بعد. أضف محفظة أولًا، ثم سجّل الإيرادات والمصروفات.</p>:ledger.entries.slice(-6).reverse().map(e=><div className="item" key={e.id}><span>{e.kind==="income"?"إيراد":"مصروف"} — {ledger.wallets.find(w=>w.id===e.walletId)?.name}<small>{e.note||e.date}</small></span><b>{fmt(e.amountMinor)}</b></div>)}</section>
        </>}
        {tab === "installment-sales" && <section className="panel">
          <button className="secondary full" disabled={busy} onClick={()=>navigateSection(saleFromEntry ? "entries" : "home")}>{saleFromEntry ? "العودة إلى الحركات المالية" : "العودة إلى الرئيسية"}</button>
          <LocalInstallments today={today()} focusPlanId={installmentFocus} startCreate={saleFromEntry}
          records={opened.current?.purchaseInstallments ?? []}
          save={change => action(async () => {
            const session = opened.current;
            if (!session) throw new Error("افتح الخزنة أولًا.");
            const nextPlans = change(session.purchaseInstallments ?? []);
            await commit(session.ledger, false, nextPlans);
          }, true)} /></section>}
        {tab === "reports" && <LocalReports entries={ledger.entries} categories={ledger.categories ?? []} onBack={()=>{clearDebtForm();navigateSection("home")}}/>}
        {tab === "wallets" && <section className="panel"><h2><Wallet size={22}/> المحافظ</h2>
          <Field label="اسم المحفظة"><input value={name} maxLength={180} onChange={e=>setName(e.target.value)}/></Field>
          <Field label="رصيد افتتاحي بالريال (اختياري)"><input inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field>
          <button className="primary full" disabled={busy} onClick={addWallet}><Plus size={18}/> إضافة محفظة</button>
          {ledger.wallets.map(w=><div className="item" key={w.id}><span>{w.name}</span><b>{fmt(balances.walletMinor.get(w.id) ?? 0)}</b></div>)}
          {ledger.wallets.length >= 2 && <details ref={transferDetails}>
            <summary>تحويل بين المحافظ</summary>
            {editingTransfer && <p role="status">تعديل تحويل قائم — لن تُنشأ حركة إضافية.</p>}
            <p>تسجيل محلي فقط، لا ينفذ تحويلًا بنكيًا ولا يدخل في الإيرادات والمصروفات. قد يصبح الرصيد سالبًا.</p>
            <Field label="من محفظة"><select disabled={busy} value={transferFrom} onChange={e=>{setTransferFrom(e.target.value);if(e.target.value===transferTo)setTransferTo("");}}><option value="">اختر المصدر</option>{ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
            <Field label="إلى محفظة"><select disabled={busy} value={transferTo} onChange={e=>setTransferTo(e.target.value)}><option value="">اختر الوجهة</option>{ledger.wallets.filter(w=>w.id!==transferFrom).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
            <Field label="مبلغ التحويل بالريال"><input disabled={busy} inputMode="decimal" value={transferAmount} onChange={e=>setTransferAmount(e.target.value)}/></Field>
            <Field label="تاريخ التحويل"><input disabled={busy} type="date" value={transferDate} onChange={e=>setTransferDate(e.target.value)}/></Field>
            <Field label="بيان التحويل"><input disabled={busy} maxLength={400} value={transferNote} onChange={e=>setTransferNote(e.target.value)}/></Field>
            <button className="primary full" disabled={busy||!transferFrom||!transferTo||transferFrom===transferTo||!transferAmount.trim()} onClick={addTransfer}>{editingTransfer ? "حفظ تعديل التحويل" : "حفظ التحويل محليًا"}</button>
            {editingTransfer && <button className="secondary full" disabled={busy} onClick={clearTransferForm}>إلغاء تعديل التحويل</button>}
          </details>}
          {!!ledger.transfers?.length && <><h3>التحويلات الداخلية</h3>{ledger.transfers.slice().reverse().map(t=><div key={t.id}>
            <div className="item"><span>من {ledger.wallets.find(w=>w.id===t.fromWalletId)?.name} إلى {ledger.wallets.find(w=>w.id===t.toWalletId)?.name}<small>{t.date}{t.note ? " • "+t.note : ""}</small></span><b>{fmt(t.amountMinor)}</b></div>
            {/* Keep the same two accessible button nodes in the row. The original
                delete button becomes cancel, never confirm (including a double tap). */}
            <button className={deletingTransfer===t.id ? "danger" : "secondary"}
              disabled={busy||(deletingTransfer!==null&&deletingTransfer!==t.id)}
              onClick={()=>deletingTransfer===t.id ? confirmTransferDelete(t.id) : beginTransferEdit(t)}>
              {deletingTransfer===t.id ? "تأكيد حذف التحويل" : "تعديل التحويل"}
            </button>{" "}
            <button className={deletingTransfer===t.id ? "secondary" : "subtle"}
              disabled={busy||(deletingTransfer!==t.id&&(editingTransfer!==null||deletingTransfer!==null))}
              onClick={()=>deletingTransfer===t.id ? setDeletingTransfer(null) : setDeletingTransfer(t.id)}>
              {deletingTransfer===t.id ? "إلغاء الحذف" : "حذف التحويل"}
            </button>
            {deletingTransfer===t.id && <p>هل تريد حذف تحويل {fmt(t.amountMinor)}؟ سيُلغى أثره على الرصيدين معًا.</p>}
          </div>)}</>}
        </section>}
        {tab === "entries" && <section className="panel">
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:"8px 12px",marginBottom:16}}>
            <h2 style={{margin:0}}><ArrowUpRight size={22}/> الحركات المالية</h2>
            {editingEntry === null && <button type="button" className="secondary" style={{fontSize:13,padding:"6px 10px"}}
              disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null}
              onClick={()=>{setInstallmentFocus(undefined);setSaleFromEntry(true);navigateSection("installment-sales");}}>
              بيع بالتقسيط
            </button>}
          </div>
          <div ref={entryForm} style={{scrollMarginTop:100}}>
            {editingEntry !== null && <p role="status">تعديل حركة قائمة — لن تُنشأ حركة إضافية.</p>}
            <Field label="المحفظة"><select disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} value={wallet} onChange={e=>setWallet(e.target.value)}><option value="">اختر محفظة</option>{ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
            <Field label="النوع"><select disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} value={kind} onChange={e=>{setKind(e.target.value as "income"|"expense");setEntryCategory("");}}><option value="expense">مصروف</option><option value="income">إيراد</option></select></Field>
            {!!ledger.categories?.some(c=>c.kind===kind) && <Field label="التصنيف (اختياري)"><select disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} value={entryCategory} onChange={e=>setEntryCategory(e.target.value)}><option value="">غير مصنف</option>{ledger.categories.filter(c=>c.kind===kind).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
            <Field label="المبلغ بالريال"><input disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field>
            <Field label="التاريخ"><input disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field>
            <Field label="البيان"><input disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} value={note} maxLength={400} onChange={e=>setNote(e.target.value)}/></Field>
            <button className="primary full" disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null||!wallet||!amount.trim()} onClick={addEntry}><Save size={18}/> {editingEntry!==null?"حفظ تعديل الحركة":"حفظ الحركة محليًا"}</button>
            <button className="secondary full" disabled={busy||!!editingCategory||!!deletingCategory||deletingEntry!==null} onClick={clearEntryForm}>{editingEntry!==null?"إلغاء التعديل":"مسح نموذج الحركة"}</button>
          </div>
          {!!ledger.entries.length && <h3>سجل الحركات المالية</h3>}
          {ledger.entries.slice().reverse().map(e=><div key={e.id}>
            <div className="item"><span>{e.kind==="income"?"إيراد":"مصروف"} — {ledger.wallets.find(w=>w.id===e.walletId)?.name}<small>{e.date}{e.categoryId?" • "+ledger.categories?.find(c=>c.id===e.categoryId)?.name:""}{e.note?" • "+e.note:""}</small></span><b>{fmt(e.amountMinor)}</b></div>
            <button className={deletingEntry===e.id?"danger":"secondary"} disabled={busy||!!editingCategory||!!deletingCategory||(deletingEntry!==null&&deletingEntry!==e.id)||(editingEntry!==null&&editingEntry!==e.id)}
              onClick={()=>deletingEntry===e.id?confirmEntryDelete(e.id):editingEntry===e.id?clearEntryForm():beginEntryEdit(e)}>{deletingEntry===e.id?"تأكيد حذف الحركة":editingEntry===e.id?"إلغاء تعديل الحركة":"تعديل الحركة"}</button>{" "}
            <button className={deletingEntry===e.id?"secondary":"subtle"} disabled={busy||!!editingCategory||!!deletingCategory||(deletingEntry!==e.id&&(editingEntry!==null||deletingEntry!==null))}
              onClick={()=>deletingEntry===e.id?setDeletingEntry(null):setDeletingEntry(e.id)}>{deletingEntry===e.id?"إلغاء حذف الحركة":"حذف الحركة"}</button>
            {deletingEntry===e.id && <p>هل تريد حذف {e.kind==="income"?"إيراد":"مصروف"} {fmt(e.amountMinor)}؟ سيُعكس أثره على المحفظة والتقارير.</p>}
          </div>)}
          <details>
            <summary>إدارة التصنيفات المالية</summary>
            <p>التصنيفات اختيارية. لا تغير رصيد المحفظة، ولا يمكن حذف تصنيف مرتبط بحركات.</p>
            <Field label="نوع التصنيف"><select value={categoryKind} disabled={busy||!!editingCategory||!!deletingCategory||!!editingEntry||!!deletingEntry} onChange={e=>setCategoryKind(e.target.value as LocalCategory["kind"])}><option value="expense">مصروف</option><option value="income">إيراد</option></select></Field>
            <Field label="اسم التصنيف"><input value={categoryName} maxLength={180} disabled={busy||!!deletingCategory||!!editingEntry||!!deletingEntry} onChange={e=>setCategoryName(e.target.value)}/></Field>
            <button className="primary full" disabled={busy||!!deletingCategory||!!editingEntry||!!deletingEntry||!categoryName.trim()} onClick={saveCategory}>{editingCategory?"حفظ اسم التصنيف":"إضافة تصنيف"}</button>
            <button className="secondary full" disabled={busy} onClick={clearCategoryForm}>مسح نموذج التصنيف</button>
            {ledger.categories?.map(c=><div key={c.id}>
              <div className="item"><span>{c.name}<small>{c.kind==="income"?"إيراد":"مصروف"}</small></span></div>
              <button className={deletingCategory===c.id?"danger":"secondary"} disabled={busy||!!editingEntry||!!deletingEntry||!!editingCategory||(deletingCategory!==null&&deletingCategory!==c.id)} onClick={()=>deletingCategory===c.id?confirmCategoryDelete(c.id):(setEditingCategory(c.id),setCategoryName(c.name),setCategoryKind(c.kind))}>{deletingCategory===c.id?"تأكيد حذف التصنيف":"تعديل التصنيف"}</button>{" "}
              <button className="secondary" disabled={busy||!!editingCategory||!!editingEntry||!!deletingEntry||(deletingCategory!==null&&deletingCategory!==c.id)||(deletingCategory!==c.id&&ledger.entries.some(e=>e.categoryId===c.id))} onClick={()=>setDeletingCategory(deletingCategory===c.id?null:c.id)}>{deletingCategory===c.id?"إلغاء حذف التصنيف":"حذف التصنيف"}</button>
              {ledger.entries.some(e=>e.categoryId===c.id)&&<small>مرتبط بحركات مالية</small>}
            </div>)}
          </details>
        </section>}
        {tab === "debts" && <section className="panel"><h2><HandCoins size={22}/> الديون والتسويات</h2>
          <p className="muted">إقرار الدين لا يغيّر النقد. التحصيل أو السداد يغيّر المحفظة مرة واحدة ولا يُسجل دخلًا أو مصروفًا. عكس التسوية بالكامل يُضاف كسجل مستقل ولا يمحو الحركة الأصلية؛ لتصحيح مبلغ مختلف اعكس السجل كاملًا ثم سجّل المبلغ الصحيح.</p>
          <div className="stats"><div><small>ديون عادية مستحقة لك</small><b>{owed}</b></div><div><small>ديون عادية مستحقة عليك</small><b>{payable}</b></div></div>
          <InstallmentDebtSummary records={opened.current?.purchaseInstallments ?? []} today={today()}
            followPlan={id => <button type="button" className="rasd-sales-control" disabled={busy} onClick={()=>{
              clearDebtForm();setInstallmentFocus(id);navigateSection("installment-sales");
            }}>متابعة في الأقساط</button>} />
          {debtSummary === null && <p role="alert">إجماليات الديون خارج حدود الدقة. راجع السجلات قبل اعتماد الأرقام.</p>}
          {planDebt ? <div ref={debtForm} style={{scrollMarginTop:100}} role="region" aria-label="إدارة خطة الأقساط">
            <h3>خطة الأقساط — {planDebt.person}</h3>
            <p className="muted">الأقساط جدول استحقاق فقط. لا تُنشئ حركة نقدية. يُوزع صافي التسويات الحالية على الأقدم أولًا.</p>
            <Field label="عدد الأقساط الشهرية (1–600)"><input disabled={busy||planRemoveConfirm} inputMode="numeric" maxLength={3} value={planCount} onChange={e=>setPlanCount(e.target.value)}/></Field>
            <Field label="تاريخ أول قسط"><input disabled={busy||planRemoveConfirm} type="date" value={planFirstDue} onChange={e=>setPlanFirstDue(e.target.value)}/></Field>
            <button className="primary full" disabled={busy||planRemoveConfirm||!planCount||!planFirstDue} onClick={saveInstallmentPlan}><Save size={18}/> {savedPlan?"حفظ تعديل خطة الأقساط":"حفظ خطة الأقساط"}</button>
            {savedPlan && <>
              <h4>الجدول المحفوظ ({savedPlan.count})</h4>
              <p className="muted">المدفوع والمتبقي محسوبان من التسويات الحالية، وليس من تاريخ استحقاق القسط.</p>
              {installmentRows.map(p=><div className="item" key={p.number}><span>القسط {p.number} • {p.dueDate}<small>الأصل {fmt(p.amountMinor)} • المدفوع {fmt(p.paidMinor)} • {p.status==="paid"?"مسدد":p.status==="overdue"?"متأخر":p.status==="partial"?"مسدد جزئيًا":"غير مسدد"}</small></span><b>المتبقي {fmt(p.remainingMinor)}</b></div>)}
              {planRemoveConfirm ? <div><p>إزالة الجدول فقط؟ يبقى الدين وجميع التسويات والأرصدة دون تغيير.</p><button className="danger full" disabled={busy} onClick={deleteInstallmentPlan}>تأكيد إزالة خطة الأقساط</button><button className="secondary full" disabled={busy} onClick={()=>setPlanRemoveConfirm(false)}>إلغاء الإزالة</button></div> : <button className="secondary full" disabled={busy} onClick={()=>setPlanRemoveConfirm(true)}>إزالة خطة الأقساط</button>}
            </>}
            <button className="secondary full" disabled={busy} onClick={clearDebtForm}>العودة إلى الديون</button>
          </div> : <>
          <div ref={debtForm} style={{scrollMarginTop:100}}>
            <p role="status">{reversingSettlement!==null ? "عكس التسوية المحددة بالكامل مع حفظ السبب والسجل الأصلي." : settlingDebt!==null ? "تسجيل سداد للدين المحدد. لن يُسجل كدخل أو مصروف." : editingDebt!==null ? "تعديل إقرار دين قائم." : "إقرار دين جديد."}</p>
            {/* Reuse mounted controls in all debt modes: Android WebView can omit
                newly inserted conditional controls from its accessibility tree. */}
            <Field label="اسم الطرف"><input disabled={busy||deletingDebt!==null||settlingDebt!==null||reversingSettlement!==null} value={activeDebt?.person??name} maxLength={180} onChange={e=>setName(e.target.value)}/></Field>
            <Field label={settlingDebt!==null?(activeDebt?.direction==="owed_to_me"?"المحفظة المستلمة":"المحفظة التي سيتم السداد منها"):"نوع الدين"}>
              <select disabled={busy||deletingDebt!==null||reversingSettlement!==null||(settlingDebt===null&&editingDebt!==null&&ledger.settlements!==undefined&&ledger.settlements.some(p=>p.debtId===editingDebt))}
                value={settlingDebt!==null?settlementWallet:direction} onChange={e=>settlingDebt!==null?setSettlementWallet(e.target.value):setDirection(e.target.value as "owed_to_me"|"i_owe")}>
                {settlingDebt!==null?ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>):<><option value="owed_to_me">مستحق لي</option><option value="i_owe">مستحق عليّ</option></>}
              </select>
            </Field>
            <Field label={settlingDebt!==null?"مبلغ السداد بالريال":"المبلغ الأصلي بالريال"}><input disabled={busy||deletingDebt!==null||reversingSettlement!==null} value={settlingDebt!==null?settlementAmount:reversingPayment?formatReportMinor(reversingPayment.amountMinor).replace(/,/g,"").replace(" ر.س",""):amount} inputMode="decimal" onChange={e=>settlingDebt!==null?setSettlementAmount(e.target.value):setAmount(e.target.value)}/></Field>
            <Field label={settlingDebt!==null?"تاريخ السداد":"الاستحقاق (اختياري)"}><input disabled={busy||deletingDebt!==null||reversingSettlement!==null} type="date" value={settlingDebt!==null?settlementDate:dueDate} onChange={e=>settlingDebt!==null?setSettlementDate(e.target.value):setDueDate(e.target.value)}/></Field>
            <Field label={reversingSettlement!==null?"سبب عكس التسوية":settlingDebt!==null?"ملاحظة التسوية":"ملاحظات"}><input disabled={busy||deletingDebt!==null} value={settlingDebt!==null||reversingSettlement!==null?settlementNote:note} maxLength={400} onChange={e=>settlingDebt!==null||reversingSettlement!==null?setSettlementNote(e.target.value):setNote(e.target.value)}/></Field>
            <button className={reversingSettlement!==null?"danger full":"primary full"} disabled={busy||deletingDebt!==null||(reversingSettlement!==null?!reversingPayment||!settlementNote.trim():settlingDebt!==null?!settlementWallet||!settlementAmount.trim():!name.trim()||!amount.trim())}
              onClick={()=>{if(reversingSettlement!==null){if(reversingPayment)confirmSettlementReversal(reversingPayment.debtId,reversingPayment.id);}else if(settlingDebt!==null)saveDebtSettlement(settlingDebt);else addDebt();}}><Save size={18}/> {reversingSettlement!==null?"تأكيد عكس التسوية وإضافة سجل":settlingDebt!==null?"تسجيل السداد محليًا":editingDebt?"حفظ تعديل الدين":"حفظ الدين"}</button>
            <button className="secondary full" disabled={busy||deletingDebt!==null} onClick={clearDebtForm}>{reversingSettlement!==null?"إلغاء العكس":settlingDebt!==null?"إلغاء السداد":editingDebt?"إلغاء التعديل":"مسح النموذج"}</button>
          </div>
          {ledger.debts.slice().reverse().map(d=>{
            const history = ledger.settlements!==undefined ? ledger.settlements.filter(p=>p.debtId===d.id) : [];
            const reversedIds = new Set(history.filter(p=>p.reversesId).map(p=>p.reversesId!));
            const outstanding = debtOutstandingMinor(ledger,d.id);
            const plan = ledger.installmentPlans?.find(p=>p.debtId===d.id);
            return <div key={d.id}>
              <div className="item"><span>{d.person}<small>{d.direction==="owed_to_me"?"مستحق لي":"مستحق عليّ"} • الأصل {fmt(d.amountMinor)}{d.dueDate?" • "+d.dueDate:""}{d.note?" • "+d.note:""}</small><small>المتبقي {fmt(outstanding)}</small></span><b>{fmt(outstanding)}</b></div>
              <button className="secondary" disabled={busy||editingDebt!==null||deletingDebt!==null||settlingDebt!==null||reversingSettlement!==null||outstanding===0||ledger.wallets.length===0}
                onClick={()=>beginDebtSettlement(d)}>{outstanding===0?"مسدد بالكامل":d.direction==="owed_to_me"?"تسجيل تحصيل":"تسجيل سداد"}</button>{" "}
              <button className={editingDebt===d.id?"primary":"secondary"} disabled={busy||deletingDebt!==null||settlingDebt!==null||reversingSettlement!==null||(editingDebt!==null&&editingDebt!==d.id)}
                onClick={()=>editingDebt===d.id?clearDebtForm():beginDebtEdit(d)}>{editingDebt===d.id?"إلغاء التعديل":"تعديل الدين"}</button>{" "}
              <button className="secondary" disabled={busy||history.length>0||!!plan||editingDebt!==null||settlingDebt!==null||reversingSettlement!==null||(deletingDebt!==null&&deletingDebt!==d.id)}
                onClick={()=>setDeletingDebt(deletingDebt===d.id?null:d.id)}>{deletingDebt===d.id?"إلغاء الحذف":"حذف الدين"}</button>
              <button className="secondary" disabled={busy||editingDebt!==null||deletingDebt!==null||settlingDebt!==null||reversingSettlement!==null} onClick={()=>openInstallmentPlan(d)}>{plan?`إدارة الأقساط (${plan.count})`:"إنشاء خطة أقساط"}</button>
               {plan && <small>أزل خطة الأقساط قبل حذف الدين أو تغيير أصله أو اتجاهه.</small>}
               {history.length>0 && <small>يوجد سجل تسويات؛ لا يمكن حذف الدين أو تغيير اتجاهه حفاظًا على الأثر المالي.</small>}
              {deletingDebt===d.id && <div><p>حذف إقرار الدين نهائيًا؟ لا توجد تسويات مرتبطة به.</p><button className="danger" disabled={busy} onClick={()=>confirmDebtDelete(d.id)}>تأكيد حذف الدين</button></div>}
              {history.length>0 && <div>
                <h4>سجل التسويات</h4>
                {history.map(p=>{
                  const walletName=ledger.wallets.find(w=>w.id===p.walletId)?.name??"محفظة غير معروفة";
                  const alreadyReversed=!p.reversesId&&reversedIds.has(p.id);
                  return <div className="item" key={p.id}>
                    <span>{p.reversesId?"عكس تسوية":"تسوية"} • {fmt(p.amountMinor)}<small>{walletName} • {p.date}{p.note?" • "+p.note:""}{alreadyReversed?" • تم عكسها":""}</small></span>
                    {!p.reversesId&&!alreadyReversed && <button className={reversingSettlement===p.id?"danger":"secondary"} disabled={busy||settlingDebt!==null||editingDebt!==null||deletingDebt!==null||(reversingSettlement!==null&&reversingSettlement!==p.id)}
                      onClick={()=>{setReversingSettlement(reversingSettlement===p.id?null:p.id);setSettlementNote("");}}>{reversingSettlement===p.id?"إلغاء العكس":`عكس التسوية بالكامل ${fmt(p.amountMinor)}`}</button>}
                  </div>;
                })}
              </div>}
            </div>;
          })}
          </>}
        </section>}
        {tab === "backup" && <section className="panel"><h2><FileDown size={22}/> النسخ الاحتياطي والاستعادة</h2>
          {supportsAppLockPlatform() && <section className="app-lock-controls">
            <h3>رمز ونمط رصد المستقلان</h3>
            <p>اختصار اختياري على هذا الجهاز فقط؛ لا يغني عن كلمة المرور أو رمز الاسترداد. يحتاج حماية Keystore عتادية.</p>
            <Field label="وسيلة الدخول"><select disabled={busy} value={appLockMethod} onChange={e=>{clearAppLockForm();setAppLockMethod(e.target.value as AppLockMethod)}}>
              <option value="pin">رمز PIN (6–12 رقمًا)</option><option value="pattern">نمط (6 نقاط على الأقل)</option>
            </select></Field>
            <p>{appLockStatus[appLockMethod].blocked?"متوقف — أعد الإعداد بكلمة المرور":appLockStatus[appLockMethod].enabled?"مفعّل":"غير مفعّل"}</p>
            <Field label="كلمة المرور الرئيسية الحالية"><input type="password" autoComplete="current-password" value={appLockMaster} onChange={e=>setAppLockMaster(e.target.value)}/></Field>
            {appLockMethod==="pin" ? <>
              <Field label="الرمز الجديد"><input type="password" inputMode="numeric" autoComplete="off" maxLength={12} value={appLockSecret} onChange={e=>setAppLockSecret(e.target.value)}/></Field>
              <Field label="تأكيد الرمز"><input type="password" inputMode="numeric" autoComplete="off" maxLength={12} value={appLockConfirm} onChange={e=>setAppLockConfirm(e.target.value)}/></Field>
            </> : <div key={appLockEpoch}>
              <AppPatternGrid value={appLockSecret} onChange={setAppLockSecret} disabled={busy} label="ارسم النمط الجديد"/>
              <AppPatternGrid value={appLockConfirm} onChange={setAppLockConfirm} disabled={busy} label="أعد رسم النمط للتأكيد"/>
            </div>}
            <button className="secondary full" disabled={busy||!appLockMaster||appLockSecret!==appLockConfirm||!validAppCredential(appLockMethod,appLockSecret)} onClick={()=>configureAppLock(false)}>حفظ أو تغيير وسيلة الدخول</button>
            {appLockStatus[appLockMethod].enabled && <button className="danger full" disabled={busy||!appLockMaster} onClick={()=>configureAppLock(true)}>إلغاء وسيلة الدخول</button>}
            <hr/>
          </section>}
          <h3>قفل Android والبصمة / الوجه</h3>
          {deviceAccess.supported ? <>
            <p>يمكنك فتح خزنة رصد باستخدام بصمة قوية أو قفل شاشة Android (رمز أو نمط أو كلمة مرور). Android Keystore وحده يحتفظ بمفتاح الفتح المشفر؛ لا نخزّن بصمتك أو رمز قفل هاتفك.</p>
            <Field label="كلمة المرور الرئيسية لإعداد قفل الجهاز"><input type="password" autoComplete="current-password" value={deviceMaster} onChange={e=>setDeviceMaster(e.target.value)}/></Field>
            {deviceAccess.matchesVault ?
              <button className="secondary full" disabled={busy||!deviceMaster} onClick={()=>configureDeviceUnlock(true)}>إلغاء فتح قفل الجهاز</button> :
              <button className="secondary full" disabled={busy||!deviceMaster} onClick={()=>configureDeviceUnlock(false)}>
                <ShieldCheck size={18}/> تفعيل فتح قفل الجهاز
              </button>}
          </> : <p className="muted">لفتح رصد بالبصمة أو قفل الجهاز، تحتاج Android 11 أو أحدث وقفل شاشة آمنًا مفعّلًا. سيظل الدخول بكلمة المرور الرئيسية متاحًا.</p>}
          <hr/>
          <p>الملف المُصدّر مشفّر بالكامل، ويمكنك اختيار Google Drive أو تطبيق الملفات في نافذة مشاركة Android. لا تتم أي مزامنة تلقائية.</p>
          {supportsDocumentExport() && <>
            <button className="primary full" disabled={busy||!file} onClick={saveBackupDocument}><FileDown size={18}/> حفظ نسخة مشفرة مباشرة</button>
            <p className="muted">اختر المجلد عبر منتقي Android. يتحقق رصد من إعادة قراءة الملف بعد الكتابة. لا يطلب إذن الوصول العام إلى الملفات.</p>
          </>}
          <button className="primary full" disabled={busy||!file} onClick={()=>void action(async()=>{if(!fileRef.current)throw Error("الخزنة مغلقة");await shareEncryptedBackup(fileRef.current);setInfo("تم فتح نافذة المشاركة. تأكد بنفسك من حفظ الملف في المكان المختار.");})}><FileDown size={18}/> تصدير نسخة مشفرة</button>
          <hr/>
          {supportsDocumentExport() && <>
            <h3>مجلد النسخ الدورية</h3>
            <p className="muted">اختيار المجلد يحفظ إذن القراءة والكتابة فقط. يمكنك إلغاء الإذن دون حذف أي نسخة موجودة.</p>
            <p>{folderStatus === "granted" ? "إذن المجلد محفوظ" : folderStatus === "revoked" ? "إذن المجلد غير متاح؛ ألغِه ثم اختر مجلدًا جديدًا" : folderStatus === "none" ? "لم يُحدد مجلد" : "حالة الإذن غير مؤكدة"}</p>
            {folderStatus === "granted" && <button className="secondary full" disabled={busy||!file} onClick={saveToChosenFolder}>حفظ نسخة في المجلد الآن</button>}
            {folderStatus === "none"
              ? <button className="secondary full" disabled={busy} onClick={()=>manageBackupFolder(false)}>اختيار مجلد النسخ</button>
              : <button className="secondary full" disabled={busy} onClick={()=>manageBackupFolder(true)}>إلغاء إذن مجلد النسخ</button>}
            {folderStatus === "granted" && <>
              <hr/>
              <h3>النسخ الدوري الاختياري</h3>
              <p className="muted">يتطلب موافقتك الصريحة. ينشئ رصد نسخة مشفرة مستقلة أولية ثم يطلب من Android تكرارها يوميًا أو أسبوعيًا. التنفيذ يعتمد على قيود النظام والمزوّد؛ لا يضمن توقيتًا دقيقًا ولا يزامن Google Drive تلقائيًا. قد يبقى ملف جزئي إذا أوقفت النسخ أثناء الكتابة؛ اعتمد فقط نسخة أكد رصد اكتمالها.</p>
              <p role="status">{periodicConsent?.enabled
                ? periodicConsent.schedulerActive ? "النسخ الدوري مفعّل والجدولة مسجلة في Android." : "الموافقة محفوظة لكن الجدولة غير نشطة؛ أعد تفعيلها."
                : periodicConsent ? "النسخ الدوري متوقف." : "جار التحقق من حالة الجدولة…"}</p>
              {periodicConsent?.lastVerifiedAt != null && <p className="muted">آخر نسخة دورية مؤكدة: {new Date(periodicConsent.lastVerifiedAt).toLocaleString("ar-SA")}</p>}
              {periodicConsent?.lastAttemptAt != null && (periodicConsent.lastVerifiedAt == null || periodicConsent.lastAttemptAt > periodicConsent.lastVerifiedAt) &&
                <p className="muted" role="status">توجد محاولة أحدث لم يُؤكد اكتمالها بعد؛ سيعيد Android المحاولة وفق سياسة التأخير.</p>}
              <Field label="تواتر النسخ"><select disabled={busy} value={periodicInterval} onChange={e=>setPeriodicInterval(e.target.value as "daily"|"weekly")}>
                <option value="daily">يوميًا</option><option value="weekly">أسبوعيًا</option>
              </select></Field>
              <button className="primary full" disabled={busy||!file||!periodicConsent} onClick={()=>managePeriodicBackup(true)}>تفعيل أو تحديث النسخ الدوري</button>
              {periodicConsent?.enabled && <button className="danger full" disabled={busy} onClick={()=>managePeriodicBackup(false)}>إيقاف النسخ الدوري</button>}
            </>}
            <hr/>
          </>}
          <h3>تغيير كلمة المرور الرئيسية</h3>
          <Field label="كلمة المرور الحالية"><input type="password" autoComplete="current-password" value={currentMaster} onChange={e=>setCurrentMaster(e.target.value)}/></Field>
          <Field label="الجديدة (12 حرفًا على الأقل)"><input type="password" value={password} onChange={e=>setPassword(e.target.value)}/></Field>
          <Field label="تأكيد الجديدة"><input type="password" value={verify} onChange={e=>setVerify(e.target.value)}/></Field>
          <button className="secondary full" disabled={busy} onClick={changePassword}><KeyRound size={18}/> تغيير كلمة المرور</button>
          <hr/><h3>استيراد نسخة مشفرة</h3>
          <p>الاستيراد يستبدل بيانات الخزنة المحلية الحالية بعد فك تشفير النسخة وتأكيدك. خذ نسخة احتياطية من بياناتك الحالية أولًا.</p>
          <input aria-label="اختيار ملف نسخة رصد" className="file-picker" type="file" disabled={busy} accept=".rasd,.json,application/json" onChange={e=>void chooseBackup(e)} />
          {importForm}
          {safetyPresent && <>
            <hr/><h3>نسخة الأمان قبل الاستعادة</h3>
            <p>نسخة مستقلة مشفرة من الخزنة السابقة. لا تُحذف بالحفظ العادي. تحتاج كلمة مرورها القديمة أو رمز استردادها عند استعادتها.</p>
            <Field label="كلمة المرور الرئيسية الحالية"><input disabled={busy} type="password" value={safetyMaster} onChange={e=>setSafetyMaster(e.target.value)}/></Field>
            <button className="secondary full" disabled={busy||!safetyMaster} onClick={()=>manageSafetyCopy(false)}><FileDown size={18}/> تصدير نسخة الأمان</button>
            {safetyShareOpened && <>
              <p>بعد التأكد من وجود الملف خارج التطبيق، يمكنك تحرير مكان نسخة الأمان للاستعادة التالية.</p>
              <Field label="اكتب «حفظت النسخة» بعد التحقق من حفظها"><input disabled={busy} value={safetyConfirmation} onChange={e=>setSafetyConfirmation(e.target.value)}/></Field>
              <button className="danger full" disabled={busy||!safetyMaster||safetyConfirmation.trim()!=="حفظت النسخة"} onClick={()=>manageSafetyCopy(true)}>تحرير نسخة الأمان المحلية</button>
            </>}
          </>}
        </section>}
      </>}
      {(stage==="setup"||stage==="locked") && <details className="panel secondary-panel">
        <summary>لدي نسخة رصد محلية مشفرة وأريد استعادتها</summary>
        <p>ملف <code>.rasd</code> الناتج من هذه النسخة المحلية فقط. لا يمكن استيراد نسخة Supabase القديمة تلقائيًا.</p>
        <input aria-label="اختيار ملف نسخة رصد" className="file-picker" type="file" disabled={busy} accept=".rasd,.json,application/json" onChange={e=>void chooseBackup(e)}/>
        {importForm}
      </details>}
    </main>
    {stage === "open" && <nav className="bottom-tabs" aria-label="تنقل رصد المحلي">
      {([["home","الرئيسية",Wallet],["wallets","المحافظ",Wallet],["entries","الحركات",ArrowDownLeft],["debts","الديون",HandCoins],["backup","النسخ",FileDown]] as const).map(([id,label,Icon])=>
        <button key={id} aria-label={"تبويب "+label} aria-current={tab===id?"page":undefined} onClick={()=>{if(busyRef.current)return;clearAppLockForm();clearImport();setCurrentMaster("");setDeviceMaster("");setPassword("");setVerify("");clearEntryForm();clearCategoryForm();clearDebtForm();navigateSection(id);setError("");setInfo("");setName("");setAmount("");setNote("")}} className={tab===id?"active":""}><Icon size={20}/><span>{label}</span></button>
      )}
    </nav>}
    <footer>رصد — خزنة محلية مشفرة • إصدار تجريبي مستقل • لا يستخدم خادمًا لحفظ البيانات</footer>
  </div>;
}
function Field({label,children}:{label:string,children:React.ReactNode}) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
createRoot(document.getElementById("root")!).render(<OfflineRasd />);
