import { useState } from "react";
import { parseSAR, type LocalLedger } from "../src/lib/offline/ledger";
import { projectInvestmentRegister, type InvestmentRegister, type InvestmentPosting } from "../src/lib/offline/investment-register";

const empty: InvestmentRegister = {instruments:[],postings:[]};
export function LocalInvestments({ledger,busy,onSave,onBack,today,fmt}:{
  ledger:LocalLedger; busy:boolean; onSave:(build:(current:InvestmentRegister)=>InvestmentRegister)=>Promise<void>;
  onBack:()=>void; today:()=>string; fmt:(minor:number)=>string;
}) {
  const register=ledger.investments??empty;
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
      const base={id:crypto.randomUUID(),instrumentId:asset,walletId:wallet,date:today(),amountMinor:parseSAR(amount)};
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
      await onSave(current=>({...current,instruments:current.instruments.map(i=>{if(i.id!==asset||kind==="distribution")return i;const {marketValueMinor,valuationDate,...rest}=i;void marketValueMinor;void valuationDate;return rest;}),postings:[...current.postings,posting]}));
      setAmount("");setUnits("");
    } catch(e){setError(e instanceof Error?e.message:"تعذر الحفظ.");}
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
  return <section className="panel">
    <button className="secondary full" disabled={busy} onClick={onBack}>العودة</button>
    <h2>الاستثمارات المحلية</h2>
    <p>تسجيل محلي فقط؛ لا ينفذ أوامر تداول. أدخل إجمالي الشراء شامل الرسوم وصافي البيع بعد الرسوم.</p>
    <label>اسم الاستثمار<input disabled={busy} maxLength={180} value={name} onChange={e=>setName(e.target.value)}/></label>
    <button className="primary full" disabled={busy} onClick={()=>void addAsset()}>إضافة استثمار</button>
    {register.instruments.map(i=>{const p=positions.get(i.id)!;return <div className="item" key={i.id}><span>{i.name}<small>الكمية {p.units/i.unitScale} • الربح المحقق {fmt(p.realizedMinor)} • التوزيعات {fmt(p.distributionsMinor)}</small><small>{p.unrealizedMinor===null?"لم يتم التقييم":`القيمة السوقية ${fmt(i.marketValueMinor!)} • الربح غير المحقق ${fmt(p.unrealizedMinor)} • ${i.valuationDate}`}</small></span><b>{fmt(p.costMinor)}</b></div>;})}
    <h2>تسجيل حركة</h2>
    <label>الاستثمار<select disabled={busy} value={asset} onChange={e=>setAsset(e.target.value)}><option value="">اختر</option>{register.instruments.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
    <label>المحفظة<select disabled={busy} value={wallet} onChange={e=>setWallet(e.target.value)}><option value="">اختر</option>{ledger.wallets.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
    <label>النوع<select disabled={busy} value={kind} onChange={e=>setKind(e.target.value as InvestmentPosting["kind"])}><option value="buy">شراء</option><option value="sell">بيع</option><option value="distribution">توزيع نقدي</option></select></label>
    {kind!=="distribution"&&<label>الكمية<input disabled={busy} inputMode="decimal" value={units} onChange={e=>setUnits(e.target.value)}/></label>}
    <label>المبلغ بالريال<input disabled={busy} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
    <button className="primary full" disabled={busy||!asset||!wallet} onClick={()=>void post()}>حفظ الحركة</button>
    <h2>التقييم السوقي اليدوي</h2>
    <p>اختر الاستثمار أعلاه وأدخل القيمة الإجمالية الحالية. لا يغير التقييم رصيد المحفظة، ويلغى عند شراء أو بيع جديد.</p>
    <label>القيمة السوقية بالريال<input disabled={busy} inputMode="decimal" value={valuation} onChange={e=>setValuation(e.target.value)}/></label>
    <button className="secondary full" disabled={busy||!asset} onClick={()=>void saveValuation()}>حفظ التقييم</button>
    {error&&<p role="alert">{error}</p>}
    <h2>آخر الحركات</h2>
    {register.postings.slice(-20).reverse().map(p=><div className="item" key={p.id}><span>{register.instruments.find(i=>i.id===p.instrumentId)?.name} • {p.kind==="buy"?"شراء":p.kind==="sell"?"بيع":"توزيع"}<small>{p.date}</small></span><b>{fmt(p.amountMinor)}</b></div>)}
  </section>;
}
