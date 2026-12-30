/* Financial source records are never edited or deleted by this reporting workspace. */
((root)=>{
'use strict';
const tabs=['payments','review','manual','checkout','shop','invoices'];
const labels={payments:'Square payments',review:'Failed payment review',manual:'Manual payments',checkout:'Checkout links',shop:'Resource shop orders',invoices:'Square invoices'};
const messages={
 payments:'Square and manual payments are separate; failed attempts are not unpaid invoices.',
 review:'Failed attempts are not proof of unpaid invoices.',
 manual:'Manual payments shown separately.',
 checkout:'Checkout links and attempts are not confirmed revenue.',
 shop:'Order totals are not additional payments.',
 invoices:'Read-only Square invoices; balances shown when verified.'
};
const text=v=>String(v??''),norm=v=>text(v).trim(),upper=v=>norm(v).toUpperCase(),key=(t,id)=>t+':'+id;
const statusName=v=>upper(v).replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())||'Not recorded';
const failed=r=>root.SHAdminAlertsCore.failedPayment(r),activeReview=r=>root.SHAdminAlertsCore.reviewedPayment(r);
const knownAmount=v=>v!==null&&v!==undefined&&v!==''&&Number.isSafeInteger(Number(v));
function money(v,c){if(!knownAmount(v)||!/^[A-Z]{3}$/.test(upper(c)))return 'Not available';try{return new Intl.NumberFormat('en-US',{style:'currency',currency:upper(c)}).format(Number(v)/100)}catch{return 'Not available'}}
function safeSquareUrl(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&['squareup.com','square.site','square.link','squareup.ca','squareup.com.au','squareup.co.uk','squareup.co.jp','squareup.fr','squareup.es','squareup.ie'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h))?u.href:''}catch{return ''}}
function relationshipIndex(links=[],clients=[]){
 const records=new Map(clients.map(c=>[String(c.id),c])),byKey=new Map();
 function add(source,value,id){if(!value||!id)return;const k=key(source,value);if(!byKey.has(k))byKey.set(k,new Set());byKey.get(k).add(String(id))}
 links.forEach(l=>add(l.source,l.external_id,l.client_id));clients.forEach(c=>add('auth_user',c.portal_user_id,c.id));
 return {resolve(refs,available=true){
  if(!available)return {link:'unknown',client:null,clientIds:[]};
  const ids=new Set();for(const [source,id] of refs)if(id)for(const cid of byKey.get(key(source,id))||[])ids.add(cid);
  if(ids.size>1)return {link:'conflict',client:null,clientIds:[...ids]};
  if(ids.size===1){const client=records.get([...ids][0]);return client?{link:'matched',client,clientIds:[client.id]}:{link:'unknown',client:null,clientIds:[...ids]}}
  return {link:'unmatched',client:null,clientIds:[]};
 }};
}
const squareRefs=s=>s?[['square_record',s.id],['square_customer',s.customerid],['crm',s.crmid],['auth_user',s.userid]]:[];
const paymentRefs=p=>[['square_customer',p.customerid],['crm',p.crmid],['square_record',p.squareid]];
const clientLabel=r=>r.client?(r.client.company_name||r.client.contact_name||'Linked client'):({conflict:'Conflicting links',unknown:'Link data unavailable',unmatched:'No verified link'}[r.link]||'No verified link');
// The payer and the internal client profile are separate identities. Use only
// explicit provider/customer/account IDs; never match by name, email or amount.
const contactFields=r=>({name:norm(r?.name||r?.contact_name),company:norm(r?.company||r?.company_name),email:norm(r?.email)});
const isEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const contactName=c=>[c.name,c.company].find(v=>v&&!isEmail(v))||c.email||c.name||c.company||'';
const customerLabel=r=>r.identity?.label||'Customer not identified';
function payerIdentity(candidates,client){
 const sources=[...candidates.filter(x=>x?.record).map(x=>({source:x.source,...contactFields(x.record)})),...(client?[{source:'Linked client',...contactFields(client)}]:[])];
 // Prefer a real recorded name to an email-only record, including a newer
 // directory cache entry for the exact same customer ID.
 const primary=sources.find(c=>[c.name,c.company].some(v=>v&&!isEmail(v)))||sources.find(c=>contactName(c));
 if(!primary)return null;
 return {...primary,label:contactName(primary)};
}
const sourceLabel=s=>({admin_payment_link:'Payment request',square_webhook:'Square webhook',payment_history:'Payment history'}[s]||norm(s).replaceAll('_',' ')||'Source not recorded');
function buildRows(data,available={}){
 const links=relationshipIndex([...(data.links||[]),...(data.recordLinks||[]).map(l=>({source:'record:'+l.record_type,external_id:l.record_id,client_id:l.client_id}))],data.clients),linkAvailable=available.recordLinks!==false&&available.links!==false&&available.clients!==false&&available.squares!==false&&available.shop!==false&&available.payments!==false;
 const squares=new Map((data.squares||[]).map(s=>[String(s.id),s])),customerDirectory=new Map((data.directory||[]).filter(r=>r.source==='square_customer').map(r=>[norm(r.id),r])),accountDirectory=new Map((data.accounts||[]).filter(r=>r.source==='auth_user').map(r=>[norm(r.id),r])),latestCustomer=new Map();
 for(const x of data.squares||[]){const id=norm(x.customerid);if(!id)continue;const old=latestCustomer.get(id);if(!old||String(x.updated||x.created||'')>String(old.updated||old.created||''))latestCustomer.set(id,x);}
 const customerCandidates=(id,s)=>{id=norm(id);const direct=s&&(!id||!norm(s.customerid)||norm(s.customerid)===id)?s:null;return [{source:'Square customer',record:customerDirectory.get(id)},{source:'Square record',record:direct},{source:'Square customer record',record:latestCustomer.get(id)}];};
 const accountCandidates=id=>[{source:'Portal account',record:accountDirectory.get(norm(id))}];
 const reviews=new Map((data.reviews||[]).map(x=>[String(x.payment_id),x]));
 const receiptStates=new Map((data.receipts||[]).map(x=>[String(x.payment_id),x]));
 const orders=data.shop||[],payments=data.payments||[];
 const orderMatches=(id)=>id?(data.squares||[]).filter(s=>s.order_id===id):[];
 function relatedProvider(p){return [p.provider_id,p.sourceid].filter(Boolean)}
 function relatedOrders(p){const ids=new Set(relatedProvider(p));return orders.filter(o=>o.payment_ref&&ids.has(o.payment_ref)||p.order_id&&o.square_order_id===p.order_id)}
 const base=(type,r,refs,meta={},candidates=[])=>{
  const types={payments:'payments',manual:'portal_manual_payments',checkout:'square',shop:'resource_orders'};const relationship=links.resolve([...refs,...(types[type]?[['record:'+types[type],r.id]]:[])],linkAvailable);
  // Conflicting explicit customer IDs must never create a verified client link.
  if(meta.customerConflict){relationship.link='conflict';relationship.client=null;}
  return {key:key(type,r.id),type,id:String(r.id),status:upper(r.status)||'NOT_RECORDED',amount:null,currency:r.currency,date:r.created_at||r.created||null,source:labels[type],raw:r,...relationship,...meta,identity:payerIdentity(candidates,relationship.client)};
 };
 const result=payments.map(p=>{
  const s=squares.get(String(p.squareid)),provider=norm(p.provider_id)||norm(p.sourceid),review=reviews.get(String(p.id)),related=relatedOrders(p);
  const customerId=norm(p.customerid)||norm(s?.customerid),customerConflict=!!(norm(p.customerid)&&norm(s?.customerid)&&norm(p.customerid)!==norm(s.customerid));
  const refs=[...paymentRefs(p),...squareRefs(s),...orderMatches(p.order_id).flatMap(squareRefs),...related.map(o=>['auth_user',o.user_id])];
  return base('payments',p,refs,{date:p.paid||p.created,source:sourceLabel(p.source),amount:p.amount,provider,receipt:safeSquareUrl(p.receipt),receiptState:receiptStates.get(provider)||null,review,eligible:failed(p),reviewed:activeReview(review),subscription:s?.subscriptionid||p.subscription_id||null,project:s?.portal_project_id||null,order:p.order_id||null,relatedShop:related.map(o=>o.id),customerId,customerConflict,account:customerConflict?null:s?.userid},[...customerCandidates(customerId,customerConflict?null:s),...accountCandidates(customerConflict?null:s?.userid)]);
 });
 for(const r of data.manual||[])result.push(base('manual',r,[['auth_user',r.user_id]],{status:'RECORDED',date:r.paid_at,source:'Portal manual',amount:r.amount,project:r.project_id,account:r.user_id},accountCandidates(r.user_id)));
 for(const s of data.squares||[])if(!s.subscriptionid&&s.checkoutid){
  const related=payments.filter(p=>p.squareid===s.id||s.order_id&&p.order_id===s.order_id);
  result.push(base('checkout',s,[...squareRefs(s),...related.flatMap(paymentRefs)],{source:s.source==='admin_payment_link'?'Payment request':'Square checkout',checkoutUrl:safeSquareUrl(s.checkout_url),amount:s.amount,project:s.portal_project_id,account:s.userid,order:s.order_id||null,relatedPayments:related.map(p=>p.id),customerId:s.customerid},[...customerCandidates(s.customerid,s),...accountCandidates(s.userid)]))
 }
 for(const o of orders){
  const related=payments.filter(p=>o.payment_ref&&relatedProvider(p).includes(o.payment_ref)||o.square_order_id&&p.order_id===o.square_order_id);
  const customerIds=[...new Set(related.map(p=>norm(p.customerid)).filter(Boolean))],customerId=customerIds.length===1?customerIds[0]:'';
  result.push(base('shop',o,[['auth_user',o.user_id],...related.flatMap(paymentRefs),...orderMatches(o.square_order_id).flatMap(squareRefs)],{source:'Resource shop',amount:o.total_cents,account:o.user_id,order:o.square_order_id,checkoutUrl:safeSquareUrl(o.checkout_url),relatedPayments:related.map(p=>p.id),customerId},[...customerCandidates(customerId,null),...accountCandidates(o.user_id)]))
 }
 for(const i of data.invoices||[]){
  const associated=payments.filter(p=>i.order_id&&p.order_id===i.order_id);
  result.push(base('invoices',i,[['square_customer',i.customer_id],...orderMatches(i.order_id).flatMap(squareRefs),...associated.flatMap(paymentRefs)],{source:'Square Invoices',amount:i.amount,currency:i.currency,date:i.created_at||i.updated_at,order:i.order_id,checkoutUrl:safeSquareUrl(i.public_url),relatedPayments:associated.map(p=>p.id),customerId:i.customer_id},customerCandidates(i.customer_id,null)))
 }
 return result;
}
function counts(rows){return Object.fromEntries(tabs.map(t=>[t,t==='review'?rows.filter(r=>r.type==='payments'&&r.eligible&&!r.reviewed).length:rows.filter(r=>r.type===t).length]))}
function totals(rows,type){
 const included=rows.filter(r=>r.type===type&&(type==='manual'||r.status==='COMPLETED')),byProvider=new Map(),sums=new Map();
 for(const r of included){
  if(!knownAmount(r.amount)||!/^[A-Z]{3}$/.test(upper(r.currency)))return null;
  if(type==='payments'&&r.provider){const old=byProvider.get(r.provider);if(old){if(Number(old.amount)!==Number(r.amount)||upper(old.currency)!==upper(r.currency))return null;continue}byProvider.set(r.provider,r)}
  const c=upper(r.currency),amount=(sums.get(c)||0)+Number(r.amount);if(!Number.isSafeInteger(amount))return null;sums.set(c,amount);
 }
 return {count: type==='payments'?byProvider.size+included.filter(r=>!r.provider).length:included.length,sums:[...sums]};
}
function filterRows(rows,f,periods,now=new Date()){
 const range=periods.range(f.period,now,f.from,f.to),q=norm(f.search).toLowerCase(),[sort,direction]=f.sort.split('-'),dir=direction==='desc'?-1:1;
 return rows.filter(r=>(f.tab==='review'?r.type==='payments'&&r.eligible:r.type===f.tab)&&(!f.client||r.link==='matched'&&String(r.client?.id)===f.client)&&(!f.record||r.id===f.record||r.provider===f.record)&&periods.includes(r.date,range)&&
  (f.status==='all'||(f.tab==='review'?(f.status==='reviewed'?r.reviewed:f.status==='unreviewed'?!r.reviewed:false):r.status===f.status))&&
  (f.source==='all'||r.source===f.source)&&(f.link==='all'||r.link===f.link)&&(!q||[r.id,r.provider,r.source,r.status,r.client?.company_name,r.client?.contact_name,r.identity?.label,r.identity?.name,r.identity?.company,r.identity?.email,r.customerId,r.account,r.raw.customerid,r.raw.customer_id,r.raw.invoice_number,r.raw.title,r.raw.checkoutid,r.raw.payment_ref,r.order,money(r.amount,r.currency),r.date,r.raw.purpose,r.raw.plan].some(v=>text(v).toLowerCase().includes(q))))
 .sort((a,b)=>{let av=sort==='client'?customerLabel(a):sort==='ref'?a.id:a[sort],bv=sort==='client'?customerLabel(b):sort==='ref'?b.id:b[sort];if(sort==='amount'){if(!knownAmount(av)||!knownAmount(bv))return (+!knownAmount(av))-(+!knownAmount(bv))||a.id.localeCompare(b.id);if(a.currency!==b.currency)return text(a.currency).localeCompare(text(b.currency));return dir*(Number(av)-Number(bv))||a.id.localeCompare(b.id)}if(sort==='date'&&(!av||!bv))return (+!av)-(+!bv)||a.id.localeCompare(b.id);return dir*text(av).localeCompare(text(bv))||a.id.localeCompare(b.id)});
}
const core={buildRows,relationshipIndex,counts,totals,filterRows,safeSquareUrl,money,customerLabel,payerIdentity};
root.SHFinancePaymentsCore=core;
if(!root.document||root.document.documentElement?.dataset.adminPage!=='finance-payments')return;
const doc=root.document,$=id=>doc.getElementById(id),esc=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),icon=n=>'<i data-lucide="'+n+'"></i>',icons=()=>root.lucide?.createIcons();
const date=v=>v?new Date(/^\d{4}-\d{2}-\d{2}$/.test(v)?v+'T12:00:00':v).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'America/Los_Angeles'}):'Not recorded';
const timestamp=v=>v?new Date(v).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Los_Angeles'}):'Not recorded';
const route=(page,params={})=>page+'?'+new URLSearchParams(params);
const defaults={tab:'payments',period:'month',status:'all',source:'all',link:'all',search:'',from:'',to:'',sort:'date-desc',size:'25',record:'',client:''};
const params=new URLSearchParams(root.location.search),record=params.get('record')||'';
let f={...defaults,record,client:params.get('client')||'',period:record||params.has('client')?'all':defaults.period};if(tabs.includes(params.get('tab'))){f.tab=params.get('tab');f.period='all';if(f.tab==='review')f.status='unreviewed';}
const selection=root.SHSelection.create(),fields={period:'fp-period',status:'fp-status',source:'fp-source',link:'fp-link',search:'fp-search',from:'fp-from',to:'fp-to',sort:'fp-sort',size:'fp-size'};
let client,actor='',rows=[],raw={},errors={},loaded=false,loading=false,busy=false,page=0,detailKey='',message='',invoiceState='idle',invoiceMessage='',invoiceChecked='',generation=0,deep=!!record;
const available=()=>Object.fromEntries(Object.keys(raw).map(k=>[k,!errors[k]]));
const ready=()=>loaded&&!loading&&!busy;
const reviewReady=()=>ready()&&!errors.payments&&!errors.reviews;
const matched=()=>filterRows(rows,f,root.SHOpsPeriod),visible=()=>matched().slice(page*+f.size,(page+1)*+f.size);
const tableSource={payments:'payments',review:'reviews',manual:'manual',checkout:'squares',shop:'shop',invoices:'invoices'};
const sourceDefs={
 recordLinks:['admin_client_record_links','record_type,record_id,client_id','record_type'],
 payments:['payments','id,crmid,squareid,source,sourceid,customerid,status,amount,currency,paid,card,lastfour,receipt,created,updated,provider_id:original->>id,order_id:original->>orderid,subscription_id:original->>subscription_id','id'],
 squares:['square','id,source,crmid,userid,customerid,subscriptionid,checkoutid,plan,amount,currency,status,created,updated,portal_project_id,portal_agreement_id,portal_agreement_signature_id,agreementid,name,company,email,order_id:original->>orderid,payment_link_id:original->>paymentlinkid,checkout_url:original->>checkout_url','id'],
 manual:['portal_manual_payments','id,user_id,project_id,purpose,amount,currency,paid_at,notes','id'],
 shop:['resource_orders','id,user_id,status,subtotal_cents,discount_cents,tax_cents,total_cents,currency,square_order_id,square_link_id,checkout_url,payment_ref,created_at,paid_at,discount_code,items','id'],
 links:['admin_client_links','client_id,source,external_id','external_id'],
 clients:['admin_client_records','id,company_name,contact_name,portal_user_id,site_url,email','id'],
 reviews:['admin_action_payment_reviews','payment_id,reviewed_at,reviewed_by,restored_at,restored_by','payment_id']
};
async function all([table,fields,order]){const out=[];for(let offset=0;;offset+=500){let q=client.from(table).select(fields).order(order);if(table==='admin_client_records')q=q.is('deleted_at',null);if(table==='admin_client_links')q=q.order('source').order('client_id');if(table==='admin_client_record_links')q=q.order('record_id');const r=await q.range(offset,offset+499);if(r.error||!Array.isArray(r.data))throw Error('Source unavailable');out.push(...r.data);if(r.data.length<500)return out}}
async function edge(action){const r=await client.functions.invoke('admin-finance-invoices',{body:{action}});if(r.error||!r.data)throw Error('Finance integration unavailable. Retry.');if(!r.data.ok||!Array.isArray(r.data.items))throw Error(r.data.message||'Finance integration unavailable.');return r.data}
const accountCache=new Map();
async function directoryPage(source,query='',offset=0){
 const r=await client.functions.invoke('admin-client-directory',{body:{action:'list',source,query,offset,staff:'all'}});
 if(r.error||!Array.isArray(r.data?.items)||r.data.warnings?.length)throw Error('Customer directory unavailable');
 return r.data;
}
async function squareDirectory(){
 const out=[];for(let offset=0;;){const r=await directoryPage('square','',offset);out.push(...r.items);if(!r.more)return out;if(!r.items.length)throw Error('Customer directory pagination incomplete');offset+=r.items.length;}
}
async function accountDirectory(entries){
 const tables=Object.fromEntries(entries.map(([k,v])=>[k,v]));
 const ids=[...new Set([...(tables.manual||[]).map(x=>x.user_id),...(tables.shop||[]).map(x=>x.user_id),...(tables.squares||[]).filter(x=>!x.name&&!x.company).map(x=>x.userid)].filter(Boolean))];
 const out=[];let partial=false;for(let i=0;i<ids.length;i+=4){const chunk=ids.slice(i,i+4);await Promise.all(chunk.map(async id=>{
  const cached=accountCache.get(id);if(cached&&Date.now()-cached.time<300000){if(cached.record)out.push(cached.record);return;}
  try{const r=await directoryPage('users',id),record=r.items.find(x=>x.source==='auth_user'&&x.id===id)||null;accountCache.set(id,{record,time:Date.now()});if(record)out.push(record);}
  catch{partial=true;}
 }));}
 return ['accounts',out,partial?true:null];
}
function sync(){
 const sourceRows=scopedRows().filter(r=>f.tab==='review'?r.type==='payments'&&r.eligible:r.type===f.tab);
 const statuses=f.tab==='review'?[['all','All reviews'],['unreviewed','Needs review'],['reviewed','Reviewed']]:[['all','All statuses'],...[...new Set(sourceRows.map(r=>r.status))].sort().map(x=>[x,statusName(x)])];
 const sources=[['all','All sources'],...[...new Set(sourceRows.map(r=>r.source))].sort().map(x=>[x,x])];
 for(const [k,values] of [['status',statuses],['source',sources]]){if(!values.some(([v])=>v===f[k]))f[k]='all';$(fields[k]).innerHTML=values.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')}
 for(const [k,id] of Object.entries(fields))$(id).value=f[k];
 $('fp-custom').hidden=f.period!=='custom';$('fp-record-scope').hidden=!f.record&&!f.client;const profile=(raw.clients||[]).find(c=>String(c.id)===f.client);$('fp-scope-label').textContent=f.client?(profile?(profile.contact_name||profile.company_name||profile.email||'Client'):'Client profile unavailable'):'Showing an individual linked record';$('fp-client-back').hidden=!f.client;$('fp-client-back').href=route('clients.html',{client:f.client});$('fp-new-link').hidden=!profile||!f.client;$('fp-new-link').disabled=!profile||!f.client;
 doc.querySelectorAll('[data-fp-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.fpTab===f.tab)));
}
function selectionUI(){
 const ids=visible().map(r=>r.key),sel=selection.selected,cb=$('fp-page-check'),chosen=matched().filter(r=>sel.has(r.key));
 cb.checked=ids.length>0&&ids.every(k=>sel.has(k));cb.indeterminate=!cb.checked&&ids.some(k=>sel.has(k));cb.disabled=!ready()||!ids.length;
 $('fp-bulk').hidden=!sel.size;$('fp-selected').textContent=sel.size+' selected';$('fp-copy').disabled=!ready();
 $('fp-review').hidden=!chosen.some(r=>r.eligible&&!r.reviewed);$('fp-restore').hidden=!chosen.some(r=>r.eligible&&r.reviewed);
 $('fp-review').disabled=!reviewReady()||!chosen.every(r=>r.eligible&&!r.reviewed);
 $('fp-restore').disabled=!reviewReady()||!chosen.every(r=>r.eligible&&r.reviewed);
 for(const tr of $('fp-list').querySelectorAll('tr[data-key]')){const checked=sel.has(tr.dataset.key);tr.classList.toggle('is-selected',checked);tr.querySelector('input').checked=checked;tr.querySelector('input').disabled=!ready()}
}
function metric(title,value,sub,symbol,warning=false){return '<div class="task-metric '+(warning?'task-overdue':'')+'"><span>'+icon(symbol)+' '+esc(title)+'</span><strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>'}
const scopedRows=()=>f.client?rows.filter(r=>r.link==='matched'&&String(r.client?.id)===f.client):rows;
function metricTotal(t,title,symbol){
 const v=loaded&&!errors[t]&&(!f.client||available().clients!==false&&available().links!==false&&available().recordLinks!==false)?totals(scopedRows(),t):null;
 const total=v?(v.sums.length?v.sums.map(([c,n])=>money(n,c)).join(' · '):'$0.00'):'—';
 return metric(title,total,v?v.count+' '+(t==='manual'?'recorded payments':'completed payments'):'Source unavailable',symbol);
}
function render(){
 const c=counts(scopedRows()),m=matched(),size=+f.size,pages=Math.max(1,Math.ceil(m.length/size));page=Math.max(0,Math.min(page,pages-1));
 const tabUnavailable=t=>!loaded||!!(f.client&&(errors.links||errors.clients||errors.recordLinks||errors.squares||errors.payments||errors.shop))||!!errors[tableSource[t]]||t==='review'&&!!errors.payments||t==='invoices'&&invoiceState!=='ready';
 $('fp-metrics').innerHTML=metricTotal('payments','Square completed · all time','circle-check')+metricTotal('manual','Manual · all time','banknote')+metric('Failed attempts to review',tabUnavailable('review')?'—':c.review,'Not outstanding balances','alert-circle',true);
 doc.querySelectorAll('[data-fp-tab]').forEach(b=>b.querySelector('span').textContent=tabUnavailable(b.dataset.fpTab)?'—':String(c[b.dataset.fpTab]));
 $('fp-invoice-info').hidden=f.tab!=='invoices'||invoiceState==='ready';if(!$('fp-invoice-info').hidden){
  $('fp-invoice-info').innerHTML='<h3>'+icon('file-search')+' '+(invoiceState==='loading'?'Checking Square invoice access…':'Invoice records unavailable')+'</h3><p>'+esc(invoiceMessage||'Live Square invoice access has not yet been confirmed.')+'</p><p>Checkout attempts are not invoices. No invoice balances or counts are assumed.</p>'+(invoiceState!=='loading'?'<button class="task-btn" type="button" id="fp-retry-invoices">'+icon('refresh-cw')+' Retry Square</button>':'');
  if($('fp-retry-invoices'))$('fp-retry-invoices').onclick=()=>void loadInvoices();
 }
 const payerSecondary=r=>{const i=r.identity;if(!i)return r.provider?'Square '+r.provider.slice(0,12):r.id.slice(0,12);return [i.company&&i.company!==i.label&&!isEmail(i.company)?i.company:'',i.email&&i.email!==i.label?i.email:''].filter(Boolean).join(' · ')||i.source;};
 const statusClass=r=>['COMPLETED','PAID','RECORDED'].includes(r.status)?'good':r.eligible||['PENDING','UNPAID','PARTIALLY_PAID','PAYMENT_PENDING'].includes(r.status)?'warn':'';
 $('fp-list').innerHTML=visible().map(r=>'<tr data-key="'+esc(r.key)+'"><td><input type="checkbox" data-fp-pick aria-label="Select '+esc(customerLabel(r))+'"></td><td class="fp-customer" data-label="Customer"><button class="task-title" type="button" data-fp-open>'+esc(customerLabel(r))+'</button><small>'+esc(payerSecondary(r))+'</small></td><td data-label="Date">'+esc(date(r.date))+'</td><td data-label="Source">'+esc(r.source)+'</td><td data-label="Status"><span class="task-badge '+statusClass(r)+'">'+esc(statusName(r.status))+'</span>'+(r.eligible?'<small class="fp-review-note">'+(errors.reviews?'Review unavailable':r.reviewed?'Reviewed':'Needs review')+'</small>':'')+'</td><td data-label="Client link"><span class="fp-link '+(r.link==='matched'?'good':r.link==='conflict'?'warn':'')+'">'+icon(r.link==='matched'?'link-2':r.link==='conflict'?'alert-triangle':'link-2-off')+esc(r.link==='matched'?'Linked client':r.link==='unmatched'?'Not linked to client':clientLabel(r))+'</span>'+(r.client&&clientLabel(r)!==customerLabel(r)?'<small>'+esc(clientLabel(r))+'</small>':'')+'</td><td data-label="Amount">'+esc(money(r.amount,r.currency))+(r.type==='invoices'?'<small>'+esc(knownAmount(r.raw.balance)?money(r.raw.balance,r.currency)+' outstanding':'Balance unavailable')+'</small>':'')+'</td></tr>').join('')||'<tr><td colspan="7" class="task-empty">'+(loading||f.tab==='invoices'&&invoiceState==='loading'?'Loading records…':tabUnavailable(f.tab)?'Records unavailable. Refresh to retry.':'No matching records.')+'</td></tr>';
 $('fp-page').textContent=m.length?(1+page*size)+'–'+Math.min((page+1)*size,m.length)+' of '+m.length+' records':tabUnavailable(f.tab)?'Records unavailable':'0 matching records';
 $('fp-prev').disabled=!ready()||page===0;$('fp-next').disabled=!ready()||page>=pages-1;$('fp-refresh').disabled=loading||busy||invoiceState==='loading';
 doc.querySelectorAll('[data-fp-sort]').forEach(b=>{const [sort,dir]=f.sort.split('-');b.parentElement.setAttribute('aria-sort',b.dataset.fpSort===sort?(dir==='asc'?'ascending':'descending'):'none');const i=b.querySelector('i,svg');if(i)i.outerHTML=icon(b.dataset.fpSort===sort?(dir==='asc'?'arrow-up':'arrow-down'):'arrow-up-down')});
 let notice=loading?'Refreshing records…':message||messages[f.tab];
 if(f.tab==='invoices'&&invoiceState==='ready')notice+=' Checked '+timestamp(invoiceChecked)+' Pacific.';
 const unavailable=Object.keys(errors).filter(k=>k!=='invoices'&&errors[k]);if(unavailable.length)notice+=' Unavailable: '+unavailable.map(k=>({squares:'checkout records',links:'client links',clients:'client profiles',receipts:'receipt delivery metadata',reviews:'review status',directory:'Square customer directory',accounts:'portal account names'}[k]||k)).join(', ')+'.';
 if(!root.SHOpsPeriod.range(f.period,new Date(),f.from,f.to))notice='Choose valid start and end dates.';
 $('fp-notice').textContent=notice;$('fp-notice').classList.toggle('task-error',unavailable.length>0);
 selectionUI();if(detailKey){const r=m.find(x=>x.key===detailKey);if(r)detail(r,false);else{detailKey='';$('fp-detail').hidden=true}}icons();
}
function rebuild(){rows=buildRows(raw,available());sync();render()}
async function load(msg=''){
 if(!client||loading||busy)return;
 const gen=++generation;loading=true;message='';render();
 const [entries,receipts,directory]=await Promise.all([Promise.all(Object.entries(sourceDefs).map(async([k,v])=>{try{return [k,await all(v),null]}catch{return [k,[],true]}})),edge('receipts').then(r=>['receipts',r.items,null]).catch(()=>['receipts',[],true]),squareDirectory().then(r=>['directory',r,null]).catch(()=>['directory',[],true])]);
 const accounts=await accountDirectory(entries);
 if(gen!==generation)return;
 if(root.steadyHandsAdminSession?.user?.id!==actor){rows=[];raw={};accountCache.clear();invoiceState='idle';loaded=false;loading=false;message='Sign-in changed. Reload the workspace.';render();return}
 for(const [k,v,e] of [...entries,receipts,directory,accounts]){raw[k]=v;if(e)errors[k]=e;else delete errors[k]}
 loaded=true;loading=false;message=msg;rows=buildRows(raw,available());
 if(deep){const r=rows.find(x=>x.id===f.record||x.provider===f.record);if(r){f.tab=r.type;f.status='all';f.period='all';detailKey=r.key}else if(f.tab!=='invoices')message='The requested record is not available.';deep=false}
 const matching=new Set(matched().map(r=>r.key));for(const id of selection.selected)if(!matching.has(id))selection.selected.delete(id);
 sync();render();
}
async function loadInvoices(){
 if(!client||invoiceState==='loading'||!loaded)return;
 invoiceState='loading';invoiceMessage='';message='';render();
 try{const r=await edge('invoices');if(root.steadyHandsAdminSession?.user?.id!==actor)throw Error('Sign-in changed.');raw.invoices=r.items;if(f.record&&f.tab==='invoices')detailKey=key('invoices',f.record);invoiceChecked=r.checked_at;invoiceState='ready';delete errors.invoices;}
 catch(e){raw.invoices=[];invoiceState='error';invoiceMessage=e.message;errors.invoices=true;}
 rebuild();
}
const field=(label,value)=>'<div class="dr-detail-field"><div><small>'+esc(label)+'</small><strong>'+esc(value===null||value===undefined||value===''?'Not recorded':value)+'</strong></div></div>';
const receiptStatus=r=>errors.receipts?'Delivery metadata unavailable':!r.receiptState?'No automated delivery record':r.receiptState.accepted_at?'Accepted by email provider · '+timestamp(r.receiptState.accepted_at)+' (not confirmed delivered)':statusName(r.receiptState.state);
function detail(r,scroll=true){
 detailKey=r.key;const p=r.raw,host=$('fp-detail');host.hidden=false;
 let fields=field('Customer / payer',customerLabel(r))+field('Identity source',r.identity?.source)+field('Customer email',r.identity?.email)+field('Company',r.identity?.company)+field('Record ID',r.id)+field('Recorded date',date(r.date))+field('Source',r.source)+field('Payment / order status',statusName(r.status))+field('Amount',money(r.amount,r.currency))+field('Client relationship',clientLabel(r));
 if(r.provider)fields+=field('Square payment reference',r.provider);
 if(r.customerId||p.customerid||p.customer_id)fields+=field('Square customer ID',r.customerId||p.customerid||p.customer_id);
 if(r.account)fields+=field('Portal account ID',r.account);
 if(r.project)fields+=field('Portal project ID',r.project);
 if(r.subscription)fields+=field('Subscription ID',r.subscription);
 if(r.order)fields+=field('Square order ID',r.order);
 if(r.type==='payments'){fields+=field('Receipt',r.receipt?'Available':'Not stored')+field('Receipt email',receiptStatus(r));if(p.card||p.lastfour)fields+=field('Card',[p.card,p.lastfour?'•••• '+p.lastfour:''].filter(Boolean).join(' '));if(r.eligible)fields+=field('Review',errors.reviews?'Unavailable':r.reviewed?'Reviewed':'Needs review');if(r.review?.reviewed_at)fields+=field('Last reviewed',timestamp(r.review.reviewed_at));}
 if(r.type==='manual')fields+=field('Purpose',p.purpose)+field('Notes',p.notes);
 if(r.type==='checkout')fields+=field('Checkout ID',p.checkoutid)+field('Payment link ID',p.payment_link_id)+field('Plan / purpose',p.plan);
 if(r.type==='shop')fields+=field('Payment reference',p.payment_ref)+field('Paid date',date(p.paid_at))+field('Subtotal',money(p.subtotal_cents,p.currency))+field('Discount',money(p.discount_cents,p.currency))+field('Tax',money(p.tax_cents,p.currency));
 if(r.type==='invoices')fields+=field('Invoice number',p.invoice_number)+field('Outstanding balance',money(p.balance,p.currency))+field('Next unpaid request due',date(p.due_date))+field('Square location',p.location_id)+field('Last provider update',timestamp(p.updated_at));
 let actions='<button type="button" class="task-btn" data-fp-copy-ref="'+esc(r.id)+'">'+icon('copy')+' Copy reference</button>';
 const copyValues=[['Square ID',r.provider],['Customer ID',r.customerId||p.customerid||p.customer_id],['Customer email',r.identity?.email],['Project ID',r.project],['Order ID',r.order],['Checkout ID',p.checkoutid]].filter(([,v])=>v);
 actions+=copyValues.map(([l,v])=>'<button class="task-btn" type="button" data-fp-copy-ref="'+esc(v)+'">'+icon('copy')+' Copy '+esc(l)+'</button>').join('');
 if(r.client)actions+='<a class="task-btn" href="'+esc(route('clients.html',{client:r.client.id}))+'">'+icon('user-round')+' Linked client</a>';
 else if(r.link==='unmatched'||r.link==='conflict')actions+='<a class="task-btn" href="'+esc(route('client-directory.html',{source:r.customerId?'square':r.account?'users':'all',query:r.customerId||r.account||p.crmid||''}))+'">'+icon('link')+' Review / link customer</a>';
 if(r.subscription)actions+='<a class="task-btn" href="'+esc(route('finance-subscriptions.html',{record:r.subscription}))+'">'+icon('repeat')+' Subscription</a>';
 if(r.receipt)actions+='<a class="task-btn task-primary" target="_blank" rel="noopener noreferrer" href="'+esc(r.receipt)+'">'+icon('receipt')+' View Square receipt</a><button type="button" class="task-btn" data-fp-copy-ref="'+esc(r.receipt)+'">'+icon('copy')+' Copy receipt link</button>';
 if(r.checkoutUrl)actions+='<a class="task-btn" target="_blank" rel="noopener noreferrer" href="'+esc(r.checkoutUrl)+'">'+icon('external-link')+' Open Square '+(r.type==='invoices'?'invoice':'checkout')+'</a><button type="button" class="task-btn" data-fp-copy-ref="'+esc(r.checkoutUrl)+'">'+icon('copy')+' Copy link</button>';
 for(const id of r.relatedPayments||[])actions+='<a class="task-btn" href="'+esc(route('finance-payments.html',{record:id}))+'">'+icon('credit-card')+' Linked payment '+esc(id.slice(0,8))+'</a>';
 for(const id of r.relatedShop||[])actions+='<a class="task-btn" href="'+esc(route('finance-payments.html',{tab:'shop',record:id}))+'">'+icon('shopping-bag')+' Linked shop order '+esc(id.slice(0,8))+'</a>';
 if(r.eligible)actions+='<button class="task-btn" type="button" id="fp-detail-review" '+(!reviewReady()?'disabled':'')+'>'+icon(r.reviewed?'undo-2':'check')+' '+(r.reviewed?'Reopen review':'Mark reviewed')+'</button>';
 const unpaidRequests=r.type==='invoices'?(p.requests||[]).filter(q=>knownAmount(q.amount)&&knownAmount(q.paid)&&q.amount>q.paid):[];
 const singleDue=unpaidRequests.length>0&&unpaidRequests.every(q=>q.due_date===p.due_date);
 const templates=(r.type==='payments'&&r.status==='COMPLETED'||r.type==='manual')&&knownAmount(r.amount)&&!!r.currency?[['paid','Payment received']]:r.type==='invoices'&&knownAmount(p.balance)&&p.balance>0&&p.due_date&&singleDue&&r.checkoutUrl?[['invoice','Send invoice'],['payment-reminder','Payment reminder']]:r.type==='checkout'&&r.status==='PENDING'&&r.checkoutUrl?[['payment-link-only','Send secure checkout link']]:r.type==='shop'&&r.status==='PENDING'&&r.checkoutUrl?[['payment-link-only','Send secure checkout link']]:[];
 const email=r.client&&templates.length?'<div class="task-header-actions"><label>Template <select id="fp-template">'+templates.map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('')+'</select></label><button type="button" class="task-btn" id="fp-compose">'+icon('mail')+' Compose in Email Center</button></div><p class="ops-muted">Contact addresses are rechecked before sending. No email is sent from this page.</p>':'';
 const requests=r.type==='invoices'&&p.requests?.length?'<div class="fp-invoice-requests"><strong>Provider payment requests</strong>'+p.requests.map(q=>'<div><span>'+esc(statusName(q.type))+' · '+esc(date(q.due_date))+'</span><span>'+esc(money(q.amount,r.currency))+' requested · '+esc(money(q.paid,r.currency))+' paid</span></div>').join('')+'</div>':'';
 host.innerHTML='<div class="ac-detail-head"><div><h2>'+esc(customerLabel(r))+' · '+esc(statusName(r.status))+'</h2><p>'+esc(p.invoice_number||r.provider||r.id)+'</p></div><button type="button" class="task-icon" id="fp-detail-close" aria-label="Close details">'+icon('x')+'</button></div><div class="ac-detail-content"><div class="ac-detail-grid">'+fields+'</div>'+requests+'<p class="task-detail-info">'+esc(messages[r.eligible?'review':r.type])+'</p><div class="task-header-actions">'+actions+'</div>'+email+'</div>';
 const type={payments:'payments',manual:'portal_manual_payments',checkout:'square',shop:'resource_orders',invoices:'square_customer'}[r.type];if(type)root.SHClientLinks?.mount(host.querySelector('.task-header-actions'),{type,id:r.type==='invoices'?r.customerId:r.id,onChange:()=>load('Client link updated.')});
 $('fp-detail-close').onclick=()=>{detailKey='';host.hidden=true};if($('fp-detail-review'))$('fp-detail-review').onclick=()=>mutate([r.key],r.reviewed);
 host.querySelectorAll('[data-fp-copy-ref]').forEach(b=>b.onclick=()=>copy(b.dataset.fpCopyRef));
 if($('fp-compose'))$('fp-compose').onclick=()=>compose(r,$('fp-template').value);
 icons();if(scroll)host.scrollIntoView({block:'nearest',behavior:'smooth'});
}
async function compose(r,template){
 const b=$('fp-compose');if(!r.client||!b||!ready())return;b.disabled=true;
 try{
  const result=await client.functions.invoke('admin-client-directory',{body:{action:'recipients',source:'clients',query:r.client.id}});
  const p=result.data?.items?.find(x=>x.source==='client'&&x.id===r.client.id);
  if(result.error||!p||!p.email||!Array.isArray(p.emails)||!p.emails.includes(p.email))throw Error('No verified recipient address. Check the linked client.');
  const values=template==='paid'?{amount_paid:money(r.amount,r.currency),reference:r.provider||r.id}:template==='payment-link-only'?{payment_link:r.checkoutUrl,amount_due:money(r.amount,r.currency)}:{invoice_number:r.raw.invoice_number||r.id,amount_due:money(r.raw.balance,r.currency),due_date:date(r.raw.due_date),payment_link:r.checkoutUrl};
  const entry={...p,finance_context:{template,values}};sessionStorage.setItem('sh.composeRecipients',JSON.stringify([entry]));
  const path=route('email-center.html',{compose:'directory',template});
  if(root.steadyHandsWorkspaceHost)root.steadyHandsWorkspaceHost.navigateFrom(root,path);else root.location.href=path;
 }catch(e){message=e.message;render()}finally{if(b.isConnected)b.disabled=false}
}
async function copy(v){try{await navigator.clipboard.writeText(v);message='Copied to clipboard.';render()}catch{root.prompt('Copy reference:',v)}}
async function mutate(keys,restore){
 if(!reviewReady())return;
 const chosen=rows.filter(r=>keys.includes(r.key)&&r.eligible&&r.reviewed===restore);
 if(!chosen.length||chosen.length!==keys.length){message='Select only eligible payment attempts with the same review status.';render();return}
 if(!root.confirm((restore?'Reopen review for ':'Mark reviewed: ')+chosen.length+' attempt(s)? The original payment status will not change.'))return;
 busy=true;render();
 try{let count=0;for(let i=0;i<chosen.length;i+=1000){const ids=chosen.slice(i,i+1000).map(r=>r.id),r=await client.rpc('sh_admin_review_payment_attempts',{p_ids:ids,p_restore:restore});if(r.error||r.data!==ids.length)throw Error(r.error?.message||'Review update not confirmed');count+=r.data}
  root.SHNotifyAlerts?.();selection.clear();detailKey='';$('fp-detail').hidden=true;busy=false;await load(count+' attempt(s) '+(restore?'returned to review.':'marked reviewed.'));
 }catch(e){root.SHNotifyAlerts?.();busy=false;await load('Update not fully confirmed. Refreshed records: '+e.message)}finally{busy=false;render()}
}
function change(){page=0;selection.clear();detailKey='';$('fp-detail').hidden=true;message='';sync();render()}
function switchTab(t){if(!tabs.includes(t))return;f={...defaults,client:f.client,tab:t,period:'all',size:f.size,status:t==='review'?'unreviewed':'all'};change();if(t==='invoices'&&invoiceState!=='ready')void loadInvoices()}
$('fp-period').innerHTML=root.SHOpsPeriod.options(defaults.period);for(const [k,id] of Object.entries(fields))$(id)[k==='search'?'oninput':'onchange']=()=>{f[k]=$(id).value;change()};
doc.querySelectorAll('[data-fp-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.fpTab));
doc.querySelectorAll('[data-fp-sort]').forEach(b=>b.onclick=()=>{const [old,dir]=f.sort.split('-'),next=b.dataset.fpSort;f.sort=next+'-'+(old===next&&dir==='asc'?'desc':old===next&&dir==='desc'?'asc':next==='date'||next==='amount'?'desc':'asc');change()});
$('fp-reset').onclick=()=>{f={...defaults,client:f.client,tab:f.tab,period:'all',size:f.size,status:f.tab==='review'?'unreviewed':'all'};change()};
$('fp-new-link').onclick=async()=>{const p=(raw.clients||[]).find(c=>String(c.id)===f.client);if(!p)return;const b=$('fp-new-link');b.disabled=true;try{const result=await client.functions.invoke('admin-client-directory',{body:{action:'recipients',source:'clients',query:p.id}});const entry=result.data?.items?.find(x=>x.id===p.id&&x.source==='client');if(result.error||!entry?.email)throw Error('No verified email address. Open the client profile to add one.');sessionStorage.setItem('sh.composeRecipients',JSON.stringify([entry]));const path='email-center.html?compose=directory&draft=1';if(root.steadyHandsWorkspaceHost)root.steadyHandsWorkspaceHost.navigateFrom(root,path);else root.location.href=path;}catch(e){message=e.message;render()}finally{b.disabled=false}};
$('fp-show-all').onclick=()=>{f.record='';f.client='';const u=new URL(root.location.href);u.searchParams.delete('client');u.searchParams.delete('record');root.history.replaceState(null,'',u);change()};
$('fp-refresh').onclick=async()=>{await load();if(f.tab==='invoices')await loadInvoices()};
$('fp-prev').onclick=()=>{page--;render()};$('fp-next').onclick=()=>{page++;render()};
$('fp-page-check').onchange=e=>{selection.setPage(visible().map(r=>r.key),e.target.checked);selectionUI()};
$('fp-all').onclick=()=>{selection.setPage(matched().map(r=>r.key));selectionUI()};$('fp-clear').onclick=()=>{selection.clear();selectionUI()};
$('fp-copy').onclick=()=>copy(matched().filter(r=>selection.selected.has(r.key)).map(r=>r.id).join('\n'));
$('fp-review').onclick=()=>mutate([...selection.selected],false);$('fp-restore').onclick=()=>mutate([...selection.selected],true);
$('fp-list').addEventListener('click',e=>{const tr=e.target.closest('tr[data-key]');if(!tr||!ready())return;if(e.shiftKey||e.metaKey||e.ctrlKey||e.target.matches('[data-fp-pick]')){selection.click(tr.dataset.key,matched().map(r=>r.key),e);selectionUI();return}const r=rows.find(x=>x.key===tr.dataset.key);if(r)detail(r)});
doc.addEventListener('keydown',e=>{if(ready()&&!e.target.closest?.('#fp-detail')&&selection.key(e,visible().map(r=>r.key)))selectionUI()});
async function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;client=root.steadyHandsCRMClient;if(!actor||!client)return;sync();await load();if(f.tab==='invoices')await loadInvoices();setInterval(()=>{if(!doc.hidden&&!busy&&!loading)load()},45000)}
root.addEventListener('focus',()=>{if(actor&&!doc.hidden&&!busy)load()});
root.addEventListener('steadyhands:alerts-changed',()=>{if(actor&&!busy)load()});
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
