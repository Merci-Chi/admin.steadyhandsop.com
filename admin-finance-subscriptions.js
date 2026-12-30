/* A reporting workspace: never create, cancel, charge, or delete subscriptions. */
((root)=>{
'use strict';
const str=v=>String(v??''),norm=v=>str(v).trim(),upper=v=>norm(v).toUpperCase(),uniq=a=>[...new Set(a.filter(Boolean).map(String))];
const statusName=v=>upper(v).replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())||'Not recorded';
const active=r=>r.status==='ACTIVE',issue=r=>['PAST_DUE','DELINQUENT','FAILED'].includes(r.status),ended=r=>['CANCELED','CANCELLED','DEACTIVATED','COMPLETED','ENDED'].includes(r.status);
const dateCheck=(r,today)=>active(r)&&(!r.through||r.through<today);
const amountKnown=v=>v!==null&&v!==undefined&&v!==''&&Number.isSafeInteger(Number(v))&&Number(v)>=0;
const money=(v,c)=>{if(!amountKnown(v)||! /^[A-Z]{3}$/.test(upper(c)))return 'Not recorded';try{return new Intl.NumberFormat('en-US',{style:'currency',currency:upper(c)}).format(Number(v)/100)}catch{return 'Not recorded'}};
const dateKey=(v)=>/^\d{4}-\d\d-\d\d$/.test(str(v))?v:null;
const todayKey=(now=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const newest=(a,b)=>str(b.updated||b.created).localeCompare(str(a.updated||a.created))||str(b.id).localeCompare(str(a.id));
function buildRows(data,available={},verification={}){
 const groups=new Map(),squareMap=new Map(),clientMap=new Map((data.clients||[]).map(c=>[str(c.id),c])),refs=new Map();
 const add=(s,v,id)=>{if(!v||!id)return;const key=s+':'+v;if(!refs.has(key))refs.set(key,new Set());refs.get(key).add(str(id))};
 for(const l of data.links||[])add(l.source,l.external_id,l.client_id);for(const l of data.recordLinks||[])add('record:'+l.record_type,l.record_id,l.client_id);
 for(const c of data.clients||[])add('auth_user',c.portal_user_id,c.id);
 for(const s of data.squares||[]){if(!norm(s.subscriptionid))continue;const id=norm(s.subscriptionid);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(s);squareMap.set(str(s.id),id)}
 const attached=new Map(),payConflicts=new Set();
 for(const p of data.payments||[]){
  const direct=squareMap.get(str(p.squareid)),explicit=norm(p.subscription_id);
  if(direct&&explicit&&direct!==explicit){payConflicts.add(direct);if(groups.has(explicit))payConflicts.add(explicit);continue}
  // A referenced square row outside this subscription set cannot be overridden by a payment payload.
  if(!direct&&p.squareid&&explicit&&groups.has(explicit)){payConflicts.add(explicit);continue}
  const id=direct||explicit;if(!groups.has(id))continue;if(!attached.has(id))attached.set(id,[]);attached.get(id).push(p);
 }
 return [...groups].map(([id,snapshots])=>{
  snapshots.sort(newest);const s=snapshots[0],customerIds=uniq(snapshots.map(x=>x.customerid)),projectIds=uniq(snapshots.map(x=>x.portal_project_id)),accountIds=uniq(snapshots.map(x=>x.userid));
  const v=verification[id],provider=v?.ok&&v.id===id&&(!customerIds.length||customerIds.includes(v.customer_id))?v:null;
  const providerError=v&&!provider?(v.ok?'Square customer reference does not match stored records.':v.message||'Verification unavailable.'):null;
  const allRefs=snapshots.flatMap(x=>[['square_record',x.id],['square_customer',x.customerid],['crm',x.crmid],['auth_user',x.userid]]);
  allRefs.push(['record:subscription',id]);for(const x of snapshots)allRefs.push(['record:square',x.id]);
  if(provider?.customer_id)allRefs.push(['square_customer',provider.customer_id]);
  const clients=new Set();for(const [k,val] of allRefs)if(val)for(const cid of refs.get(k+':'+val)||[])clients.add(cid);
  const link=available.recordLinks===false||available.links===false||available.clients===false?'unknown':clients.size>1?'conflict':clients.size===1?(clientMap.has([...clients][0])?'matched':'unknown'):'unmatched';
  const client=link==='matched'?clientMap.get([...clients][0]):null;
  const payments=(attached.get(id)||[]).sort((a,b)=>str(b.paid||b.created).localeCompare(str(a.paid||a.created))||str(a.id).localeCompare(str(b.id)));
  const completed=payments.filter(p=>upper(p.status)==='COMPLETED'),lastPayment=completed.find(p=>p.paid||p.created);
  const status=upper(provider?.status||s.status)||'NOT_RECORDED',through=provider?dateKey(provider.charged_through_date):dateKey(s.chargedthrough);
  return {id,raw:s,snapshots,client,link,customerIds,projectIds,accountIds,payments,payConflicts:payConflicts.has(id),lastPayment,provider,providerError,status,storedStatus:upper(s.status)||'NOT_RECORDED',through,date:provider?dateKey(provider.start_date):dateKey(s.startdate),
   name:client?.company_name||client?.contact_name||s.company||s.name||'Customer not recorded',plan:s.plan||'Not recorded',rate:s.amount,currency:s.currency,cadence:upper(s.cadence)};
 });
}
function inTab(r,t,today){return t==='all'||t==='active'&&active(r)||t==='issues'&&issue(r)||t==='ended'&&ended(r)||t==='dates'&&dateCheck(r,today)}
function counts(rows,today){return Object.fromEntries(['all','active','issues','dates','ended'].map(t=>[t,rows.filter(r=>inTab(r,t,today)).length]))}
function monthly(rows){const sums=new Map();for(const r of rows.filter(r=>r.storedStatus==='ACTIVE')){
 if(!['MONTHLY','MONTH'].includes(r.cadence)||!amountKnown(r.rate)||! /^[A-Z]{3}$/.test(upper(r.currency)))return null;
 const k=upper(r.currency),v=(sums.get(k)||0)+Number(r.rate);if(!Number.isSafeInteger(v))return null;sums.set(k,v)
 }return [...sums]}
function filterRows(rows,f,periods,now=new Date()){
 const range=periods.range(f.period,now,f.from,f.to),q=norm(f.search).toLowerCase(),[key,direction]=f.sort.split('-'),dir=direction==='desc'?-1:1,today=todayKey(now);
 return rows.filter(r=>inTab(r,f.tab,today)&&(!f.record||r.id===f.record||r.snapshots.some(s=>s.id===f.record))&&periods.includes(r.date,range)&&(f.status==='all'||r.status===f.status)&&(f.link==='all'||r.link===f.link)&&(!q||[r.id,r.name,r.plan,r.status,r.cadence,r.currency,r.client?.contact_name,r.raw.name,r.raw.company,...r.customerIds,...r.projectIds,...r.snapshots.map(s=>s.id),money(r.rate,r.currency)].some(v=>str(v).toLowerCase().includes(q))))
 .sort((a,b)=>{let x=a[key],y=b[key];if(key==='rate'){if(!amountKnown(x)||!amountKnown(y))return (+!amountKnown(x))-(+!amountKnown(y))||a.id.localeCompare(b.id);if(a.currency!==b.currency)return str(a.currency).localeCompare(str(b.currency));return dir*(Number(x)-Number(y))||a.id.localeCompare(b.id)}
 if(!x||!y)return (+!x)-(+!y)||a.id.localeCompare(b.id);return dir*str(x).localeCompare(str(y),undefined,{sensitivity:'base'})||a.id.localeCompare(b.id)});
}
root.SHSubscriptionCore={buildRows,counts,monthly,filterRows,dateCheck,money};
if(!root.document)return;
const doc=root.document,$=id=>doc.getElementById(id),esc=v=>str(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),icon=n=>'<i data-lucide="'+n+'"></i>',icons=()=>root.lucide?.createIcons();
const formatDate=v=>v?new Date(/^\d{4}-\d\d-\d\d$/.test(v)?v+'T12:00:00-08:00':v).toLocaleDateString('en-US',{dateStyle:'medium',timeZone:'America/Los_Angeles'}):'Not recorded';
const stamp=v=>v?new Date(v).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Los_Angeles'}):'Not recorded';
const route=(p,params)=>p+'?'+new URLSearchParams(params),linkLabel=r=>({matched:'Linked client',unmatched:'No verified link',conflict:'Conflicting links',unknown:'Unavailable'}[r.link]);
const defaults={tab:'all',period:'all',search:'',status:'all',link:'all',sort:'date-desc',from:'',to:'',size:'25',record:''};
const query=new URLSearchParams(root.location.search);let f={...defaults,record:query.get('record')||''};
const fields=['period','search','status','link','sort','from','to','size'],selection=root.SHSelection.create();
let db,actor,rows=[],raw={},available={},verification={},loading=false,verifying=false,loaded=false,detailId='',page=0,message='',deep=!!f.record;
const defs={
 recordLinks:['admin_client_record_links','record_type,record_id,client_id','record_type'],
 squares:['square','id,crmid,userid,customerid,subscriptionid,name,company,plan,amount,currency,cadence,status,startdate,canceled,chargedthrough,lastpayment,created,updated,portal_project_id,portal_agreement_id','id'],
 payments:['payments','id,squareid,customerid,status,amount,currency,paid,created,subscription_id:original->>subscription_id','id'],
 clients:['admin_client_records','id,company_name,contact_name,portal_user_id,site_url','id'],
 links:['admin_client_links','client_id,source,external_id','external_id'],
 websites:['admin_client_websites','id,client_id,domain_name,site_url','id'],
 projects:['portal_website_projects','id,user_id,display_name,status','id']
};
const ready=()=>loaded&&!loading&&!verifying&&available.squares!==false&&root.steadyHandsAdminSession?.user?.id===actor;
const matched=()=>filterRows(rows,f,root.SHOpsPeriod),visible=()=>matched().slice(page*Number(f.size),(page+1)*Number(f.size));
async function all([table,fields,order]){const out=[];for(let n=0;;n+=500){let q=db.from(table).select(fields).order(order);if(table==='square')q=q.not('subscriptionid','is',null);if(table==='admin_client_links')q=q.order('source').order('client_id');if(table==='admin_client_record_links')q=q.order('record_id');const r=await q.range(n,n+499);if(r.error||!Array.isArray(r.data))throw Error('Source unavailable');out.push(...r.data);if(r.data.length<500)return out}}
function sync(){
 const statuses=[['all','All statuses'],...uniq(rows.map(r=>r.status)).sort().map(s=>[s,statusName(s)])];if(!statuses.some(([k])=>k===f.status))f.status='all';
 $('sub-status').innerHTML=statuses.map(([k,l])=>'<option value="'+esc(k)+'">'+esc(l)+'</option>').join('');
 for(const k of fields)$('sub-'+k).value=f[k];$('sub-custom').hidden=f.period!=='custom';$('sub-scope').hidden=!f.record;
}
function selectionUI(){const v=visible();$('sub-bulk').hidden=!selection.selected.size;$('sub-selected').textContent=selection.selected.size+' selected';const n=v.filter(r=>selection.selected.has(r.id)).length;$('sub-page-check').checked=!!v.length&&n===v.length;$('sub-page-check').indeterminate=n>0&&n<v.length;$('sub-page-check').disabled=!ready()||!v.length;for(const tr of $('sub-list').querySelectorAll('tr[data-key]')){const yes=selection.selected.has(tr.dataset.key);tr.classList.toggle('is-selected',yes);tr.querySelector('input').checked=yes;tr.querySelector('input').disabled=!ready()}}
const badge=r=>'<span class="task-badge '+(active(r)?'good':issue(r)?'warn':'')+'">'+esc(statusName(r.status))+'</span>';
function render(){
 const c=counts(rows,todayKey()),known=loaded&&available.squares!==false,monthlyRate=monthly(rows);
 const metrics=[['Active subscriptions',c.active,'repeat'],['Recorded active monthly rate',monthlyRate===null?'Not available':monthlyRate.length?monthlyRate.map(([k,v])=>money(v,k)).join(' / '):'—','credit-card'],['Billing issues',c.issues,'alert-circle'],['Billing dates to verify',c.dates,'calendar']];
 $('sub-metrics').innerHTML=metrics.map(([l,v,i])=>'<div class="task-metric"><span>'+icon(i)+' '+esc(l)+'</span><strong>'+esc(known?v:'—')+'</strong></div>').join('');
 doc.querySelectorAll('[data-sub-tab]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.subTab===f.tab));b.querySelector('span').textContent=known?c[b.dataset.subTab]:'—'});
 const m=matched(),pages=Math.max(1,Math.ceil(m.length/Number(f.size)));page=Math.max(0,Math.min(page,pages-1));
 $('sub-list').innerHTML=visible().map(r=>'<tr data-key="'+esc(r.id)+'"><td><input type="checkbox" data-sub-pick aria-label="Select '+esc(r.id)+'"></td><td><button class="task-title" type="button" data-sub-open>'+esc(r.name)+'</button><small title="'+esc(r.id)+'">'+esc(r.id.length>16?r.id.slice(0,12)+'…':r.id)+'</small></td><td data-label="Plan">'+esc(r.plan)+'<small>'+esc(statusName(r.cadence))+'</small></td><td data-label="Status">'+badge(r)+'<small>'+esc(r.provider?'Square verified':r.providerError?'Check failed':'Stored record')+'</small></td><td data-label="Recorded rate">'+esc(money(r.rate,r.currency))+'</td><td data-label="Charged through">'+esc(formatDate(r.through))+'</td><td data-label="Client link">'+esc(linkLabel(r))+'</td></tr>').join('')||'<tr><td colspan="7" class="task-empty">'+(loading?'Loading…':known?'No matching subscriptions.':'Subscription records unavailable.')+'</td></tr>';
 $('sub-page').textContent=m.length?(page*Number(f.size)+1)+'–'+Math.min((page+1)*Number(f.size),m.length)+' of '+m.length+' subscriptions':known?'0 matching subscriptions':'Records unavailable';
 $('sub-prev').disabled=!ready()||page===0;$('sub-next').disabled=!ready()||page===pages-1;$('sub-refresh').disabled=loading||verifying;$('sub-verify').disabled=!ready()||!rows.length;
 doc.querySelectorAll('[data-sub-sort]').forEach(b=>{const [k,d]=f.sort.split('-');b.parentElement.setAttribute('aria-sort',b.dataset.subSort===k?(d==='asc'?'ascending':'descending'):'none');const i=b.querySelector('i,svg');if(i)i.outerHTML=icon(b.dataset.subSort===k?(d==='asc'?'arrow-up':'arrow-down'):'arrow-up-down')});
 const errors=Object.keys(available).filter(k=>available[k]===false);
 $('sub-notice').textContent=loading?'Refreshing records…':verifying?'Checking recorded subscriptions with Square…':!root.SHOpsPeriod.range(f.period,new Date(),f.from,f.to)?'Choose valid start and end dates.':[message,errors.length?'Unavailable: '+errors.map(k=>({squares:'subscriptions',links:'client links',clients:'client profiles',websites:'client websites',projects:'portal projects',payments:'payment history'}[k])).join(', ')+'.':''].filter(Boolean).join(' ');
 selectionUI();if(detailId){const r=m.find(r=>r.id===detailId);if(r)detail(r,false);else close()}icons()
}
function close(){detailId='';$('sub-detail').hidden=true}
const field=(l,v,copy=false)=>'<div class="dr-detail-field"><div><small>'+esc(l)+'</small><strong>'+esc(v||'Not recorded')+'</strong></div>'+(copy&&v?'<button type="button" class="task-icon" data-sub-copy="'+esc(v)+'" aria-label="Copy '+esc(l)+'">'+icon('copy')+'</button>':'')+'</div>';
const action=(p,params,label,i)=>'<a class="task-btn" href="'+esc(route(p,params))+'">'+icon(i)+' '+esc(label)+'</a>';
function detail(r,scroll=true){detailId=r.id;const host=$('sub-detail'),s=r.raw;host.hidden=false;
 let fields=field('Subscription ID',r.id,true)+field('Recorded status',statusName(r.storedStatus))+field('Square status',r.provider?statusName(r.provider.status):r.providerError||'Not checked')+field('Stored snapshot updated',stamp(s.updated||s.created))+field('Verified at',r.provider?stamp(r.provider.checked_at):null)+field('Start date',formatDate(r.date))+field('Stored charged-through date',formatDate(s.chargedthrough))+field('Square charged-through date',r.provider?formatDate(r.through):'Not checked')+field('Recorded cancellation date',formatDate(s.canceled))+field('Square cancellation date',r.provider?formatDate(r.provider.canceled_date):'Not checked')+field('Recorded rate',money(r.rate,r.currency)+' · '+statusName(r.cadence))+field('Plan',r.plan)+field('Last linked completed payment record',available.payments===false?'Unavailable':r.lastPayment?formatDate(r.lastPayment.paid||r.lastPayment.created)+(r.lastPayment.paid?'':' (record created)'):'No linked completed payment')+field('Client relationship',linkLabel(r));
 for(const id of uniq([...r.customerIds,r.provider?.customer_id]))fields+=field('Square customer ID',id,true);for(const id of r.accountIds)fields+=field('Recorded portal account ID',id,true);for(const id of r.projectIds){fields+=field('Recorded portal project ID',id,true);const project=(raw.projects||[]).find(p=>p.id===id);if(project)fields+=field('Linked portal project',project.display_name||id)}
 if(r.client){for(const w of (raw.websites||[]).filter(w=>w.client_id===r.client.id))fields+=field('Linked client website',w.domain_name||w.site_url)}
 let actions=r.client?action('clients.html',{client:r.client.id},'Open client','user-round'):action('client-directory.html',{source:'all',query:r.customerIds[0]||r.accountIds[0]||s.crmid||r.id},'Review client links','link');
 actions+=action('finance-payments.html',{},'Payments & Invoices','credit-card');
 const paymentRows=r.payments.map(p=>'<tr><td><a href="'+esc(route('finance-payments.html',{record:p.id}))+'" title="'+esc(p.id)+'">'+esc(p.id.slice(0,8))+'…</a></td><td>'+esc(formatDate(p.paid||p.created))+'</td><td>'+esc(statusName(p.status))+'</td><td>'+esc(money(p.amount,p.currency))+'</td></tr>').join('');
 let history=available.payments===false?'Payment history unavailable.':paymentRows?'<table><thead><tr><th>Reference</th><th>Date</th><th>Status</th><th>Amount</th></tr></thead><tbody>'+paymentRows+'</tbody></table>':'No directly linked payment records.';
 if(r.payConflicts)history+='<p class="task-notice">Conflicting payment references excluded. Review in Payments &amp; Invoices.</p>';
 const email=r.client?'<div class="task-header-actions"><label>Template <select id="sub-template"><option value="subscription">Subscription activated</option><option value="subscription-failed">Subscription issue</option><option value="subscription-renew">Subscription renewed</option></select></label><button type="button" class="task-btn" id="sub-compose">'+icon('mail')+' Choose verified email</button></div>':'';
 host.innerHTML='<div class="ac-detail-head"><div><h2>'+esc(r.name)+'</h2>'+badge(r)+'</div><button class="task-icon" type="button" id="sub-close" aria-label="Close details">'+icon('x')+'</button></div><div class="ac-detail-content"><div class="ac-detail-grid">'+fields+'</div><div class="task-header-actions">'+actions+'</div>'+email+'<div class="sub-payment-history"><h3>Linked payment history</h3>'+history+'</div></div>';
 root.SHClientLinks?.mount(host.querySelector('.task-header-actions'),{type:'subscription',id:r.id,onChange:load});
 $('sub-close').onclick=close;host.querySelectorAll('[data-sub-copy]').forEach(b=>b.onclick=()=>copy(b.dataset.subCopy));if($('sub-compose'))$('sub-compose').onclick=()=>chooseEmail(r,$('sub-template').value);icons();if(scroll)host.scrollIntoView({block:'nearest',behavior:'smooth'});
}
async function copy(v){try{await root.navigator.clipboard.writeText(v);message='Copied to clipboard.';render()}catch{root.prompt('Copy reference:',v)}}
async function chooseEmail(r,template){if(!ready()||!r.client)return;const b=$('sub-compose');b.disabled=true;
 try{const result=await db.functions.invoke('admin-client-directory',{body:{action:'recipients',source:'clients',query:r.client.id}});const p=result.data?.items?.find(x=>x.source==='client'&&x.id===r.client.id);if(result.error||!p||!Array.isArray(p.emails)||!p.emails.length)throw Error('No verified recipient address. Check the linked client.');if(detailId!==r.id||!ready())return;
 const wrap=doc.createElement('div');wrap.className='task-header-actions';const sel=doc.createElement('select');sel.setAttribute('aria-label','Verified recipient');for(const email of uniq(p.emails).filter(e=>/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(e))){const o=doc.createElement('option');o.value=o.textContent=email;sel.appendChild(o)}if(!sel.options.length)throw Error('No verified recipient address.');
 const btn=doc.createElement('button');btn.type='button';btn.className='task-btn task-primary';btn.textContent='Compose in Email Center';btn.onclick=()=>{if(!ready()||detailId!==r.id)return;sessionStorage.setItem('sh.composeRecipients',JSON.stringify([{...p,email:sel.value}]));const path=route('email-center.html',{compose:'directory',template});if(root.steadyHandsWorkspaceHost)root.steadyHandsWorkspaceHost.navigateFrom(root,path);else root.location.href=path};wrap.append(sel,btn);b.parentElement.append(wrap);b.hidden=true;
 }catch(e){message=e.message;render()}finally{if(b.isConnected)b.disabled=false}
}
async function load(){if(!db||loading||verifying)return;loading=true;message='';render();const entries=await Promise.all(Object.entries(defs).map(async([k,d])=>{try{return [k,await all(d),true]}catch{return [k,[],false]}}));if(root.steadyHandsAdminSession?.user?.id!==actor){rows=[];loaded=false;loading=false;message='Sign-in changed.';render();return}for(const [k,v,ok] of entries){raw[k]=v;available[k]=ok}verification={};rows=buildRows(raw,available,verification);loaded=true;loading=false;if(deep){const r=rows.find(r=>r.id===f.record||r.snapshots.some(x=>x.id===f.record));if(r)detailId=r.id;else message='Requested subscription not available.';deep=false}selection.clear();sync();render()}
async function verify(){if(!ready())return;verifying=true;verification={};message='';render();const ids=rows.map(r=>r.id);let verified=0,problem='';for(let i=0;i<ids.length;i+=10){const batch=ids.slice(i,i+10);try{const r=await db.functions.invoke('admin-finance-subscriptions',{body:{action:'verify',ids:batch}});if(r.error||!r.data?.ok||!Array.isArray(r.data.items))throw Error(r.data?.message||'Square verification unavailable.');for(const id of batch){const item=r.data.items.find(x=>x.id===id);verification[id]=item||{ok:false,message:'No verification response.'}}}catch(e){problem=e.message;for(const id of batch)verification[id]={ok:false,message:problem}}if(root.steadyHandsAdminSession?.user?.id!==actor){rows=[];loaded=false;verifying=false;message='Sign-in changed.';render();return}}
 rows=buildRows(raw,available,verification);verified=rows.filter(r=>r.provider).length;verifying=false;message=verified+' of '+ids.length+' subscriptions checked with Square.'+(verified<ids.length?' Unverified records use stored data.':'')+(problem?' '+problem:'');selection.clear();sync();render()}
function change(){page=0;selection.clear();close();message='';sync();render()}
$('sub-period').innerHTML=root.SHOpsPeriod.options();for(const k of fields)$('sub-'+k)[k==='search'?'oninput':'onchange']=()=>{f[k]=$('sub-'+k).value;change()};
doc.querySelectorAll('[data-sub-tab]').forEach(b=>b.onclick=()=>{f.tab=b.dataset.subTab;f.status='all';f.record='';change()});
doc.querySelectorAll('[data-sub-sort]').forEach(b=>b.onclick=()=>{const [k,d]=f.sort.split('-');f.sort=b.dataset.subSort+'-'+(k===b.dataset.subSort&&d==='asc'?'desc':'asc');change()});
$('sub-reset').onclick=()=>{f={...defaults,tab:f.tab,size:f.size};change()};$('sub-show-all').onclick=()=>{f.record='';change()};
$('sub-prev').onclick=()=>{page--;render()};$('sub-next').onclick=()=>{page++;render()};$('sub-refresh').onclick=load;$('sub-verify').onclick=verify;
$('sub-page-check').onchange=e=>{selection.setPage(visible().map(r=>r.id),e.target.checked);selectionUI()};$('sub-select-all').onclick=()=>{selection.setPage(matched().map(r=>r.id));selectionUI()};$('sub-clear').onclick=()=>{selection.clear();selectionUI()};$('sub-copy').onclick=()=>copy(matched().filter(r=>selection.selected.has(r.id)).map(r=>r.id).join('\n'));
$('sub-list').addEventListener('click',e=>{const tr=e.target.closest('tr[data-key]');if(!tr||!ready())return;if(e.shiftKey||e.ctrlKey||e.metaKey||e.target.matches('[data-sub-pick]')){selection.click(tr.dataset.key,matched().map(r=>r.id),e);selectionUI();return}const r=rows.find(r=>r.id===tr.dataset.key);if(r)detail(r)});
doc.addEventListener('keydown',e=>{if(ready()&&!e.target.closest?.('#sub-detail')&&selection.key(e,visible().map(r=>r.id)))selectionUI()});
async function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;db=root.steadyHandsCRMClient;if(!actor||!db){actor=null;return}sync();await load()}
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
