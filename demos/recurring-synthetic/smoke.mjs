import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

if (!process.argv[2]) throw new Error("Pass the built HTML file");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
  const requests = [], errors = [];
  page.on("request", r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(pathToFileURL(resolve(process.argv[2])).href);
  await page.locator("#review").click();
  await page.locator("#amount").fill("120");
  await page.locator("#confirm").click();
  await page.locator("#message").getByText("تغيّر الاستحقاق الدوري.", { exact: false }).waitFor();
  assert.equal(await page.locator("#count").textContent(), "0");
  assert.equal(await page.locator("#balance").textContent(), "1000");
  await page.locator("#review").click();
  await page.locator("#confirm").click();
  await page.getByText("تم تسجيل العملية التجريبية.", { exact: true }).waitFor();
  await page.locator("#confirm").click();
  await page.getByText("العملية مسجلة بالفعل.", { exact: false }).waitFor();
  assert.equal(await page.locator("#count").textContent(), "1");
  assert.equal(await page.locator("#balance").textContent(), "880");
  await page.reload();
  assert.equal(await page.locator("#count").textContent(), "0");
  assert.equal(await page.locator("#balance").textContent(), "1000");
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log("PASS: stale review rejected, retry charged once, restart reset, no network or page errors");
} finally { await browser.close(); }
