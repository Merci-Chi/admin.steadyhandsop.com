// Only Square's returned payment-request amounts can establish an invoice balance.
const clean=v=>typeof v==='string'?v:'';
const validMoney=m=>m&&Number.isSafeInteger(m.amount)&&m.amount>=0&&/^[A-Z]{3}$/.test(m.currency);
const outstandingStates=new Set(['UNPAID','PARTIALLY_PAID']);
export function normalizeInvoice(raw){
 const status=clean(raw.status).toUpperCase(),requests=Array.isArray(raw.payment_requests)?raw.payment_requests:[];
 const computed=requests.map(r=>r.computed_amount_money),paid=requests.map(r=>r.total_completed_amount_money);
 const currency=computed[0]?.currency||null;
 const same=m=>validMoney(m)&&m.currency===currency;
 const total=requests.length&&computed.every(same)?computed.reduce((n,m)=>n+m.amount,0):null;
 // Do not infer zero from omitted paid amounts or make a pending automatic charge look overdue.
 const known=total!==null&&Number.isSafeInteger(total)&&paid.every(same);
 const due=known&&outstandingStates.has(status)&&requests.every(r=>!r.rounding_adjustment_included_money?.amount)?
   requests.reduce((n,r)=>n+Math.max(0,r.computed_amount_money.amount-r.total_completed_amount_money.amount),0):null;
 const next=Number.isSafeInteger(due)&&due>0?requests.filter(r=>r.computed_amount_money.amount>r.total_completed_amount_money.amount).map(r=>clean(r.due_date)).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)).sort()[0]||null:null;
 return {id:clean(raw.id),invoice_number:clean(raw.invoice_number),title:clean(raw.title),status,
  location_id:clean(raw.location_id),order_id:clean(raw.order_id),customer_id:clean(raw.primary_recipient?.customer_id),
  updated_at:clean(raw.updated_at)||null,created_at:clean(raw.created_at)||null,public_url:clean(raw.public_url),currency,
  amount:Number.isSafeInteger(total)?total:null,balance:Number.isSafeInteger(due)?due:null,due_date:next,
  requests:requests.map(r=>({type:clean(r.request_type),due_date:clean(r.due_date)||null,amount:same(r.computed_amount_money)?r.computed_amount_money.amount:null,paid:same(r.total_completed_amount_money)?r.total_completed_amount_money.amount:null}))};
}
// A cursor is followed until exhausted. Partial responses never masquerade as complete.
export async function listInvoices(squareGet,maxPages=100){
 const locations=await squareGet('/v2/locations');
 if(!Array.isArray(locations.locations))throw Error('Square locations could not be verified.');
 const invoices=new Map();let pages=0;
 for(const location of locations.locations){
  if(typeof location.id!=='string'||!location.id)throw Error('Square returned an invalid location.');
  let cursor='',seen=new Set();
  do{
   if(++pages>maxPages)throw Error('Square invoice list exceeds the current read limit; no partial totals are shown.');
   const p=new URLSearchParams({location_id:location.id,limit:'100'});
   if(cursor)p.set('cursor',cursor);
   const data=await squareGet('/v2/invoices?'+p);
   if(data.invoices!=null&&!Array.isArray(data.invoices))throw Error('Invalid Square invoice response.');
   for(const invoice of data.invoices||[]){const normalized=normalizeInvoice(invoice);if(!normalized.id||normalized.location_id!==location.id)throw Error('Square returned an invalid invoice.');invoices.set(normalized.id,normalized);}
   cursor=clean(data.cursor);if(cursor&&seen.has(cursor))throw Error('Square returned a repeated page cursor.');
   if(cursor)seen.add(cursor);
  }while(cursor);
 }
 return [...invoices.values()];
}
