/* The Action Center is a projection of the owning queues, not a second task database. */
((root)=>{
'use strict';
const owners={
 'requests.html':'Client & Website Requests','developer-requests.html':'Developer Requests','support-tickets.html':'Support Tickets',
 'clients.html':'Clients','develop.html':'Development Workspace','tasks.html':'Tasks & Assignments','follow-ups.html':'Follow-ups','client-websites.html':'Websites & Domains',
 'payouts.html':'Payouts','bookings.html':'Bookings','finance-subscriptions.html':'Subscriptions',
 'email-center.html':'Email Center','email-automations.html':'Automations','newsletters.html':'Newsletters',
 'finance-payments.html':'Payments & Invoices','agreement-actions.html':'Agreement Actions'
};
const tabs=['attention','review','waiting','reviewed'];
const labels={attention:'Needs attention',review:'Payment review',waiting:'Awaiting signatures',reviewed:'Reviewed'};
const help={
 attention:'Open source records that require attention. Counts are owned by the corresponding sidebar pages.',
 review:'Failed payment attempts are not proof of an outstanding invoice. Verify payment history before contacting a client.',
 waiting:'Unsigned or unacknowledged agreements are waiting on their recipients, not counted as urgent alerts.',
 reviewed:'Previously reviewed payment attempts. Undo review returns eligible failed attempts to Payment review without changing the payment.'
};
const pretty=s=>String(s||'Not recorded').replace(/[_-]/g,' ').replace(/^./,c=>c.toUpperCase());
const text=(...args)=>args.find(x=>typeof x==='string'&&x.trim())||'';
const route=(page,params={})=>page+(Object.keys(params).length?'?'+new URLSearchParams(params).toString():'');
function record(page,table,r,props={}){
 const id=String(r.id??r.code??'');if(!id)return null;
 return {key:table+':'+id,id,source:page,sourceLabel:owners[page],group:'attention',title:owners[page],subtitle:'',date:r.created_at||r.created||null,status:pretty(r.status),priority:'normal',route:route(page,{record:id}),reference:id,...props};
}
function siteIssue(r,day,until){
 const down=['down','error','unreachable','degraded'].includes(r.health_status),problems=[];
 if(down)problems.push('Website '+pretty(r.health_status).toLowerCase());
 for(const [key,label] of [['domain_expires_on','Domain'],['hosting_renews_on','Hosting'],['ssl_expires_on','SSL']])if(r[key]&&r[key]<=until)problems.push(label+(r[key]<day?' expired / overdue':' renewal due')+' · '+r[key]);
 const dates=[r.domain_expires_on,r.hosting_renews_on,r.ssl_expires_on].filter(x=>x&&x<=until).sort();
 return {subtitle:problems.join(' · '),date:dates[0]||r.updated_at,status:down?'Health issue':'Renewal due',priority:down||dates.some(x=>x<day)?'high':'normal'};
}
function sourceRecord(page,table,r,now=new Date(),core=root.SHAdminAlertsCore){
 switch(table){
  case 'website_requests':return record(page,table,r,{title:'New website request',subtitle:text(r.company_name),route:route(page,{record:'website:'+r.id})});
  case 'portal_service_requests':return record(page,table,r,{title:text(r.title,'New client request'),subtitle:text(r.company_name),route:route(page,{record:'portal:'+r.id})});
  case 'preview_developer_requests':return record(page,table,r,{title:'New developer request',subtitle:text(r.business_name,r.site_slug)});
  case 'sh_email_support_tickets':return record(page,table,r,{title:pretty(r.operation)+' support ticket',subtitle:pretty(r.app_key),reference:r.support_code||r.id,priority:r.priority==='high'?'high':r.priority==='low'?'low':'normal',route:route(page,{code:r.support_code||''})});
  case 'development_requests':return record(page,table,r,{title:'New development request',subtitle:text(r.company_name)});
  case 'outreach_tasks':return record(page,table,r,{title:text(r.title,'Overdue task'),date:r.due_at,status:'Overdue',priority:r.priority==='high'?'high':'normal',route:route(page,{task:r.id,user:r.assigned_to})});
  case 'crm':return record(page,table,r,{title:'CRM callback due',subtitle:text(r.company,r.name),date:r.callbackat||r.callbackdate,status:'Due',priority:'normal'});
  case 'admin_client_records':return record(page,table,r,{title:r.birthday_days===0?'Client birthday today':'Upcoming client birthday',subtitle:text(r.contact_name,r.company_name,r.email),date:r.birthday_due_on,status:r.birthday_days===0?'Today':r.birthday_days===1?'Tomorrow':'In '+r.birthday_days+' days',priority:'normal',route:route(page,{client:r.id})+'#overview'});
  case 'admin_client_websites':return record(page,table,r,{title:text(r.domain_name,r.company_name,'Website issue'),...siteIssue(r,core.dayInPacific(now),core.dayInPacific(new Date(+now+30*86400000)))});
  case 'callcenter_commissions':return record(page,table,r,{title:r.commission_amount_cents==null?'Commission amount needs review':'Commission pending',subtitle:text(r.client_name),amount:r.commission_amount_cents,currency:'USD',route:route(page,{record:r.id})});
  case 'callcenter_referral_bonuses':return record(page,table,r,{title:'Referral bonus pending',subtitle:text(r.callcenter_commissions?.client_name),amount:r.amount_cents,currency:'USD',route:route(page,{referral:r.id})});
  case 'sh_consultation_bookings':return record(page,table,r,{title:'New consultation booking',subtitle:text(r.business_name,r.customer_name),appointment:r.start_at,status:'Submitted'});
  case 'square':return record(page,table,r,{title:'Subscription issue',subtitle:text(r.company,r.name),date:r.updated||r.created,priority:'high',reference:r.subscriptionid,route:route(page,{record:r.subscriptionid})});
  default:return null;
 }
}
function paymentRecords(payments,reviews,links=[],clients=[],squares=[],linksAvailable=true){
 const byId=new Map(reviews.map(x=>[String(x.payment_id),x])),names=new Map(clients.map(x=>[String(x.id),x.company_name]));
 const linkMap=new Map();
 for(const l of links){const key=l.source+':'+l.external_id;if(!linkMap.has(key))linkMap.set(key,new Set());linkMap.get(key).add(String(l.client_id))}
 for(const c of clients)if(c.portal_user_id){const key='auth_user:'+c.portal_user_id;if(!linkMap.has(key))linkMap.set(key,new Set());linkMap.get(key).add(String(c.id))}
 const squareById=new Map(squares.map(x=>[String(x.id),x]));
 return payments.flatMap(p=>{
  const review=byId.get(String(p.id)),activeReview=root.SHAdminAlertsCore.reviewedPayment(review),eligible=root.SHAdminAlertsCore.failedPayment(p);
  if(!eligible&&!activeReview)return [];
  const square=squareById.get(String(p.squareid)),ids=new Set();
  for(const [source,value] of [['square_customer',p.customerid],['crm',p.crmid],['square_record',p.squareid],['square_customer',square?.customerid],['crm',square?.crmid],['auth_user',square?.userid]])if(value)for(const i of linkMap.get(source+':'+value)||[])ids.add(i);
  const clientId=ids.size===1?[...ids][0]:null;
  return [record('finance-payments.html','payments',p,{title:eligible?'Failed payment attempt':'Reviewed payment attempt',subtitle:!linksAvailable?'Client links unavailable':clientId?(names.get(clientId)||'Linked client'):ids.size>1?'Conflicting client links':'Unlinked payment',group:activeReview?'reviewed':'review',status:pretty(String(p.status||'').toLowerCase()),date:p.created,clientId,customer:p.customerid,amount:p.amount,currency:p.currency,review,eligible})];
 });
}
function waitingRecords(actions){
 return actions.filter(a=>String(a.status||'').toLowerCase()==='pending'&&!a.signed_at&&!a.completed_at&&!a.agreed_at&&!a.signature_at).map(a=>record('agreement-actions.html','agreements',a,{group:'waiting',title:'Agreement awaiting signature',subtitle:text(a.signature_name,a.associate_name==='Awaiting associate entry'?'':a.associate_name,a.email,pretty(a.document_key)),date:a.issued_at,status:'Pending',reference:String(a.code||''),route:route('agreement-actions.html',{record:a.code||''})})).filter(Boolean);
}
function emailRecord(page,r){
 return record(page,'email_jobs',r,{title:r.status==='failed'?'Email delivery failed':'Email awaiting review',subtitle:text(r.subject),priority:r.status==='failed'?'high':'normal',route:route(page,{tab:'attention',job:r.id}),date:r.created_at,status:pretty(r.status)});
}
function filterRows(rows,f,periods,now=new Date()){
 const q=String(f.search||'').trim().toLowerCase(),range=periods.range(f.period,now,f.from,f.to),rank={high:0,normal:1,low:2};
 return rows.filter(r=>r.group===f.tab&&(f.source==='all'||r.source===f.source)&&(f.status==='all'||r.status===f.status)&&periods.includes(r.date,range)&&(!q||[r.title,r.subtitle,r.reference,r.sourceLabel,r.status,r.customer].some(x=>String(x||'').toLowerCase().includes(q))))
 .sort((a,b)=>(f.sort==='priority'?(rank[a.priority]??1)-(rank[b.priority]??1):0)||(f.sort==='source'?a.sourceLabel.localeCompare(b.sourceLabel):0)||(f.sort==='oldest'?String(a.date||'').localeCompare(String(b.date||'')):String(b.date||'').localeCompare(String(a.date||'')))||a.key.localeCompare(b.key));
}
function pageCounts(rows){return Object.fromEntries(tabs.map(t=>[t,rows.filter(x=>x.group===t).length]))}
async function all(client,table,fields,order='id',configure=q=>q){
 let rows=[];for(let offset=0;;){const result=await configure(client.from(table).select(fields)).order(order).range(offset,offset+499);
 if(result.error||!Array.isArray(result.data))throw Error(result.error?.message||'Records unavailable');
 rows.push(...result.data);if(result.data.length<500)return rows;offset+=result.data.length}
}
async function loadEmail(client,page,actor){
 const {data,error}=await client.auth.getSession(),session=data?.session;
 if(error||session?.user?.id!==actor||!session.access_token)throw Error('Email session changed');
 const rows=[];for(let offset=0;;){const result=await client.functions.invoke('sh-email-control',{body:{action:'state',status:'attention',offset,limit:100,newsletter:page==='newsletters.html',automated:page==='email-automations.html'},headers:{Authorization:'Bearer '+session.access_token}});
 const v=result.data;if(result.error||!v?.isAdmin||!Array.isArray(v.jobs)||!Number.isSafeInteger(v.total))throw Error('Email queue unavailable');
 for(const j of v.jobs)if(['review','failed'].includes(j.status)&&(page==='newsletters.html'?j.newsletter===true:j.newsletter===false&&(page==='email-automations.html'?!!j.automation_id:!j.automation_id)))rows.push(emailRecord(page,j));
 offset+=v.jobs.length;if(offset>=v.total)return rows;if(!v.jobs.length)throw Error('Email queue changed; refresh');
 }
}
const core={owners,tabs,sourceRecord,paymentRecords,waitingRecords,emailRecord,filterRows,pageCounts,loadEmail};
root.SHActionCenterCore=core;
if(!root.document||!root.document.getElementById('ac-list'))return;
const doc=root.document,$=id=>doc.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons=()=>root.lucide?.createIcons();
const icon=n=>'<i data-lucide="'+n+'"></i>';
const format=v=>v?(/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T12:00:00').toLocaleDateString():new Date(v).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})):'Not recorded';
const cash=(a,c)=>{if(a==null||!c)return 'Not recorded';try{return new Intl.NumberFormat('en-US',{style:'currency',currency:c}).format(Number(a)/100)}catch{return String(a)+' '+c}};
const defaults={tab:'attention',search:'',source:'all',status:'all',period:'all',from:'',to:'',sort:'priority',size:'25'};
let f={...defaults},actor='',client,rows=[],errors=new Map(),loaded=false,loading=false,busy=false,reviewAvailable=false,page=0,detailKey='',message='',generation=0;
const selection=root.SHSelection.create(),fields={search:'ac-search',source:'ac-source',status:'ac-status',period:'ac-period',sort:'ac-sort',from:'ac-from',to:'ac-to',size:'ac-size'};
const matched=()=>filterRows(rows,f,root.SHOpsPeriod);
const visible=()=>matched().slice(page*+f.size,(page+1)*+f.size);
const ready=()=>loaded&&!loading&&!busy;
function groupFailed(group){return group==='attention'?[...errors.keys()].some(k=>k.startsWith('attention:')):group==='waiting'?errors.has('waiting'):errors.has('payment')}
function tally(group,counts){return loaded?(groupFailed(group)?(counts[group]?counts[group]+'+':'—'):String(counts[group])):'—'}
function sync(){
 const groupRows=rows.filter(r=>r.group===f.tab);
 for(const [key,values] of [['source',[...new Set(groupRows.map(r=>r.source))].map(x=>[x,owners[x]]).sort((a,b)=>a[1].localeCompare(b[1]))],['status',[...new Set(groupRows.map(r=>r.status))].sort().map(x=>[x,x])]]){
  const options=[['all','All '+(key==='source'?'sources':'statuses')],...values];if(!options.some(([v])=>v===f[key]))f[key]='all';
  $(fields[key]).innerHTML=options.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('');
 }
 for(const [k,id] of Object.entries(fields))$(id).value=f[k];
 $('ac-custom').hidden=f.period!=='custom';
 doc.querySelectorAll('[data-ac-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.acTab===f.tab)));
}
function selectionUI(){
 const ids=visible().map(r=>r.key),sel=selection.selected,cb=$('ac-page-check');cb.checked=ids.length>0&&ids.every(k=>sel.has(k));cb.indeterminate=!cb.checked&&ids.some(k=>sel.has(k));cb.disabled=!ready()||!ids.length;
 $('ac-bulk').hidden=!sel.size;$('ac-selected').textContent=sel.size+' selected';
 $('ac-review').hidden=f.tab!=='review';$('ac-restore').hidden=f.tab!=='reviewed';
 $('ac-review').disabled=!ready()||!reviewAvailable;
 $('ac-restore').disabled=!ready()||!reviewAvailable||matched().some(r=>sel.has(r.key)&&!r.eligible);
 $('ac-copy').disabled=!ready();
 for(const tr of $('ac-list').querySelectorAll('tr[data-key]')){const checked=sel.has(tr.dataset.key);tr.classList.toggle('is-selected',checked);tr.querySelector('input').checked=checked;tr.querySelector('input').disabled=!ready()}
}
function metric(group,counts,symbol){return '<button type="button" class="task-metric request-metric '+(group==='attention'?'task-overdue':'')+'" data-ac-metric="'+group+'"><span>'+icon(symbol)+' '+labels[group]+'</span><strong>'+tally(group,counts)+'</strong></button>'}
function render(){
 const count=pageCounts(rows),m=matched(),size=+f.size,pages=Math.max(1,Math.ceil(m.length/size));page=Math.max(0,Math.min(pages-1,page));
 $('ac-metrics').innerHTML=metric('attention',count,'bell-ring')+metric('review',count,'credit-card')+metric('waiting',count,'clock');
 doc.querySelectorAll('[data-ac-tab]').forEach(b=>b.querySelector('span').textContent=tally(b.dataset.acTab,count));
 $('ac-list').innerHTML=visible().map(r=>'<tr data-key="'+esc(r.key)+'"><td><input type="checkbox" data-ac-pick aria-label="Select '+esc(r.title)+'"></td><td><button class="task-title" type="button" data-ac-open>'+esc(r.title)+'</button><small>'+esc(r.subtitle||('Ref. '+(r.group==='waiting'?r.reference.slice(0,4)+'…':r.reference.slice(0,12))))+'</small></td><td data-label="Source">'+esc(r.sourceLabel)+'</td><td data-label="Recorded / due">'+esc(format(r.date))+'</td><td data-label="Status"><span class="task-badge '+(r.group==='reviewed'?'good':r.priority==='high'||r.group==='attention'||r.group==='review'?'warn':'')+'">'+esc(r.group==='reviewed'?'Reviewed':r.status)+'</span>'+(r.priority==='high'?'<small class="ac-high">'+icon('alert-circle')+' High priority</small>':'')+'</td><td class="task-row-actions"><button class="task-icon" type="button" data-ac-open aria-label="View details">'+icon('eye')+'</button><a class="task-icon" aria-label="Open source record" href="'+esc(r.route)+'">'+icon('arrow-up-right')+'</a></td></tr>').join('')||'<tr><td colspan="6" class="task-empty">'+(loading?'Loading records…':!loaded?'Records unavailable. Refresh to retry.':groupFailed(f.tab)?'No available matching records. Some sources could not be loaded.':'No matching records.')+'</td></tr>';
 $('ac-page').textContent=m.length?(1+page*size)+'–'+Math.min((page+1)*size,m.length)+' of '+m.length+' records':'0 matching records';
 $('ac-prev').disabled=!ready()||page===0;$('ac-next').disabled=!ready()||page>=pages-1;$('ac-refresh').disabled=loading||busy;
 let status=loading?'Refreshing records…':message||(f.tab==='review'?help.review:'');
 if(loaded&&errors.size)status+=(status?' · ':'')+'Unavailable: '+[...errors.values()].join(', ')+'. Counts may be incomplete.';
 if(!root.SHOpsPeriod.range(f.period,new Date(),f.from,f.to))status='Choose valid start and end dates.';
 $('ac-notice').textContent=status;$('ac-notice').classList.toggle('task-error',errors.size>0);
 selectionUI();
 if(detailKey){const r=rows.find(x=>x.key===detailKey);if(!r||r.group!==f.tab){detailKey='';$('ac-detail').hidden=true}else detail(r,false)}
 icons();
}
async function load(msg=''){
 if(loading||busy||!client)return;
 const gen=++generation;loading=true;message='';render();
 const A=root.SHAdminAlertsCore,now=new Date(),entries=[],recordList=[],issues=new Map();let canReview=false;
 async function put(key,label,fn){
  try{const result=await fn();recordList.push(...result.filter(Boolean))}
  catch(e){issues.set(key,label);console.warn('Action Center source unavailable:',label,e?.message)}
 }
 for(const [owner,defs] of Object.entries(A.sources)){
  entries.push(put('attention:'+owner,owners[owner],async()=>{const results=await Promise.all(defs.map(async def=>(await A.readSourceRows(client,def,now,actor)).map(r=>sourceRecord(owner,def.table,r,now,A))));return results.flat()}));
 }
 entries.push(put('attention:bookings','Bookings',async()=>(await A.readSourceRows(client,A.bookingSource,now,actor)).map(r=>sourceRecord('bookings.html',A.bookingSource.table,r,now,A))));
 for(const owner of A.emailPages)entries.push(put('attention:'+owner,owners[owner],()=>loadEmail(client,owner,actor)));
 entries.push(put('waiting','Agreement Actions',async()=>{const r=await client.rpc('sh_admin_agreement_actions');if(r.error||!Array.isArray(r.data?.actions))throw Error('Agreement actions unavailable');return waitingRecords(r.data.actions)}));
 entries.push(put('payment','Payment review',async()=>{
  const [payments,reviews]=await Promise.all([all(client,'payments','id,customerid,crmid,squareid,status,amount,currency,created'),all(client,'admin_action_payment_reviews','payment_id,reviewed_at,reviewed_by,restored_at,restored_by','payment_id')]);
  let links=[],clients=[],squares=[],linksAvailable=true;
  try{[links,clients,squares]=await Promise.all([all(client,'admin_client_links','client_id,source,external_id','external_id',q=>q.order('source').order('client_id')),all(client,'admin_client_records','id,company_name,portal_user_id'),all(client,'square','id,userid,customerid,crmid')])}
  catch(e){linksAvailable=false;issues.set('payment-links','Verified payment links');console.warn('Action Center client linking unavailable:',e?.message)}
  canReview=true;return paymentRecords(payments,reviews,links,clients,squares,linksAvailable);
 }));
 await Promise.all(entries);
 if(gen!==generation)return;
 if(root.steadyHandsAdminSession?.user?.id!==actor){rows=[];loading=false;loaded=false;message='Sign-in changed. Reload the workspace.';render();return}
 rows=[...new Map(recordList.map(r=>[r.key,r])).values()];errors=issues;reviewAvailable=canReview;loaded=true;loading=false;message=msg;
 const valid=new Set(matched().map(r=>r.key));for(const key of selection.selected)if(!valid.has(key))selection.selected.delete(key);
 sync();render();
}
function detail(r,scroll=true){
 detailKey=r.key;const host=$('ac-detail');host.hidden=false;
 const field=(label,value)=>'<div class="dr-detail-field"><div><small>'+esc(label)+'</small><strong>'+esc(value||'Not recorded')+'</strong></div></div>';
 const note=r.group==='attention'?'Manage this issue in its owning page. Source status changes automatically update the Action Center.':r.group==='waiting'?help.waiting:help.review;
 host.innerHTML='<div class="ac-detail-head"><div><h2>'+esc(r.title)+'</h2><p>'+esc(r.subtitle)+'</p></div><button type="button" class="task-icon" id="ac-detail-close" aria-label="Close details">'+icon('x')+'</button></div><div class="ac-detail-content"><div class="ac-detail-grid">'+field('Reference',r.group==='waiting'?r.reference.slice(0,4)+'…':r.reference)+field('Source',r.sourceLabel)+field('Source status',r.status)+field('Recorded / due',format(r.date))+(r.appointment?field('Appointment',format(r.appointment)):'')+(r.amount!=null?field('Recorded amount',cash(r.amount,r.currency)):'')+(r.customer?field('Square customer ID',r.customer):'')+(r.review?.reviewed_at?field('Last reviewed',format(r.review.reviewed_at)):'')+(r.review?.restored_at?field('Review restored',format(r.review.restored_at)):'')+'</div><p class="task-detail-info">'+esc(note)+'</p><div class="task-header-actions"><a class="task-btn task-primary" href="'+esc(r.route)+'">'+icon('arrow-up-right')+' Open '+esc(r.sourceLabel)+'</a>'+(r.clientId?'<a class="task-btn" href="'+esc(route('clients.html',{client:r.clientId}))+'">'+icon('user-round')+' Linked client</a>':'')+(r.group!=='waiting'?'<button class="task-btn" type="button" id="ac-detail-copy">'+icon('copy')+' Copy reference</button>':'')+(r.eligible&&['review','reviewed'].includes(r.group)?'<button class="task-btn" id="ac-detail-review" type="button" '+(!ready()||!reviewAvailable?'disabled':'')+'>'+icon(r.group==='reviewed'?'undo-2':'check')+' '+(r.group==='reviewed'?'Undo review':'Mark reviewed')+'</button>':'')+'</div></div>';
 $('ac-detail-close').onclick=()=>{detailKey='';host.hidden=true};
 if($('ac-detail-copy'))$('ac-detail-copy').onclick=()=>copy(r.reference);
 if($('ac-detail-review'))$('ac-detail-review').onclick=()=>mutate([r.key],r.group==='reviewed');
 icons();if(scroll)host.scrollIntoView({block:'nearest',behavior:'smooth'});
}
async function copy(value){try{await navigator.clipboard.writeText(value);message='Copied to clipboard.';render()}catch{root.prompt('Copy reference:',value)}}
async function mutate(keys,restore){
 if(!ready()||!reviewAvailable)return;
 const selected=rows.filter(r=>keys.includes(r.key)&&r.group===(restore?'reviewed':'review')&&r.eligible);
 if(!selected.length||selected.length!==keys.length){message='Refresh the queue before reviewing these records.';render();return}
 if(!root.confirm((restore?'Undo review for ':'Mark reviewed: ')+selected.length+' payment attempt(s)? The original payment status will not change.'))return;
 busy=true;render();
 try{let count=0;for(let i=0;i<selected.length;i+=1000){const ids=selected.slice(i,i+1000).map(r=>r.id);const r=await client.rpc('sh_admin_review_payment_attempts',{p_ids:ids,p_restore:restore});if(r.error||r.data!==ids.length)throw Error(r.error?.message||'Review update was not confirmed');count+=r.data}root.SHNotifyAlerts?.();selection.clear();detailKey='';$('ac-detail').hidden=true;busy=false;await load(count+' payment attempt(s) '+(restore?'returned to review.':'marked reviewed.'));}
 catch(e){root.SHNotifyAlerts?.();busy=false;await load('Review update not fully confirmed: '+e.message+'. The displayed state has been refreshed.')}
 finally{busy=false;render()}
}
function change(){page=0;selection.clear();detailKey='';$('ac-detail').hidden=true;sync();render()}
function switchTab(t){if(!tabs.includes(t))return;f.tab=t;f.source='all';f.status='all';change()}
$('ac-period').innerHTML=root.SHOpsPeriod.options();
for(const [k,id] of Object.entries(fields))$(id)[k==='search'?'oninput':'onchange']=()=>{f[k]=$(id).value;change()};
doc.querySelectorAll('[data-ac-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.acTab));
$('ac-metrics').onclick=e=>{const b=e.target.closest('[data-ac-metric]');if(b)switchTab(b.dataset.acMetric)};
$('ac-reset').onclick=()=>{f={...defaults,tab:f.tab,size:f.size};change()};
$('ac-refresh').onclick=()=>load();$('ac-prev').onclick=()=>{page--;render()};$('ac-next').onclick=()=>{page++;render()};
$('ac-page-check').onchange=e=>{selection.setPage(visible().map(r=>r.key),e.target.checked);selectionUI()};$('ac-select-all').onclick=()=>{selection.setPage(matched().map(r=>r.key));selectionUI()};$('ac-clear').onclick=()=>{selection.clear();selectionUI()};
$('ac-copy').onclick=()=>copy(matched().filter(r=>selection.selected.has(r.key)).map(r=>r.group==='waiting'?r.reference.slice(0,4)+'…':r.reference).join('\n'));
$('ac-review').onclick=()=>mutate([...selection.selected],false);$('ac-restore').onclick=()=>mutate([...selection.selected],true);
$('ac-list').addEventListener('click',e=>{const tr=e.target.closest('tr[data-key]');if(!tr||!ready()||e.target.closest('a'))return;
 if(e.shiftKey||e.ctrlKey||e.metaKey||e.target.matches('[data-ac-pick]')){selection.click(tr.dataset.key,matched().map(r=>r.key),e);selectionUI();return}
 const r=rows.find(x=>x.key===tr.dataset.key);if(r)detail(r);
});
doc.addEventListener('keydown',e=>{if(ready()&&!e.target.closest?.('#ac-detail')&&selection.key(e,visible().map(r=>r.key)))selectionUI()});
function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;client=root.steadyHandsCRMClient;if(!actor||!client)return;sync();load();setInterval(()=>{if(!doc.hidden&&!busy)load()},45000)}
root.addEventListener('focus',()=>{if(actor&&!doc.hidden&&!busy)load()});
root.addEventListener('steadyhands:alerts-changed',()=>{if(actor&&!busy)load()});
root.addEventListener('steadyhands:bookings-changed',()=>{if(actor&&!busy)load()});
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
