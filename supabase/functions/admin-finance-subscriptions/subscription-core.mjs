const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v:null;
export function validIds(ids){return Array.isArray(ids)&&ids.length>=1&&ids.length<=10&&ids.every(validId)&&new Set(ids).size===ids.length}
export function normalizeSubscription(id,result,knownCustomers,checkedAt){
 const s=result?.subscription;
 if(!s||s.id!==id||!validId(s.customer_id)||typeof s.status!=='string'||!s.status)return {id,ok:false,message:'Square returned incomplete or inconsistent subscription data.'};
 if(knownCustomers.length&&!knownCustomers.includes(s.customer_id))return {id,ok:false,message:'Square customer reference differs from stored records.'};
 return {id,ok:true,status:s.status,customer_id:s.customer_id,start_date:date(s.start_date),charged_through_date:date(s.charged_through_date),canceled_date:date(s.canceled_date),checked_at:checkedAt};
}
export async function verifySubscriptions(ids,known,read,now=()=>new Date().toISOString()){
 const result=[];
 for(let n=0;n<ids.length;n+=4){
  result.push(...await Promise.all(ids.slice(n,n+4).map(async id=>{
   if(!known.has(id))return {id,ok:false,message:'Subscription is not recorded in Steady Hands.'};
   try{return normalizeSubscription(id,await read('/v2/subscriptions/'+encodeURIComponent(id)),known.get(id),now())}
   catch{return {id,ok:false,message:'Square could not verify this subscription.'}}
  })));
 }return result;
}
