# PR #129: fail-closed encrypted vault writes, current-main acceptance

## Scope and source
Main verified at `478e78885cce0047b08206c1ec816c36193cc6ec`.
The previous #129 head was `b2b749afbf29c67233afbae1e5a87d654f8e64e6`,
base `e7a5224b35202d3f6ee1b39ed0f9e1416461c67a`; the 69 subsequent main
commits changed 19 documentation paths, not the vault source. This update
preserves the #129 branch, includes the current main tree and adds only this
session-admission fix. No force update, no merge to main, no release.

## Defect and changes
- Both public device save/recover APIs accepted omitted authorization with
  a default `() => true`. #129 previously extracted the helper but retained
  this fail-open default. All five real calls were located by full checkout:
  `native/main.tsx` confirm local candidate, commit financial ledger, confirm
  new vault, recovery-code password replacement, and change master password.
  Each already passed an explicit predicate. No other JS/TS call site was
  found; the API now requires an explicit function and demands a synchronous
  literal true result at queue admission. Missing, malformed, false,
  truthy non-boolean, promise and throwing callbacks cannot touch any slot.
- One production coordinator with injected *file adapter only* owns the
  shared queue, wraps actual commit/promote journal functions and is used
  by the native public exports. The same queue continues to serialize backup
  restore/safety copies. The existing transaction and encryption format
  are unchanged. A durable operation admitted before lock completes the
  crash-safe journal; the same captured authorization fences UI adoption.
- Capture epoch + session/file/selection identity before async work in all
  five real call sites, including password replacement and confirmation.
  A new unlock on the same file does not authorize old work. No deferred
  task recaptures the new session. Existing key zeroization remains.
- Production coordinator tests use actual AES-GCM encrypted synthetic vaults,
  password replacement/unlock, real journal writes/reads/promotion,
  and real session guard, with memory adapter to deterministically block
  at the file boundary. Tests prove no slot access after missing authority,
  queued stale password change preserving old bytes and credentials, stale
  decrypt key zeroing without touching new key, stale verified pending
  selection preserving every slot, and already-admitted write completing
  without stale UI authorization. The old three queue-helper tests are
  retained. No actual user's data, device, or external services involved.

## Verification
Local frozen Bun 1.4.4 install, 8/8 targeted tests incl. 5 coordinator
integration races, 412/412 full unit tests (72 files), typecheck,
ESLint 0 errors (399 existing/general warnings), native bundle build and
absence of cloud backend URLs. Tests inject the file adapter; they are not a
physical-phone security attestation or a UI-driven race injection on Android.

### Historical nine-job evidence, rather than a guessed list
The original [26 November roadmap at 8212b68](https://github.com/Ahmedmadni/balance-buddy-980/blob/8212b68/docs/RASD_ANDROID_LOCAL_ROADMAP.md)
explicitly records #48 as 9/9 on `9bc6a6521413b75561490b089b7bf38090380172`.
The workflows at that commit and the actual Actions jobs on the named SHA
show exactly:
1. [Regression 45792136091](https://github.com/Ahmedmadni/balance-buddy-980/actions/runs/45792136091): application, database, browser.
2. [Source Quality 45792135988](https://github.com/Ahmedmadni/balance-buddy-980/actions/runs/45792135988): quality, android-debug, android-smoke.
3. [Offline Android 45792135923](https://github.com/Ahmedmadni/balance-buddy-980/actions/runs/45792135923): offline-core, offline-apk, offline-smoke.

This recovers the documented historical **nine named CI jobs** from the
actual source rather than assuming today's count. Today's two additional
offline-debt-smoke and offline-installment-smoke jobs make 11. Verify each
named job, all three workflows and the new integration tests on the exact
PR head. This does not establish any separate private release procedure,
physical handset acceptance, signed APK/AAB, Drive/SAF on actual hardware,
or production database verification. Those remain outside this scoped
fix and require Muse/owner acceptance where applicable.

No production data, cloud sync, authentication policy, backups or signing
configuration modified. Do not merge/publish until Muse reviews the actual
head and checks.
