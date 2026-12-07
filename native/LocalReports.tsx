import React, { useState } from "react";
import type { LocalEntry, LocalCategory } from "../src/lib/offline/ledger";
import {
  formatReportMinor, inclusiveReportEnd, localCivilDate, reportPreviewRange,
  summarizeReport, summarizeCategories, type ReportPeriod,
} from "../src/lib/offline/report-periods";

/** Read-only, mounted only while the local vault is open. No persistence or network. */
export function LocalReports({entries, categories, onBack}: {
  entries: readonly LocalEntry[]; categories: readonly LocalCategory[]; onBack: () => void;
}) {
  const [period, setPeriod] = useState<ReportPeriod>("weekly");
  const [previous, setPrevious] = useState(true);
  const [weekStart, setWeekStart] = useState(0);
  const [asOf] = useState(() => localCivilDate(new Date()));
  let result: React.ReactNode;
  try {
    const range = reportPreviewRange(asOf, period, previous, weekStart);
    const report = summarizeReport(entries, range);
    const rows = summarizeCategories(entries, categories, range);
    result = <>
      <p>من <b dir="ltr">{range.start}</b> إلى <b dir="ltr">{inclusiveReportEnd(range)}</b> (شاملًا)</p>
      <div className="item"><span>الإيرادات</span><b dir="ltr">{formatReportMinor(report.incomeMinor)}</b></div>
      <div className="item"><span>المصروفات</span><b dir="ltr">{formatReportMinor(report.expenseMinor)}</b></div>
      <div className="item"><span>صافي الحركات</span><b dir="ltr">{formatReportMinor(report.netMinor)}</b></div>
      <p>عدد الحركات: {report.count}</p>
      {report.count === 0 && <p>لا توجد حركات في الفترة المحددة.</p>}
      {rows.length>0 && <section aria-label="التفصيل حسب التصنيف">
        <h3>التفصيل حسب التصنيف</h3>
        {(["income","expense"] as const).map(kind=><div key={kind}>
          <h4>{kind==="income"?"تصنيفات الإيرادات":"تصنيفات المصروفات"}</h4>
          {rows.filter(r=>r.kind===kind).length===0?<p className="muted">لا توجد حركات.</p>:
            rows.filter(r=>r.kind===kind).map(r=><div className="item" key={r.categoryId===null?"unclassified":"category:"+r.categoryId}>
              <span>{r.name}{r.categoryId===null?" (دون تصنيف)":""}<small>عدد الحركات: {r.count}</small></span>
              <b dir="ltr">{formatReportMinor(r.amountMinor)}</b>
            </div>)}
        </div>)}
        <p className="muted">التفصيل يشمل الحركات غير المصنفة ويستخدم أسماء التصنيفات الحالية.</p>
      </section>}
    </>;
  } catch {
    result = <p role="alert" className="message error">تعذر حساب التقرير بدقة. تحقق من تواريخ الحركات والمبالغ.</p>;
  }
  return <section className="panel">
    <h2>التقارير المالية المحلية</h2>
    <button className="secondary full" onClick={onBack}>العودة إلى الرئيسية</button>
    <label className="field"><span>فترة التقرير</span><select value={period} onChange={e=>setPeriod(e.target.value as ReportPeriod)}>
      <option value="weekly">أسبوعي</option><option value="monthly">شهري</option><option value="annual">سنوي</option>
    </select></label>
    <label className="field"><span>حالة الفترة</span><select value={previous ? "closed" : "current"} onChange={e=>setPrevious(e.target.value === "closed")}>
      <option value="closed">الفترة السابقة المغلقة</option><option value="current">الفترة الجارية حتى اليوم</option>
    </select></label>
    {period === "weekly" && <label className="field"><span>بداية الأسبوع (لهذه المعاينة)</span><select value={weekStart} onChange={e=>setWeekStart(Number(e.target.value))}>
      {["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"].map((day,index)=><option key={day} value={index}>{day}</option>)}
    </select></label>}
    {result}
    <p className="muted">يعرض التقرير الإيرادات والمصروفات المسجلة بالريال فقط؛ لا يشمل الأرصدة الافتتاحية أو أرصدة الديون أو تحصيلها وسدادها أو التحويلات، ولا يمثل الربح المحاسبي أو إجمالي أرصدة المحافظ. لا توجد إشعارات مجدولة للتقارير بعد.</p>
  </section>;
}
