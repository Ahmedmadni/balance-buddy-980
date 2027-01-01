import { expect, test } from "bun:test";
import { validateRecurringTerms, validateRecurringTemplateList, type RecurringTerms, type RecurringReferences } from "./recurring-terms";
const refs:RecurringReferences={walletIds:new Set(["w"," w "]),categoryKinds:new Map([["c","expense"],["i","income"]])};
const rent:RecurringTerms={id:"rent",walletId:"w",kind:"expense",amountMinor:10000,note:"Synthetic rent",frequency:"monthly",firstDue:"2028-01-31",categoryId:"c",pauses:[{from:"2028-02-01",resumeOn:"2028-03-01"}]};

test("template validation clones data and normalizes a bounded schedule without writing money",()=>{
 const pause={from:"2028-02-01",resumeOn:"2028-03-01"};
 const source={...rent,pauses:[pause]};
 const result=validateRecurringTemplateList([source],refs);
 expect(result).toEqual([rent]);
 pause.resumeOn="2028-04-01";
 expect(result[0].pauses?.[0].resumeOn).toBe("2028-03-01");
 const validated=validateRecurringTerms(result[0],refs);
 expect(validated.interval).toBe(1);
 expect(validated.anchor.toISOString().slice(0,10)).toBe("2028-01-31");
 expect(validated.pauseWindows).toHaveLength(1);
});
test("strict validation rejects malformed imported fields, references and derived values",()=>{
 for(const value of [null,[],{},Object.create(rent), {...rent,id:123},{...rent,walletId:"missing"},{...rent,categoryId:"i"},
   {...rent,firstDue:"2027-02-29"},{...rent,endDue:"2028-01-01"},{...rent,amountMinor:1.5},
   {...rent,amountMinor:Infinity},{...rent,frequency:"hourly"},{...rent,interval:0},{...rent,maxOccurrences:0},
   {...rent,nextDue:"2028-02-29"},{...rent,posted:true},{...rent,pauses:null},{...rent,pauses:[null]},
   {...rent,pauses:[{from:"2028-02-01",resumeOn:"2028-02-01"}]},{...rent,pauses:[{from:"2028-02-01",extra:true}]},
   {...rent,pauses:Array.from({length:1001},()=>({from:"2028-02-01"}))}])
  expect(()=>validateRecurringTerms(value,refs)).toThrow();
});
test("register rejects duplicate, ambiguous and reserved IDs before persistence",()=>{
 for(const values of [[rent,rent],[rent,{...rent,id:" rent "}],[{...rent,walletId:" w "}],[{...rent,id:"a".repeat(81)}],Array.from({length:1001},(_,i)=>({...rent,id:String(i)}))])
  expect(()=>validateRecurringTemplateList(values,refs)).toThrow();
 expect(()=>validateRecurringTemplateList([rent],refs,new Set([rent.id]))).toThrow();
 expect(validateRecurringTemplateList([],refs)).toEqual([]);
});
test("template boundary preserves independent pause windows and optional omission",()=>{
 const {categoryId,pauses,...required}=rent;void categoryId;void pauses;
 const value=validateRecurringTemplateList([required,{...required,id:"salary",kind:"income",pauses:[{from:"2028-02-01"}]}],refs);
 expect(value[0]).toEqual(required);
 expect(value[1].pauses).toEqual([{from:"2028-02-01"}]);
});
