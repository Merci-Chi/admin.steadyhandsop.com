(() => {
'use strict';
const URL='https://glonbvrcudwuzjundrii.supabase.co',KEY='sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr';
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const weekStart=()=>{const now=new Date(),d=new Date(now.getFullYear(),now.getMonth(),now.getDate());d.setDate(d.getDate()-(d.getDay()+6)%7);return d};
const sameWeek=d=>d&&new Date(d)>=weekStart()&&new Date(d)<=new Date();
const distinct=(rows,key)=>new Set(rows.map(key).filter(Boolean)).size;
let mrr=0,costs=0,loading=false,teamData=null;
function set(id,value){if($(id))$(id).textContent=value}
async function allRows(c,table,fields){
 const result=[];let from=0;
 while(true){
  const {data,error}=await c.from(table).select(fields).order(table==='callcenter_profiles'?'user_id':'id').range(from,from+499);
  if(error)throw new Error(table+': '+error.message);
  result.push(...(data||[]));
  if(!data?.length)break;
  from+=data.length;
  if(from>=250000)throw new Error('Reporting row limit exceeded for '+table);
 }
 return result;
}
const paid=c=>['pending','complete'].includes(String(c.status||'').toLowerCase());
const saleKey=c=>c.crm_id||c.source_payment_id||c.id;
function renderBenchmarks(){
 const benchmarks=[[.1,'Very low'],[.3,'Low'],[.5,'Moderate'],[1,'Strong'],[1.5,'Very strong'],[2,'Excellent'],[3,'Exceptional']];
 $('aBenchmarks').innerHTML=benchmarks.map(([rate,label])=>'<tr><td class="analytics-benchmark">'+rate+'%</td><td>'+label+'</td><td>'+Number((300*rate/100).toFixed(1))+'</td></tr>').join('');
}
async function load(){
 if(loading)return;
 loading=true;
 $('analyticsState').textContent='Loading live company totals…';$('analyticsData').hidden=true;
 try{
  if(!window.supabase)throw Error('Supabase client unavailable');
  const c=window.steadyHandsCRMClient||window.supabase.createClient(URL,KEY);
  const {data:{session},error:authError}=await c.auth.getSession();
  if(authError||!session)throw Error('Please sign in first.');
  const {data:permission,error:pErr}=await c.from('team_permissions').select('role,active').eq('user_id',session.user.id).maybeSingle();
  if(pErr||permission?.active!==true||permission?.role!=='ADMIN')throw Error('Active ADMIN access is required.');
  const [calls,commissions,subs,profiles]=await Promise.all([
   allRows(c,'callcenter_call_activity','id,user_id,crm_id,created_at'),
   allRows(c,'callcenter_commissions','id,user_id,crm_id,source_payment_id,status,created_at,pending_at,completed_at'),
   allRows(c,'square','id,crmid,userid,subscriptionid,customerid,name,company,email,status,cadence,amount,plan,startdate,canceled,updated,created'),
   allRows(c,'callcenter_profiles','user_id,display_name,email')
  ]);
  // Resolve each subscription's latest synced state before filtering. Otherwise
  // an older ACTIVE row can be counted after a newer cancellation was recorded.
  const latest=new Map();
  for(const row of subs){
    if(!row.subscriptionid)continue;
    const old=latest.get(row.subscriptionid);
    const stamp=r=>Date.parse(r.updated||r.created||'')||0;
    if(!old||stamp(row)>stamp(old)||(stamp(row)===stamp(old)&&Boolean(row.canceled)&&!old.canceled))latest.set(row.subscriptionid,row);
  }
  const subscriptions=[...latest.values()].filter(s=>String(s.status).toUpperCase()==='ACTIVE'&&String(s.cadence).toUpperCase()==='MONTHLY'&&!s.canceled);
  const scheduled=[...latest.values()].filter(s=>String(s.cadence).toUpperCase()==='MONTHLY'&&Boolean(s.canceled));
  set('aScheduledCancellations',scheduled.length.toLocaleString());
  mrr=subscriptions.reduce((n,s)=>n+(Number(s.amount)||0),0);
  const hosting=subscriptions.filter(s=>/web|host|backend|standard/i.test(s.plan||'')).reduce((n,s)=>n+(Number(s.amount)||0),0);
  const paidCommissions=commissions.filter(paid);
  const uniquePaid=new Map(paidCommissions.map(s=>[saleKey(s),s]));
  const customerKey=s=>String(s.crmid||s.userid||s.name?.trim().toLowerCase()||s.email?.trim().toLowerCase()||s.customerid||s.subscriptionid);
  const uniqueActiveClients=distinct(subscriptions,customerKey);
  const customerFirst=new Map();
  for(const s of subscriptions){const key=customerKey(s),date=new Date(s.startdate||'1970-01-01');if(!customerFirst.has(key)||date<customerFirst.get(key))customerFirst.set(key,date)}
  const weekSubs=subscriptions.filter(s=>sameWeek(s.startdate));
  const paidThisWeek=[...uniquePaid.values()].filter(s=>sameWeek(s.pending_at||s.completed_at||s.created_at));
  const weeklyKeys=new Set([...customerFirst].filter(([key,date])=>sameWeek(date)).map(([key])=>key));
  paidThisWeek.forEach(s=>weeklyKeys.add(s.crm_id||s.source_payment_id||s.id));
  set('aCalls',calls.length.toLocaleString());
  const conversion=calls.length?uniquePaid.size/calls.length*100:0;
  set('aRate',calls.length?conversion.toFixed(2)+'%':'—');
  set('aRateLabel',calls.length?uniquePaid.size+' verified paid customers / '+calls.length+' recorded calls':'No recorded calls yet');
  set('aWeek',weeklyKeys.size.toLocaleString());
  set('aSubscribers',subscriptions.length.toLocaleString());
  set('aCustomers',uniqueActiveClients.toLocaleString());
  const clientLines=subscriptions.slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''))).map(s=>'<tr><td>'+esc(s.name||'Customer not recorded')+'<div class="analytics-muted">'+esc(s.company||s.email||'')+'</div></td><td>'+esc(s.plan||'Unspecified plan')+'</td><td>'+esc(s.status)+'</td><td>'+money(Number(s.amount)||0)+'</td></tr>');
  $('aSubscriptionRows').innerHTML=clientLines.join('')+'<tr><th colspan="3">Total monthly subscriptions ('+subscriptions.length+')</th><th>'+money(mrr)+'</th></tr>';
  set('aHosting',money(hosting));set('aMrr',money(mrr));
  set('aSales',uniquePaid.size.toLocaleString());
  costs=Number(localStorage.getItem('cc_analytics_costs')||0);
  $('aCosts').value=(costs/100).toFixed(2);
  updateProfit();
  teamData={profiles,calls,paidCommissions};renderTeam();
  renderBenchmarks();$('analyticsState').textContent='Updated '+new Date().toLocaleString();$('analyticsData').hidden=false;
 }catch(e){$('analyticsState').innerHTML='<span class="analytics-error">'+esc(e.message)+'</span><p>Reporting needs administrator SELECT access to the source tables; no figures are estimated when access fails.</p>';console.error(e)}finally{loading=false;}
}
function renderTeam(){
 if(!teamData)return;
 const {profiles,calls,paidCommissions}=teamData,period=$('analyticsPeriod').value;
 const now=new Date(),from=period==='week'?weekStart():period==='month'?new Date(now.getFullYear(),now.getMonth(),1):null;
 const within=d=>!from||d&&new Date(d)>=from&&new Date(d)<=now;
 const names=new Map(profiles.map(p=>[p.user_id,p.display_name||p.email||'Unnamed caller']));
 const ids=new Set([...calls.map(x=>x.user_id),...paidCommissions.map(x=>x.user_id)].filter(Boolean));
 const rows=[...ids].map(id=>{
  const n=calls.filter(x=>x.user_id===id&&within(x.created_at)).length;
  const sales=distinct(paidCommissions.filter(x=>x.user_id===id&&within(x.pending_at||x.completed_at||x.created_at)),saleKey);
  return {name:names.get(id)||'Salesperson',calls:n,sales,rate:n?100*sales/n:0};
 }).sort((a,b)=>b.sales-a.sales||b.calls-a.calls);
 $('aTeam').innerHTML=rows.length?rows.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+r.calls+'</td><td>'+r.sales+'</td><td>'+(r.calls?r.rate.toFixed(2)+'%':'—')+'</td></tr>').join(''):'<tr><td colspan="4">No calls or paid sales recorded yet.</td></tr>';
}
$('analyticsPeriod').addEventListener('change',renderTeam);
function updateProfit(){set('aProfit',money(mrr-costs))}
$('aSaveCosts').addEventListener('click',()=>{costs=Math.max(0,Math.round((Number($('aCosts').value)||0)*100));localStorage.setItem('cc_analytics_costs',String(costs));updateProfit()});
$('analyticsRefresh').addEventListener('click',load);
window.addEventListener('focus',()=>{if(!document.hidden)void load();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
setInterval(()=>{if(!document.hidden)void load();},60000);
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',load,{once:true});
})();