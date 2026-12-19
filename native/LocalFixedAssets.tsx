import {fixedAssetReport} from "../src/lib/offline/fixed-asset-report";
import {buildFixedAssetDepreciationSchedule} from "../src/lib/offline/fixed-asset";
import {useState} from "react";
import {parseSAR,type LocalLedger} from "../src/lib/offline/ledger";
import {projectFixedAssetRegister,type FixedAssetRecord} from "../src/lib/offline/fixed-asset-register";
function FixedAssetSchedule({asset,fmt}:{asset:FixedAssetRecord;fmt:(n:number)=>string}){
 const [expanded,setExpanded]=useState(false);
 return <details onToggle={event=>setExpanded(event.currentTarget.open)}>
   <summary>جدول الإهلاك المتوقع</summary>
   {expanded&&<><small>جدول العمر الإنتاجي الأصلي قبل أي استبعاد</small>
     {buildFixedAssetDepreciationSchedule(asset).map(row=><div key={row.month}>شهر {row.month} — {fmt(row.depreciationMinor)} — {fmt(row.bookValueMinor)}</div>)}
   </>}
 </details>;
}
export function LocalFixedAssets({ledger,busy,today,fmt,onBack,onSave}:{ledger:LocalLedger;busy:boolean;today:()=>string;fmt:(n:number)=>string;onBack:()=>void;onSave:(build:(current:readonly FixedAssetRecord[])=>FixedAssetRecord[])=>Promise<void>}){
 const assets=ledger.fixedAssets??[];
 const [reportDate,setReportDate]=useState(today);
 let report:ReturnType<typeof fixedAssetReport>|undefined;
 let reportError="";
 try{report=fixedAssetReport(assets,ledger.wallets.map(w=>w.id),reportDate||today());}
 catch(e){reportError=e instanceof Error?e.message:"تعذر احتساب تقرير الأصول.";}
 const [editing,setEditing]=useState("");
 const [confirm,setConfirm]=useState<{id:string;kind:"delete"|"undo"}|null>(null);
 const [name,setName]=useState(""),[wallet,setWallet]=useState(""),[cost,setCost]=useState(""),[residual,setResidual]=useState("0"),[months,setMonths]=useState("60"),[acquired,setAcquired]=useState(today),[method,setMethod]=useState<FixedAssetRecord["method"]>("straight-line"),[rate,setRate]=useState("20"),[error,setError]=useState("");
 const [selected,setSelected]=useState(""),[proceeds,setProceeds]=useState("0"),[saleWallet,setSaleWallet]=useState(""),[saleDate,setSaleDate]=useState(today);
 const positions=projectFixedAssetRegister(assets,ledger.wallets.map(w=>w.id),today()).positions;
 async function add(){setError("");try{
 if(acquired>today())throw new Error("لا يمكن تسجيل اقتناء مستقبلي.");
 const a:FixedAssetRecord={id:editing||crypto.randomUUID(),name:name.trim(),walletId:wallet,acquiredOn:acquired,costMinor:parseSAR(cost),residualMinor:residual==="0"?0:parseSAR(residual),usefulMonths:Number(months),method,...(method==="declining-balance"?{annualRateBps:Math.round(Number(rate)*100)}:{})};
 await onSave(current=>{if(!editing)return [...current,a];if(!current.some(x=>x.id===editing&&!x.disposal))throw new Error("الأصل غير متاح للتعديل.");return current.map(x=>x.id===editing?a:x);});setEditing("");setName("");setCost("");
 }catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ.");}}
 async function dispose(){setError("");try{
 if(saleDate>today())throw new Error("لا يمكن تسجيل استبعاد مستقبلي.");
 const value=proceeds==="0"?0:parseSAR(proceeds);
 await onSave(current=>{if(!current.some(a=>a.id===selected&&!a.disposal))throw new Error("الأصل غير متاح للاستبعاد.");return current.map(a=>a.id===selected?{...a,disposal:{date:saleDate,walletId:saleWallet,proceedsMinor:value}}:a);});setSelected("");
 }catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ.");}}
 function edit(a:FixedAssetRecord){setEditing(a.id);setName(a.name);setWallet(a.walletId);setCost((a.costMinor/100).toFixed(2));setResidual(a.residualMinor===0?"0":(a.residualMinor/100).toFixed(2));setMonths(String(a.usefulMonths));setAcquired(a.acquiredOn);setMethod(a.method);setRate(String((a.annualRateBps??2000)/100));}
 async function correct(){if(!confirm)return;try{await onSave(current=>{if(!current.some(a=>a.id===confirm.id))throw new Error("الأصل غير موجود.");return confirm.kind==="delete"?current.filter(a=>a.id!==confirm.id):current.map(a=>{if(a.id!==confirm.id)return a;const {disposal,...rest}=a;void disposal;return rest;});});setConfirm(null);setEditing("");}catch(e){setError(e instanceof Error?e.message:"تعذر التصحيح.");}}
 return <section className="panel"><button className="secondary full" onClick={onBack} disabled={busy}>العودة</button><h2>الأصول الثابتة</h2><details><summary>التقارير والتحليلات</summary><label>تاريخ التقرير<input type="date" value={reportDate} onChange={e=>setReportDate(e.target.value)}/></label>{reportError&&<p role="alert">{reportError}</p>}{report&&<><p>الأصول القائمة: {report.active} • المستبعدة: {report.disposed}</p><div className="item"><span>تكلفة الأصول القائمة</span><b>{fmt(report.costMinor)}</b></div><div className="item"><span>مجمع الإهلاك</span><b>{fmt(report.depreciationMinor)}</b></div><div className="item"><span>صافي القيمة الدفترية</span><b>{fmt(report.bookMinor)}</b></div><progress aria-label="نسبة الإهلاك" max={100} value={report.costMinor?report.depreciationMinor/report.costMinor*100:0}/><div className="item"><span>متحصلات الاستبعاد التراكمية</span><b>{fmt(report.disposalProceedsMinor)}</b></div><div className="item"><span>القيمة الدفترية للأصول المستبعدة عند الاستبعاد</span><b>{fmt(report.disposedBookMinor)}</b></div><div className="item"><span>صافي نتائج الاستبعاد التراكمية</span><b>{fmt(report.disposalGainMinor)}</b></div></>}</details>
 {assets.map(a=>{const p=positions.get(a.id);return <div className="item" key={a.id}><span>{a.name}<small>{a.disposal?"مستبعد":"قائم"} • {a.acquiredOn}</small><small>مجمع الإهلاك {p?fmt(p.accumulatedDepreciationMinor):"—"}</small><small>{p?.disposalGainMinor!=null?"نتيجة الاستبعاد "+fmt(p.disposalGainMinor):""}</small></span><b>{p?fmt(p.bookValueMinor):"—"}</b>{!a.disposal&&<button disabled={busy} onClick={()=>edit(a)}>تعديل</button>}{a.disposal&&<button disabled={busy} onClick={()=>setConfirm({id:a.id,kind:"undo"})}>إلغاء الاستبعاد</button>}<button disabled={busy} onClick={()=>setConfirm({id:a.id,kind:"delete"})}>حذف</button><FixedAssetSchedule asset={a} fmt={fmt}/></div>;})}
 {confirm&&<div role="alert"><p>سيعاد احتساب الأرصدة عند التصحيح. هل تؤكد؟</p><button disabled={busy} onClick={()=>void correct()}>تأكيد</button><button disabled={busy} onClick={()=>setConfirm(null)}>إلغاء</button></div>}
 <h3>{editing?"تعديل أصل":"اقتناء أصل"}</h3>{editing&&<button disabled={busy} onClick={()=>{setEditing("");setName("");setCost("");}}>إلغاء التعديل</button>}<fieldset disabled={busy}><label>اسم الأصل<input value={name} onChange={e=>setName(e.target.value)}/></label><label>محفظة الدفع<select value={wallet} onChange={e=>setWallet(e.target.value)}><option value="">اختر</option>{ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>تاريخ الاقتناء<input type="date" value={acquired} onChange={e=>setAcquired(e.target.value)}/></label><label>التكلفة بالريال<input inputMode="decimal" value={cost} onChange={e=>setCost(e.target.value)}/></label><label>القيمة التخريدية<input inputMode="decimal" value={residual} onChange={e=>setResidual(e.target.value)}/></label><label>العمر بالأشهر<input inputMode="numeric" value={months} onChange={e=>setMonths(e.target.value)}/></label><label>طريقة الإهلاك<select value={method} onChange={e=>setMethod(e.target.value as FixedAssetRecord["method"])}><option value="straight-line">القسط الثابت</option><option value="declining-balance">القسط المتناقص</option></select></label>{method==="declining-balance"&&<label>المعدل السنوي %<input inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/></label>}<button className="primary full" disabled={!wallet||!name.trim()} onClick={()=>void add()}>حفظ الأصل</button></fieldset>
 <h3>بيع أو استبعاد</h3><fieldset disabled={busy}><label>الأصل<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">اختر</option>{assets.filter(a=>!a.disposal).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>محفظة التحصيل<select value={saleWallet} onChange={e=>setSaleWallet(e.target.value)}><option value="">اختر</option>{ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>تاريخ الاستبعاد<input type="date" value={saleDate} onChange={e=>setSaleDate(e.target.value)}/></label><label>صافي المتحصلات (صفر للاستبعاد دون مقابل)<input inputMode="decimal" value={proceeds} onChange={e=>setProceeds(e.target.value)}/></label><button className="secondary full" disabled={!selected||!saleWallet} onClick={()=>void dispose()}>تسجيل الاستبعاد</button></fieldset>{error&&<p role="alert">{error}</p>}</section>;
}
