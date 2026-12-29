/* Actionable counts only; server/RLS remains authoritative. One owning destination per source. */
((root)=>{
'use strict';
const statusCount=(table,filter)=>({table,filter});
function dayInPacific(date=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const get=k=>parts.find(p=>p.type===k).value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
const sources={
 'requests.html':[
  statusCount('website_requests',q=>q.is('deleted_at',null).in('status',['new','submitted'])),
  statusCount('portal_service_requests',q=>q.is('deleted_at',null).in('status',['new','submitted']))
 ],
 'developer-requests.html':[statusCount('preview_developer_requests',q=>q.is('deleted_at',null).eq('status','new'))],
 'support-tickets.html':[statusCount('sh_email_support_tickets',q=>q.is('deleted_at',null).eq('status','open'))],
 'develop.html':[statusCount('development_requests',q=>q.eq('status','new'))],
 'tasks.html':[statusCount('outreach_tasks',(q,now,user)=>q.eq('assigned_to',user).eq('status','open').lte('due_at',now.toISOString()))],
 'follow-ups.html':[statusCount('crm',(q,now)=>q.eq('stage','callback').or('do_not_call.eq.false,do_not_call.is.null').or('admin_archived.eq.false,admin_archived.is.null').or('callbackat.lte.'+now.toISOString()+',and(callbackat.is.null,callbackdate.lte.'+dayInPacific(now)+')'))],
 'client-websites.html':[statusCount('admin_client_websites',(q,now)=>{const until=dayInPacific(new Date(+now+30*86400000));return q.or('health_status.in.(down,error,unreachable,degraded),domain_expires_on.lte.'+until+',hosting_renews_on.lte.'+until+',ssl_expires_on.lte.'+until)})],
 'payouts.html':[statusCount('callcenter_commissions',q=>q.eq('status','pending'))]
};
const emailPages=['email-center.html','email-automations.html','newsletters.html'];
const labels={'requests.html':'New client and website requests','developer-requests.html':'New preview requests','support-tickets.html':'Open support tickets','develop.html':'New development requests','tasks.html':'My overdue open tasks','follow-ups.html':'CRM callbacks due','client-websites.html':'Websites with an upcoming renewal or health issue','payouts.html':'Pending commissions','bookings.html':'Submitted bookings','email-center.html':'Messages awaiting review or failed delivery','email-automations.html':'Automated messages awaiting review or failed delivery','newsletters.html':'Newsletter messages awaiting review or failed delivery'};
const known=new Map(),stale=new Set();
function countValue(n){return Number.isSafeInteger(n)&&n>=0?n:null}
function aggregate(paths,counts,errors=new Set()){
 const unique=[...new Set(paths)];
 return {count:unique.reduce((total,p)=>total+(counts.get(p)||0),0),stale:unique.some(p=>errors.has(p))};
}
const display=n=>n>99?'99+':String(n);
const pure={dayInPacific,aggregate,display,countValue,sources,labels,emailPages};
if(!root.document){root.SHAdminAlertsCore=pure;return}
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
  const result=aggregate(paths,known,stale),badge=details.querySelector('[data-alert-group]');
  if(!badge)continue;
  badge.textContent=result.count?display(result.count):'!';badge.hidden=result.count===0&&!result.stale;
  badge.title=result.count+' items need attention'+(result.stale?' · Some counts could not be refreshed':'');
  badge.classList.toggle('is-stale',result.stale);
  if(result.count||result.stale)badge.setAttribute('aria-label',badge.title);else badge.removeAttribute('aria-label');
 }
}
function set(path,n){const value=countValue(n);if(value===null||!root.steadyHandsAdminSession)return;known.set(path,value);stale.delete(path);render()}
async function refresh(){
 if(busy){rerun=true;return}
 const client=root.steadyHandsCRMClient,user=root.steadyHandsAdminSession?.user?.id;
 if(!client||!user||doc.hidden)return;
 if(actor!==user){known.clear();stale.clear();actor=user}
 const now=new Date();busy=true;
 const count=async ({table,filter})=>{const r=await filter(client.from(table).select('id',{count:'exact',head:true}),now,user);if(r.error||countValue(r.count)===null)throw Error('Count unavailable');return r.count};
 const results=await Promise.allSettled([...Object.entries(sources).map(async([path,defs])=>[path,(await Promise.all(defs.map(count))).reduce((a,b)=>a+b,0)]), (async()=>{
  const {data:session}=await client.auth.getSession();if(session?.session?.user?.id!==user)throw Error('Session changed');
  const r=await client.functions.invoke('sh-email-control',{body:{action:'alert_counts'},headers:{Authorization:'Bearer '+session.session.access_token}});
  if(r.error||!r.data?.counts||emailPages.some(p=>countValue(r.data.counts[p])===null))throw Error('Email counts unavailable');
  return r.data.counts;
 })()]);
 if(root.steadyHandsAdminSession?.user?.id===user){
  const paths=Object.keys(sources);
  for(let i=0;i<paths.length;i++){const r=results[i];if(r.status==='fulfilled'){known.set(paths[i],r.value[1]);stale.delete(paths[i])}else stale.add(paths[i])}
  const mail=results[paths.length];for(const path of emailPages){if(mail.status==='fulfilled'){known.set(path,mail.value[path]);stale.delete(path)}else stale.add(path)}
  render();
 }
 busy=false;if(rerun){rerun=false;schedule()}
}
function schedule(){clearTimeout(timer);timer=setTimeout(refresh,800)}
function start(){if(active)return;active=true;refresh();setInterval(refresh,45000);doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)schedule()});root.addEventListener('focus',schedule);root.addEventListener('steadyhands:route-changed',schedule);root.addEventListener('steadyhands:alerts-changed',schedule)}
root.SHAdminAlerts={set,unavailable:path=>{stale.add(path);render()},refresh:schedule,snapshot:()=>Object.fromEntries(known)};
root.addEventListener('steadyhands:admin-ready',start);
if(root.steadyHandsAdminSession)start();
})(typeof window==='undefined'?globalThis:window);
