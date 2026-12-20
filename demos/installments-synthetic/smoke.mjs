import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [360, 390]) {
    const page = await browser.newPage({ offline:true, viewport:{width,height:844} });
    const errors=[], requests=[];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {if (/^https?:/.test(r.url())) requests.push(r.url());});
    await page.goto(pathToFileURL(process.argv[2]).href);
    await page.getByText("إنشاء خطة أقساط", {exact:true}).click();
    await page.getByLabel("مرجع البيع الفريد").fill("DEMO-1");
    await page.getByLabel("العميل", {exact:true}).fill("عميل اختبار");
    await page.getByLabel("التاجر", {exact:true}).fill("تاجر اختبار");
    await page.getByLabel("السعر النقدي (ر.س)").fill("10000");
    await page.getByLabel("الدفعة المقدمة (ر.س)").fill("2000");
    await page.getByLabel("زيادة متفق عليها (%)").fill("5");
    await page.getByLabel("عدد الأقساط").fill("3");
    await page.getByRole("button",{name:"معاينة الجدول"}).click();
    const preview = page.getByRole("article",{name:"معاينة قبل الحفظ"});
    await preview.waitFor();
    const nf = new Intl.NumberFormat("ar-SA", { minimumFractionDigits:2, maximumFractionDigits:2 });
    const previewText = await preview.innerText();
    for (const amount of [10000,2000,8000,500,10500,8500]) assert.ok(previewText.includes(nf.format(amount)), String(amount));
    await page.getByRole("button",{name:"اعتماد وحفظ"}).click();
    await page.getByRole("heading",{name:"DEMO-1 · تاجر اختبار"}).waitFor();
    await page.getByLabel("الدفعة (ر.س)",{exact:true}).fill("3000");
    await page.getByRole("button",{name:"تسجيل الدفعة"}).dblclick();
    await page.getByText("تم تسجيل الدفعة للأقدم أولًا.", {exact:true}).waitFor();
    let result = await page.evaluate(() => JSON.parse(localStorage.getItem("rasd-synthetic-purchase-installments-v1")));
    assert.equal(result.length,1);
    assert.equal(result[0].plan.commands.length,1);
    assert.equal(result[0].plan.commands[0].amountMinor,300000);
    assert.equal(await page.locator("tbody tr").count(),3);
    assert.match(await page.locator("tbody tr").first().innerText(),/مسدد/);
    await page.reload();
    await page.getByRole("button",{name:/DEMO-1/}).click();
    assert.match(await page.locator("tbody tr").first().innerText(),/مسدد/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
    await page.close();
  }
  console.log("PASS: offline 360px/390px; preview, persisted plan, exact-once double click, oldest-first allocation, reload");
} finally { await browser.close(); }
