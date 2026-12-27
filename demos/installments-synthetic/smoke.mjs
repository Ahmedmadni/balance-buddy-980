import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [320, 360, 390]) {
    const page = await browser.newPage({ offline:true, viewport:{width,height:844} });
    const errors=[], requests=[];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {if (/^https?:/.test(r.url())) requests.push(r.url());});
    await page.goto(pathToFileURL(process.argv[2]).href);
    // Old/restored future-dated plans must not block ordinary plan registration.
    await page.evaluate(() => localStorage.setItem("rasd-synthetic-purchase-installments-v1", JSON.stringify([{
      merchant: "تاجر لاحق",
      plan: { id:"future", createdDate:"2027-01-03", createCommandId:"future-created", commands:[],
        terms:{ saleId:"LATER-1",customerId:"عميل لاحق",saleMinor:10000,downPaymentMinor:0,markupBps:0,
          installmentCount:2,firstDueDate:"2027-01-03",cadence:"monthly" } },
    }])));
    await page.reload();
    await page.getByLabel("فلتر الخطط").selectOption("due");
    assert.equal(await page.getByRole("button",{name:/LATER-1/}).count(),0);
    await page.getByLabel("فلتر الخطط").selectOption("all");
    assert.equal(await page.getByRole("button",{name:/LATER-1/}).count(),1);
    await page.getByText("إنشاء خطة أقساط", {exact:true}).click();
    await page.getByLabel("مرجع البيع الفريد").fill("DEMO-1");
    await page.getByLabel("العميل", {exact:true}).fill("عميل اختبار");
    await page.getByLabel("التاجر", {exact:true}).fill("تاجر اختبار");
    const price = page.getByLabel("السعر النقدي (ر.س)");
    await price.fill("١٠٠٠٠");
    assert.equal(await price.inputValue(), "10000");
    await page.getByLabel("الدفعة المقدمة (ر.س)").fill("2000");
    await page.getByLabel("زيادة متفق عليها (%)").fill("5");
    await page.getByLabel("عدد الأقساط").fill("3");
    await page.getByRole("button",{name:"معاينة الجدول"}).click();
    const preview = page.getByRole("article",{name:"معاينة قبل الحفظ"});
    await preview.waitFor();
    const nf = new Intl.NumberFormat("en-US", { minimumFractionDigits:2, maximumFractionDigits:2 });
    const previewText = await preview.innerText();
    assert.doesNotMatch(previewText, /[٠-٩۰-۹]/);
    const schedule = preview.getByRole("region", {name:"جدول الأقساط"});
    await schedule.focus();
    assert.ok(await schedule.evaluate(el => document.activeElement === el));
    assert.ok(await schedule.evaluate(el => {
      if (el.scrollWidth <= el.clientWidth) return true;
      el.scrollLeft = -el.scrollWidth;
      const moved = el.scrollLeft !== 0;
      el.scrollLeft = 0;
      return moved;
    }));
    for (const amount of [10000,2000,8000,500,10500,8500]) assert.ok(previewText.includes(nf.format(amount)), String(amount));
    // Unsaved preview is distinct from registered plans; navigate only after confirmation.
    assert.equal(await page.locator(".rasd-sales-person").count(),0);
    await page.getByRole("button",{name:"اعتماد وحفظ"}).click();
    await page.getByRole("button",{name:"الديون",exact:true}).click();
    const person = page.locator(".rasd-sales-person");
    assert.equal(await person.count(),1);
    assert.equal(await person.locator("li").count(),1);
    assert.match(await person.innerText(), /تسجيل خطة/);
    assert.doesNotMatch(await page.locator("body").innerText(), /[٠-٩۰-۹]/);
    assert.ok((await person.innerText()).includes(nf.format(8500)));
    assert.equal(await page.locator("table").count(),0);
    await page.getByRole("button",{name:"متابعة في الأقساط"}).click();
    await page.getByRole("heading",{name:"DEMO-1 · تاجر اختبار"}).waitFor();
    await page.getByRole("button",{name:"تعديل قبل الدفعات"}).click();
    const merchant = page.locator("article").getByLabel("التاجر",{exact:true});
    assert.equal(await merchant.getAttribute("readonly"), "");
    assert.equal(await merchant.inputValue(), "تاجر اختبار");
    await page.getByRole("button",{name:"تعديل قبل الدفعات"}).click();
    const payment = page.getByLabel("الدفعة (ر.س)",{exact:true});
    await payment.fill("۵۰۰");
    assert.equal(await payment.inputValue(), "500");
    await page.getByRole("button",{name:"تسجيل الدفعة"}).dblclick();
    await page.getByText("تم تسجيل الدفعة للأقدم أولًا.", {exact:true}).waitFor();
    let result = await page.evaluate(() => JSON.parse(localStorage.getItem("rasd-synthetic-purchase-installments-v1")));
    assert.equal(result.length,2);
    const saved = result.find(row => row.plan.terms.saleId === "DEMO-1");
    assert.equal(saved.plan.commands.length,1);
    assert.equal(saved.plan.commands[0].amountMinor,50000);
    assert.equal(await page.locator("tbody tr").count(),3);
    assert.match(await page.locator("tbody tr").first().innerText(),/مسدد جزئيًا/);
    await page.getByRole("button",{name:"الديون",exact:true}).click();
    assert.equal(await person.locator("li").count(),1);
    assert.ok((await person.locator("h3").innerText()).includes(nf.format(8000)));
    await page.reload();
    await page.getByRole("button",{name:/DEMO-1/}).click();
    assert.match(await page.locator("tbody tr").first().innerText(),/مسدد جزئيًا/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
    await page.close();
  }
  console.log("PASS: offline 320px/360px/390px; Latin numbers in inputs, preview and debts; preview, persisted plan, exact-once double click, oldest-first allocation, reload");
} finally { await browser.close(); }
