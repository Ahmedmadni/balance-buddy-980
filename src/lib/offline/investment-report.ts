import { projectInvestmentRegister, type InvestmentRegister } from "./investment-register";
function safe(n:bigint){if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER))throw new Error("إجمالي التقرير يتجاوز حدود الدقة.");return Number(n);}
export function investmentReport(register:InvestmentRegister,walletIds:readonly string[]){
  const {positions}=projectInvestmentRegister(register,walletIds);
  let cost=0n,market=0n,realized=0n,distributions=0n,unrealized=0n,bought=0n;
  let active=0,valued=0;
  for(const i of register.instruments){
    const p=positions.get(i.id)!;
    cost+=BigInt(p.costMinor);realized+=BigInt(p.realizedMinor);distributions+=BigInt(p.distributionsMinor);
    if(p.units>0){active++;if(i.marketValueMinor!==undefined){valued++;market+=BigInt(i.marketValueMinor);unrealized+=BigInt(p.unrealizedMinor!);}}
  }
  for(const p of register.postings)if(p.kind==="buy")bought+=BigInt(p.amountMinor);
  const complete=active===valued;
  const profit=complete?safe(realized+distributions+unrealized):null;
  return {costMinor:safe(cost),marketMinor:complete?safe(market):null,valuedMarketMinor:safe(market),realizedMinor:safe(realized),distributionsMinor:safe(distributions),unrealizedMinor:complete?safe(unrealized):null,profitMinor:profit,active,valued,
    returnOnPurchasesPercent:profit!==null&&bought>0n?profit/safe(bought)*100:null,
    allocation:register.instruments.map(i=>({id:i.id,name:i.name,costMinor:positions.get(i.id)!.costMinor,percent:cost>0n?positions.get(i.id)!.costMinor/safe(cost)*100:0})).filter(i=>i.costMinor>0)};
}
