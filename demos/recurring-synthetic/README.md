# Synthetic recurring confirmation demo

Standalone Arabic demo using synthetic in-memory ledger only; not included in app builds and not an APK. No cloud, app account or browser persistence.

From the draft branch, build a single clickable file with `bun demos/recurring-synthetic/build.ts /tmp/rasd-recurring-demo.html`. Open that file in current Chromium with scripts enabled. To verify, run `node demos/recurring-synthetic/smoke.mjs /tmp/rasd-recurring-demo.html` with Playwright and Chromium available. Set `CHROMIUM_PATH` for a system Chromium installation.

Expected: changing the amount after review and then confirming creates no transaction. Review the new amount and confirm twice; only one transaction is posted. Reload discards the synthetic data. The demo imports the actual confirmation boundary; it does not implement template storage or integrate real ledger/session writes.
