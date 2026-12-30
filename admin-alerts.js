/* Actionable counts only; server/RLS remains authoritative. One owning destination per source. */
((root)=>{
'use strict';
const statusCount=(table,filter,fields='id',transform=null)=>({table,filter,fields,transform});
function dayInPacific(date=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const get=k=>parts.find(p=>p.type===k).value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
// Month and day are stored against leap year 2000; calculate occurrences in
// the business timezone. Feb 29 is observed Feb 28 during non-leap years.
function birthdayOccurrence(birthday,now=new Date()){
 if(!/^2000-\d{2}-\d{2}$/.test(String(birthday||'')))return null;
 const day=dayInPacific(now),month=Number(birthday.slice(5,7)),dom=Number(birthday.slice(8,10));
 if(month<1||month>12||dom<1||dom>new Date(Date.UTC(2000,month,0)).getUTCDate())return null;
 const inYear=year=>new Date(Date.UTC(year,month-1,Math.min(dom,new Date(Date.UTC(year,month,0)).getUTCDate()))).toISOString().slice(0,10);
 let year=Number(day.slice(0,4)),date=inYear(year);if(date<day)date=inYear(year+1);
 return {date,days:Math.round((Date.parse(date)-Date.parse(day))/86400000)};
}
function birthdayAlerts(rows,now=new Date()){
 return rows.flatMap(r=>{const next=birthdayOccurrence(r.birthday,now);return !r.deleted_at&&next&&next.days<=7&&r.birthday_acknowledged_on!==next.date?[{...r,birthday_due_on:next.date,birthday_days:next.days}]:[];});
}
const dueCallbackRows=rows=>rows.filter(x=>!['dnc','donotcall','donotcontact'].includes(String(x.outcome||'').toLowerCase().replace(/[^a-z]/g,'')));
function subscriptionIssues(rows){
 const latest=new Map();
 for(const row of rows){
  if(!row.subscriptionid)continue;
  const previous=latest.get(row.subscriptionid);
  if(!previous||String(row.updated||row.created||'')>String(previous.updated||previous.created||''))latest.set(row.subscriptionid,row);
 }
 return [...latest.values()].filter(x=>['PAST_DUE','DELINQUENT','FAILED'].includes(String(x.status||'').toUpperCase()));
}
const bookingSource=statusCount('sh_consultation_bookings',q=>q.eq('status','submitted'),'id,business_name,customer_name,status,created_at,start_at');
const sources={
 'requests.html':[
  statusCount('website_requests',q=>q.is('deleted_at',null).in('status',['new','submitted']),'id,company_name,status,created_at'),
  statusCount('portal_service_requests',q=>q.is('deleted_at',null).in('status',['new','submitted']),'id,company_name,title,status,created_at')
 ],
 'developer-requests.html':[statusCount('preview_developer_requests',q=>q.is('deleted_at',null).eq('status','new'),'id,business_name,site_slug,status,created_at')],
 'support-tickets.html':[statusCount('sh_email_support_tickets',q=>q.is('deleted_at',null).or('status.eq.open,and(status.eq.in_progress,priority.eq.high)'),'id,support_code,operation,status,priority,created_at,app_key')],
 'develop.html':[statusCount('development_requests',q=>q.eq('status','new').is('viewed_at',null),'id,company_name,status,created_at,crm_id')],
 'tasks.html':[statusCount('outreach_tasks',(q,now,user)=>q.is('deleted_at',null).eq('assigned_to',user).eq('status','open').lte('due_at',now.toISOString()),'id,title,assigned_to,status,priority,due_at,created_at')],
 'follow-ups.html':[statusCount('crm',(q,now)=>q.eq('stage','callback').or('do_not_call.eq.false,do_not_call.is.null').or('admin_archived.eq.false,admin_archived.is.null').or('callbackat.lte.'+now.toISOString()+',and(callbackat.is.null,callbackdate.lte.'+dayInPacific(now)+')'),'id,company,name,callbackat,callbackdate,callback_owner_id,assigned_user_id,outcome',dueCallbackRows)],
 'clients.html':[statusCount('admin_client_records',q=>q.is('deleted_at',null).not('birthday','is',null),'id,company_name,contact_name,email,birthday,birthday_acknowledged_on,deleted_at',birthdayAlerts)],
 'client-websites.html':[statusCount('admin_client_websites',(q,now)=>{const until=dayInPacific(new Date(+now+30*86400000));return q.is('deleted_at',null).or('health_status.in.(down,error,unreachable,degraded),domain_expires_on.lte.'+until+',hosting_renews_on.lte.'+until+',ssl_expires_on.lte.'+until)},'id,client_id,company_name,domain_name,health_status,domain_expires_on,hosting_renews_on,ssl_expires_on,updated_at')],
 'payouts.html':[statusCount('callcenter_commissions',q=>q.eq('status','pending').is('admin_deleted_at',null),'id,client_name,status,created_at,commission_amount_cents,admin_deleted_at'),statusCount('callcenter_referral_bonuses',q=>q.eq('status','pending').is('admin_deleted_at',null).is('callcenter_commissions.admin_deleted_at',null),'id,status,amount_cents,created_at,commission_id,callcenter_commissions!inner(admin_deleted_at,client_name)')],
 'finance-subscriptions.html':[statusCount('square',q=>q.not('subscriptionid','is',null),'id,subscriptionid,status,company,name,customerid,created,updated,chargedthrough',subscriptionIssues)]
};
async function readSourceRows(client,def,now,user){
 const rows=[];for(let offset=0;;){
  const result=await def.filter(client.from(def.table).select(def.fields),now,user).order('id').range(offset,offset+499);
  if(result.error||!Array.isArray(result.data))throw Error(result.error?.message||'Source records unavailable');
  rows.push(...result.data);if(result.data.length<500)break;offset+=result.data.length;
 }
 return def.transform?def.transform(rows,now,user):rows;
}
async function countSource(client,def,now,user){
 if(def.transform)return (await readSourceRows(client,def,now,user)).length;
 const r=await def.filter(client.from(def.table).select(def.fields.includes('!inner(')?def.fields:'id',{count:'exact',head:true}),now,user);
 if(r.error||countValue(r.count)===null)throw Error('Count unavailable');return r.count;
}
const paymentPage='finance-payments.html';
const failedPayment=row=>['FAILED','DECLINED'].includes(String(row?.status||'').toUpperCase());
const reviewedPayment=review=>!!review&&!review.restored_at;
function pendingPaymentReviews(payments,reviews){
 const reviewed=new Set(reviews.filter(reviewedPayment).map(r=>String(r.payment_id)));
 return payments.filter(r=>failedPayment(r)&&!reviewed.has(String(r.id)));
}
async function paymentReviewCount(client){
 const failed=statusCount('payments',q=>q,'id,status',r=>r);
 const reviews=statusCount('admin_action_payment_reviews',q=>q.is('restored_at',null),'payment_id,restored_at',r=>r);
 const [attempts,read]=await Promise.all([readSourceRows(client,failed,new Date()),(async()=>{
  const result=[];for(let offset=0;;offset+=500){
   const r=await reviews.filter(client.from(reviews.table).select(reviews.fields)).order('payment_id').range(offset,offset+499);
   if(r.error||!Array.isArray(r.data))throw Error('Payment reviews unavailable');
   result.push(...r.data);if(r.data.length<500)return result;
  }
 })()]);
 return pendingPaymentReviews(attempts,read).length;
}
const emailPages=['email-center.html','email-automations.html','newsletters.html'];
const labels={'clients.html':'Client birthdays within seven days','finance-payments.html':'Failed payment attempts awaiting review','requests.html':'New client and website requests','developer-requests.html':'New preview requests','support-tickets.html':'Open or high-priority in-progress support tickets','develop.html':'New development requests','tasks.html':'My overdue open tasks','follow-ups.html':'CRM callbacks due','client-websites.html':'Websites with an upcoming renewal or health issue','payouts.html':'Pending commissions and referral bonuses','finance-subscriptions.html':'Subscriptions requiring review','bookings.html':'Submitted bookings','email-center.html':'Messages awaiting review or failed delivery','email-automations.html':'Automated messages awaiting review or failed delivery','newsletters.html':'Newsletter messages awaiting review or failed delivery'};
const known=new Map(),stale=new Set();
function countValue(n){return Number.isSafeInteger(n)&&n>=0?n:null}
function aggregate(paths,counts,errors=new Set()){
 const unique=[...new Set(paths)];
 return {count:unique.reduce((total,p)=>total+(counts.get(p)||0),0),stale:unique.some(p=>errors.has(p))};
}
const display=n=>n>99?'99+':String(n);
const pure={dayInPacific,birthdayOccurrence,birthdayAlerts,aggregate,display,countValue,sources,labels,emailPages,bookingSource,readSourceRows,countSource,dueCallbackRows,subscriptionIssues,paymentPage,failedPayment,reviewedPayment,pendingPaymentReviews,paymentReviewCount};
root.SHAdminAlertsCore=pure;
if(!root.document||root.steadyHandsWorkspaceHost)return;
const doc=root.document;
let active=false,busy=false,rerun=false,timer,actor='';
function render(){
 const user=root.steadyHandsAdminSession?.user?.id;
 if(!user||actor&&actor!==user){known.clear();stale.clear()}
 for(const el of doc.querySelectorAll('[data-alert-page]')){
  const path=el.dataset.alertPage,n=known.get(path)||0;
  const unknown=stale.has(path)&&!known.has(path);el.textContent=unknown?'!':display(n);el.hidden=n===0&&!unknown;el.title=(labels[path]||'Items needing attention')+': '+n+(stale.has(path)?' (last known count)':'');
  el.classList.toggle('is-stale',stale.has(path));
  if(n||unknown)el.setAttribute('aria-label',unknown?'Alert count unavailable':el.title);else el.removeAttribute('aria-label');
 }
 for(const details of doc.querySelectorAll('.admin-nav-group')){
  const paths=[...details.querySelectorAll('[data-alert-page]')].map(el=>el.dataset.alertPage);
  const result=aggregate(paths,known,stale),badges=[details.querySelector('[data-alert-group]')];
  if(details.dataset.railPanel)badges.push(doc.querySelector('[data-rail-alert-group="'+details.dataset.railPanel+'"]'));
  for(const badge of badges){
  if(!badge)continue;
  badge.textContent=result.count?display(result.count):'!';badge.hidden=result.count===0&&!result.stale;
  badge.title=result.count+' items need attention'+(result.stale?' · Some counts could not be refreshed':'');
  badge.classList.toggle('is-stale',result.stale);
  if(result.count||result.stale)badge.setAttribute('aria-label',badge.title);else badge.removeAttribute('aria-label');
  }
 }
}
function set(path,n){const value=countValue(n);if(value===null||!root.steadyHandsAdminSession)return;known.set(path,value);stale.delete(path);render()}
function birthdayToast(count,user,now){
 if(!count)return;
 const key='sh-birthday-notice:'+user,day=dayInPacific(now);
 try{if(root.sessionStorage.getItem(key)===day)return;root.sessionStorage.setItem(key,day)}catch{if(birthdayToast.day===day)return;birthdayToast.day=day}
 const el=doc.createElement('div');el.className='sh-booking-global-toast';el.setAttribute('role','status');
 el.textContent=count===1?'Client birthday reminder':'You have '+count+' client birthday reminders';
 const link=doc.createElement('a');link.href='clients.html?filter=birthdays';link.textContent=' · View';link.style.color='inherit';el.appendChild(link);
 doc.body.appendChild(el);setTimeout(()=>el.remove(),8000);
}
async function refresh(){
 if(busy){rerun=true;return}
 const client=root.steadyHandsCRMClient,user=root.steadyHandsAdminSession?.user?.id;
 if(!client||!user||doc.hidden)return;
 if(actor!==user){known.clear();stale.clear();actor=user}
 const now=new Date();busy=true;
 const count=def=>countSource(client,def,now,user);
 const results=await Promise.allSettled([...Object.entries(sources).map(async([path,defs])=>[path,(await Promise.all(defs.map(count))).reduce((a,b)=>a+b,0)]), (async()=>{
  const {data:session}=await client.auth.getSession();if(session?.session?.user?.id!==user)throw Error('Session changed');
  const r=await client.functions.invoke('sh-email-control',{body:{action:'alert_counts'},headers:{Authorization:'Bearer '+session.session.access_token}});
  if(r.error||!r.data?.counts||emailPages.some(p=>countValue(r.data.counts[p])===null))throw Error('Email counts unavailable');
  return r.data.counts;
 })(),paymentReviewCount(client)]);
 if(root.steadyHandsAdminSession?.user?.id===user){
  const paths=Object.keys(sources);
  for(let i=0;i<paths.length;i++){const r=results[i];if(r.status==='fulfilled'){known.set(paths[i],r.value[1]);stale.delete(paths[i])}else stale.add(paths[i])}
  const mail=results[paths.length];for(const path of emailPages){if(mail.status==='fulfilled'){known.set(path,mail.value[path]);stale.delete(path)}else stale.add(path)}
  const payment=results[paths.length+1];if(payment.status==='fulfilled'){known.set(paymentPage,payment.value);stale.delete(paymentPage)}else stale.add(paymentPage);
  render();
  if(!stale.has('clients.html'))birthdayToast(known.get('clients.html'),user,now);
 }
 busy=false;if(rerun){rerun=false;schedule()}
}
function schedule(){clearTimeout(timer);timer=setTimeout(refresh,800)}
function start(){if(active)return;active=true;refresh();setInterval(refresh,45000);doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)schedule()});root.addEventListener('focus',schedule);root.addEventListener('steadyhands:route-changed',schedule);root.addEventListener('steadyhands:alerts-changed',schedule)}
root.SHAdminAlerts={set,unavailable:path=>{stale.add(path);render()},refresh:schedule,snapshot:()=>Object.fromEntries(known)};
root.addEventListener('steadyhands:admin-ready',start);
if(root.steadyHandsAdminSession)start();
})(typeof window==='undefined'?globalThis:window);
