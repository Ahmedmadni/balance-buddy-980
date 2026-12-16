import { investmentReport } from "../src/lib/offline/investment-report";
import { useState } from "react";
import { parseSAR, type LocalLedger } from "../src/lib/offline/ledger";
import { correctInvestmentPosting, projectInvestmentRegister, type InvestmentRegister, type InvestmentPosting } from "../src/lib/offline/investment-register";

const empty: InvestmentRegister = {instruments:[],postings:[]};
export function LocalInvestments({ledger,busy,onSave,onBack,today,fmt}:{
  ledger:LocalLedger; busy:boolean; onSave:(build:(current:InvestmentRegister)=>InvestmentRegister)=>Promise<void>;
  onBack:()=>void; today:()=>string; fmt:(minor:number)=>string;
}) {
  const register=ledger.investments??empty;
  const [editing,setEditing]=useState<InvestmentPosting|null>(null);
  const [removeId,setRemoveId]=useState("");
  const [name,setName]=useState("");
  const [asset,setAsset]=useState("");
  const [wallet,setWallet]=useState("");
  const [kind,setKind]=useState<InvestmentPosting["kind"]>("buy");
  const [units,setUnits]=useState("");
  const [amount,setAmount]=useState("");
  const [valuation,setValuation]=useState("");
  const [error,setError]=useState("");
  const positions=projectInvestmentRegister(register,ledger.wallets.map(w=>w.id)).positions;
  async function addAsset(){
    setError("");
    try {
      if(!name.trim()) throw new Error("أدخل اسم الاستثمار.");
      const instrument={id:crypto.randomUUID(),name:name.trim(),unitScale:1000000};
      await onSave(current=>({...current,instruments:[...current.instruments,instrument]}));
      setName("");
    } catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ.");}
  }
  async function post(){
    setError("");
    try {
      const instrument=register.instruments.find(i=>i.id===asset);
      if(!instrument || !wallet) throw new Error("اختر الاستثمار والمحفظة.");
      const base={id:editing?.id??crypto.randomUUID(),instrumentId:asset,walletId:wallet,date:editing?.date??today(),amountMinor:parseSAR(amount)};
      let posting:InvestmentPosting;
      if(kind==="distribution") posting={...base,kind};
      else {
        if(!/^\d+(?:\.\d{1,6})?$/.test(units)) throw new Error("أدخل كمية صحيحة حتى ست منازل عشرية.");
        const [whole,fraction=""]=units.split(".");
        const scaled=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,"0"));
        const numerator=scaled*BigInt(instrument.unitScale);
        if(numerator%1000000n!==0n || numerator/1000000n>BigInt(Number.MAX_SAFE_INTEGER) || scaled===0n)
          throw new Error("الكمية خارج حدود الدقة.");
        posting={...base,kind,units:Number(numerator/1000000n)};
      }
      await onSave(current=>editing?correctInvestmentPosting(current,editing.id,posting,ledger.wallets.map(w=>w.id)):({...current,instruments:current.instruments.map(i=>{if(i.id!==asset||kind==="distribution")return i;const {marketValueMinor,valuationDate,...rest}=i;void marketValueMinor;void valuationDate;return rest;}),postings:[...current.postings,posting]}));
      setAmount("");setUnits("");setEditing(null);
    } catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ.");}
  }
  function edit(p:InvestmentPosting){
    setEditing(p);setAsset(p.instrumentId);setWallet(p.walletId);setKind(p.kind);
    setAmount((p.amountMinor/100).toFixed(2));
    const scale=register.instruments.find(i=>i.id===p.instrumentId)!.unitScale;
    setUnits(p.kind==="distribution"?"":String(p.units/scale));setRemoveId("");
  }
  async function remove(){
    try {await onSave(current=>correctInvestmentPosting(current,removeId,null,ledger.wallets.map(w=>w.id)));setRemoveId("");setEditing(null);}
    catch(e){setError(e instanceof Error?e.message:"تعذر الحذف.");}
  }
  async function saveValuation(){
    setError("");
    try {
      if(!asset) throw new Error("اختر الاستثمار.");
      const value=valuation.trim()==="0"?0:parseSAR(valuation);
      await onSave(current=>({...current,instruments:current.instruments.map(i=>i.id===asset?{...i,marketValueMinor:value,valuationDate:today()}:i)}));
      setValuation("");
    } catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ.");}
  }
  let report:ReturnType<typeof investmentReport>|undefined;
  let reportError="";
  try{report=investmentReport(register,ledger.wallets.map(w=>w.id));}
  catch(e){reportError=e instanceof Error?e.message:"تعذر احتساب تقرير الاستثمارات.";}
  return <section className="panel">
    <button className="secondary full" disabled={busy} onClick={onBack}>العودة</button>
    <h2>الاستثمارات المحلية</h2>
    <details><summary>لوحة التحليلات الاستثمارية</summary>
      {reportError&&<p role="alert">{reportError}</p>}{report&&<>
      <div className="item"><span>التكلفة المتبقية</span><b>{fmt(report.costMinor)}</b></div>
      <div className="item"><span>القيمة السوقية الإجمالية</span><b>{report.marketMinor===null?"تقييم غير مكتمل":fmt(report.marketMinor)}</b></div>
      <p>تم تقييم {report.valued} من {report.active} مراكز مفتوحة.</p>
      <div className="item"><span>الأرباح المحققة</span><b>{fmt(report.realizedMinor)}</b></div>
      <div className="item"><span>التوزيعات النقدية</span><b>{fmt(report.distributionsMinor)}</b></div>
      <div className="item"><span>الأرباح غير المحققة</span><b>{report.unrealizedMinor===null?"غير متاح":fmt(report.unrealizedMinor)}</b></div>
      <div className="item"><span>صافي الربح الكلي</span><b>{report.profitMinor===null?"غير متاح":fmt(report.profitMinor)}</b></div>
      <div className="item"><span>العائد على إجمالي المشتريات</span><b>{report.returnOnPurchasesPercent===null?"غير متاح":report.returnOnPurchasesPercent.toFixed(2)+"%"}</b></div>
      <small>العائد تراكمي بسيط وليس عائدًا سنويًا أو موزونًا زمنيًا.</small>
      <h3>توزيع الاستثمارات حسب التكلفة</h3>
      {report.allocation.map(i=><div key={i.id}><span>{i.name} — {i.percent.toFixed(1)}%</span><progress aria-label={i.name} max={100} value={i.percent}/></div>)}
      </>}
    </details>
    <p>تسجيل محلي فقط؛ لا ينفذ أوامر تداول. أدخل إجمالي الشراء شامل الرسوم وصافي البيع بعد الرسوم.</p>
    <label>اسم الاستثمار<input disabled={busy} maxLength={180} value={name} onChange={e=>setName(e.target.value)}/></label>
    <button className="primary full" disabled={busy} onClick={()=>void addAsset()}>إضافة استثمار</button>
    {register.instruments.map(i=>{const p=positions.get(i.id)!;return <div className="item" key={i.id}><span>{i.name}<small>الكمية {p.units/i.unitScale} • الربح المحقق {fmt(p.realizedMinor)} • التوزيعات {fmt(p.distributionsMinor)}</small><small>{p.unrealizedMinor===null?"لم يتم التقييم":`القيمة السوقية ${fmt(i.marketValueMinor!)} • الربح غير المحقق ${fmt(p.unrealizedMinor)} • ${i.valuationDate}`}</small></span><b>{fmt(p.costMinor)}</b></div>;})}
    <h2>{editing?"تعديل حركة":"تسجيل حركة"}</h2>
    {editing&&<button disabled={busy} className="secondary full" onClick={()=>{setEditing(null);setAmount("");setUnits("");}}>إلغاء التعديل</button>}
    <label>الاستثمار<select disabled={busy} value={asset} onChange={e=>setAsset(e.target.value)}><option value="">اختر</option>{register.instruments.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
    <label>المحفظة<select disabled={busy} value={wallet} onChange={e=>setWallet(e.target.value)}><option value="">اختر</option>{ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
    <label>النوع<select disabled={busy} value={kind} onChange={e=>setKind(e.target.value as InvestmentPosting["kind"])}><option value="buy">شراء</option><option value="sell">بيع</option><option value="distribution">توزيع نقدي</option></select></label>
    {kind!=="distribution"&&<label>الكمية<input disabled={busy} inputMode="decimal" value={units} onChange={e=>setUnits(e.target.value)}/></label>}
    <label>المبلغ بالريال<input disabled={busy} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <button className="primary full" disabled={busy||!asset||!wallet} onClick={()=>void post()}>{editing?"حفظ التعديل":"حفظ الحركة"}</button>
    <h2>التقييم السوقي اليدوي</h2>
    <p>اختر الاستثمار أعلاه وأدخل القيمة الإجمالية الحالية. لا يغير التقييم رصيد المحفظة، ويلغى عند شراء أو بيع جديد.</p>
    <label>القيمة السوقية بالريال<input disabled={busy} inputMode="decimal" value={valuation} onChange={e=>setValuation(e.target.value)}/></label>
    <button className="secondary full" disabled={busy||!asset} onClick={()=>void saveValuation()}>حفظ التقييم</button>
    {error&&<p role="alert">{error}</p>}
    <h2>آخر الحركات</h2>
    {register.postings.slice(-20).reverse().map(p=><div className="item" key={p.id}><span>{register.instruments.find(i=>i.id===p.instrumentId)?.name} • {p.kind==="buy"?"شراء":p.kind==="sell"?"بيع":"توزيع"}<small>{p.date}</small></span><b>{fmt(p.amountMinor)}</b><button disabled={busy} onClick={()=>edit(p)}>تعديل</button><button disabled={busy} onClick={()=>setRemoveId(p.id)}>حذف</button></div>)}
    {removeId&&<div role="alert"><p>هل تريد حذف الحركة وإعادة احتساب الأرصدة والتكلفة؟</p><button disabled={busy} onClick={()=>void remove()}>تأكيد الحذف</button><button disabled={busy} onClick={()=>setRemoveId("")}>إلغاء</button></div>}
  </section>;
}
