/* Read-only category landing pages. Owning modules retain their edit, delete and linking workflows. */
((root)=>{
'use strict';
const LIMIT=5, tz='America/Los_Angeles';
const pretty=v=>v==null||v===''?'—':String(v).replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
const date=v=>!v||!Number.isFinite(Date.parse(v))?'—':(/^\d{4}-\d{2}-\d{2}$/.test(v)?new Date(v+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',dateStyle:'medium'}):new Date(v).toLocaleString('en-US',{timeZone:tz,dateStyle:'medium',timeStyle:'short'}));
const money=(v,c='USD')=>v==null||!c?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:c.toUpperCase()}).format(Number(v)/100);
const path=(page,key,id)=>id==null?page:page+'?'+key+'='+encodeURIComponent(id);
const name=r=>r.contact_name||r.company_name||r.email||'Unnamed record';
const account=r=>r.company_name||r.contact_name||r.email||'Unnamed record';
const distinct=(a,b)=>a&&b&&String(a).trim().toLowerCase()!==String(b).trim().toLowerCase()?b:'';
const identity=r=>{const primary=name(r),secondary=distinct(primary,r.company_name)||distinct(primary,r.email);return {primary,secondary}};
const active=q=>q.is('deleted_at',null), unarchived=q=>q.or('admin_archived.eq.false,admin_archived.is.null');
const row=(cells,href,clientId)=>({cells,href,clientId});
const byDate=(a,b)=>String(b.when||'').localeCompare(String(a.when||''));
const complete=r=>!r.admin_deleted_at&&!r.parent_deleted_at&&!r.context?.trashed;
const panel=(title,icon,href,columns,load)=>({title,icon,href,columns,load});
function validData(res){if(res.error||!Array.isArray(res.data))throw Error('Source unavailable');return res.data}
async function read(c,table,fields,{filter=q=>q,order='id',ascending=false,count=true,limit=LIMIT}={}){
 const res=await filter(c.from(table).select(fields,count?{count:'exact'}:undefined)).order(order,{ascending,nullsFirst:false}).limit(limit);
 return {records:validData(res),count:Number.isSafeInteger(res.count)?res.count:null};
}
async function all(c,table,fields,filter=q=>q,order='id'){
 const rows=[];for(let i=0;;i+=500){let q=filter(c.from(table).select(fields)).order(order);if(table==='admin_client_links')q=q.order('source').order('client_id');const res=await q.range(i,i+499);const records=validData(res);rows.push(...records);if(records.length<500)return rows}
}
async function edge(ctx,service,body){
 const {data:s,error}=await ctx.c.auth.getSession();if(error||s?.session?.user?.id!==ctx.actor||!s.session.access_token)throw Error('Session changed');
 const r=await ctx.c.functions.invoke(service,{body,headers:{Authorization:'Bearer '+s.session.access_token}});if(r.error||!r.data||r.data.error)throw Error('Service unavailable');return r.data;
}
function cache(ctx,key,fn){if(!ctx.cache.has(key))ctx.cache.set(key,Promise.resolve().then(fn));return ctx.cache.get(key)}
function basic(table,fields,opts,mapper){return async ctx=>{const result=await read(ctx.c,table,fields,opts);return {count:result.count,rows:result.records.map(mapper)}}}
function summary(records,mapper){return {count:records.length,rows:records.slice(0,LIMIT).map(mapper)}}
const team=ctx=>cache(ctx,'team',()=>root.TeamLearningData.directory(ctx.c));
const teamMap=async ctx=>new Map((await team(ctx)).map(r=>[r.user_id,root.TeamLearningData.name(r)]));
const clientList=ctx=>cache(ctx,'clients',()=>all(ctx.c,'admin_client_records','id,company_name,contact_name,email,portal_user_id',active));
const clientMap=async ctx=>new Map((await clientList(ctx)).map(r=>[String(r.id),r]));
const clientLabel=(map,id)=>id&&map.has(String(id))?account(map.get(String(id))):'No verified client link';
async function deals(ctx,kind){
 return cache(ctx,kind,async()=>{let records=[],after=null;const seen=new Set();do{const r=await edge(ctx,'admin-deals-payouts',{action:'page',kind,clientId:null,after});if(!Array.isArray(r.items))throw Error('Records unavailable');records.push(...r.items.filter(complete));after=r.next;if(after&&seen.has(after))throw Error('Pagination changed');seen.add(after)}while(after);return records.sort((a,b)=>byDate({when:a.created_at},{when:b.created_at}))});
}
async function dealPanel(ctx,payout=false){
 const [d,refs,people,clients]=await Promise.all([deals(ctx,'deal'),payout?deals(ctx,'referral'):[],teamMap(ctx),clientMap(ctx)]);
 const map=(r,ref)=>{const cid=r.context?.client_ids?.length===1&&clients.has(String(r.context.client_ids[0]))?r.context.client_ids[0]:null;
 return row([r.client_name||clientLabel(clients,cid),people.get(String(ref?r.referrer_user_id:r.user_id))||'—',money(ref?r.amount_cents:payout?r.commission_amount_cents:r.sale_amount_cents),pretty(r.status)],path(payout?'payouts.html':'deals.html',ref?'referral':'record',r.id),cid)};
 const combined=[...d.map(r=>({r,ref:false})),...refs.map(r=>({r,ref:true}))].sort((a,b)=>byDate({when:a.r.created_at},{when:b.r.created_at}));
 return summary(combined,({r,ref})=>map(r,ref));
}
async function directory(ctx,source){
 const d=await edge(ctx,'admin-client-directory',{action:'list',source,query:'',offset:0,staff:'customers',filter:'all',sort:'name'});if(!Array.isArray(d.items)||d.warnings?.length)throw Error('Directory unavailable');
 return {count:Number.isSafeInteger(d.total)?d.total:null,rows:d.items.slice(0,LIMIT).map(r=>row([r.name||r.company||r.email,distinct(r.name||r.company||r.email,r.email),pretty(r.source)],r.client_id?path('clients.html','client',r.client_id):source==='users'?'users.html':'client-directory.html',r.client_id))};
}
async function mail(ctx,newsletter=false,automated=false){return cache(ctx,'mail:'+newsletter+':'+automated,async()=>{
 const d=await edge(ctx,'sh-email-control',{action:'state',status:'all',offset:0,limit:100,newsletter,automated});if(!d.isAdmin||!Array.isArray(d.jobs))throw Error('Email unavailable');return d
})}
async function attention(ctx,pages=null){
 const A=root.SHAdminAlertsCore,AC=root.SHActionCenterCore,now=ctx.now;
 const jobs=[];for(const [page,defs] of Object.entries({...A.sources,'bookings.html':[A.bookingSource]}))if(!pages||pages.includes(page))for(const def of defs)jobs.push(A.readSourceRows(ctx.c,def,now,ctx.actor).then(rs=>rs.map(r=>AC.sourceRecord(page,def.table,r,now,A))));
 for(const page of A.emailPages)if(!pages||pages.includes(page))jobs.push(AC.loadEmail(ctx.c,page,ctx.actor));
 if(!pages||pages.includes('finance-payments.html'))jobs.push((async()=>{
  const [p,reviews]=await Promise.all([all(ctx.c,'payments','id,status,customerid,crmid,squareid,amount,currency,created',q=>q.in('status',['FAILED','DECLINED'])),all(ctx.c,'admin_action_payment_reviews','payment_id,restored_at',q=>q.is('restored_at',null),'payment_id')]);
  const pending=AC.paymentRecords(p,reviews,[],[],[],false).filter(r=>r.group==='review');
  if(!pending.length)return pending;
  try {
   const [clients,links,explicit,squares]=await Promise.all([clientList(ctx),all(ctx.c,'admin_client_links','client_id,source,external_id',q=>q,'external_id'),all(ctx.c,'admin_client_record_links','client_id,record_type,record_id',q=>q.eq('record_type','payments'),'record_id'),all(ctx.c,'square','id,userid,customerid,crmid,name,company,email')]);
   const index=root.SHFinancePaymentsCore.relationshipIndex([...links,...explicit.map(r=>({client_id:r.client_id,source:'record:payments',external_id:r.record_id}))],clients);
   const byId=new Map(squares.map(r=>[String(r.id),r])),source=new Map(p.map(r=>[String(r.id),r]));
   return pending.map(r=>{const x=source.get(r.id),sq=byId.get(String(x.squareid));const rel=index.resolve([['record:payments',x.id],['square_customer',x.customerid],['crm',x.crmid],['square_record',x.squareid],['square_customer',sq?.customerid],['crm',sq?.crmid],['auth_user',sq?.userid]]);const conflict=rel.link==='conflict'||(x.customerid&&sq?.customerid&&x.customerid!==sq.customerid);const client=conflict?null:rel.client;return {...r,clientId:client?.id,subtitle:client?name(client):conflict?'Conflicting client links':sq?.name||sq?.company||sq?.email||'Unlinked payment'}})
  }catch{return pending}
 })());
 const results=await Promise.allSettled(jobs),records=[...new Map(results.flatMap(x=>x.status==='fulfilled'?x.value:[]).filter(Boolean).map(r=>[r.key,r])).values()].sort((a,b)=>(a.priority==='high'?0:1)-(b.priority==='high'?0:1)||byDate({when:a.date},{when:b.date}));
 const partial=results.some(r=>r.status==='rejected');
 return {rows:records.map(r=>({...row([r.title,r.sourceLabel,r.status],r.route,r.clientId),key:r.key,source:r.source,reference:r.reference,subtitle:distinct(r.title,r.subtitle),priority:r.priority,when:r.date,amount:r.amount,currency:r.currency})),count:partial?null:records.length,partial};
}
async function calendar(ctx,days=7){
 const now=ctx.now,day=root.SHAdminAlertsCore.dayInPacific(now),until=root.SHOperationsCore.shift(day,days-1),end=midnight(root.SHOperationsCore.shift(until,1)).toISOString();
 const tasks=all(ctx.c,'outreach_tasks','id,title,due_at,status,priority,assigned_to',q=>active(q).gte('due_at',now.toISOString()).lte('due_at',end));
 const bookings=all(ctx.c,'sh_consultation_bookings','id,start_at,end_at,business_name,customer_name,status',q=>q.gte('start_at',now.toISOString()).lte('start_at',end));
 const websites=all(ctx.c,'admin_client_websites','id,company_name,domain_name,domain_expires_on,hosting_renews_on,ssl_expires_on',q=>active(q).or('domain_expires_on.gte.'+day+',hosting_renews_on.gte.'+day+',ssl_expires_on.gte.'+day));
 const callbacks=all(ctx.c,'crm','id,company,name,callbackat,callbackdate,stage,outcome,do_not_call,admin_archived',q=>unarchived(q).eq('stage','callback').or('callbackat.gte.'+now.toISOString()+',callbackdate.gte.'+day));
 const scheduled=all(ctx.c,'callcenter_scheduled_calls','id,user_id,crm_id,company,contact,starts_at,active',q=>q.eq('active',true).gte('starts_at',now.toISOString()).lte('starts_at',end));
 const birthdays=all(ctx.c,'admin_client_records','id,contact_name,company_name,birthday',q=>active(q).not('birthday','is',null));
 const pipeline=all(ctx.c,'sh_pipeline_records','id,crm_id,salesperson_user_id,company_name,contact_name,follow_up_at,follow_up_category,stage',q=>q.eq('stage','follow_up').gte('follow_up_at',now.toISOString()).lte('follow_up_at',end));
 const pipelineTrash=all(ctx.c,'admin_pipeline_trash','pipeline_id,restored_at',q=>q.is('restored_at',null),'pipeline_id');
 const square=all(ctx.c,'square','id,subscriptionid,name,company,plan,status,chargedthrough,created,updated',q=>q.not('subscriptionid','is',null));
 const keys=['tasks','bookings','websites','callbacks','scheduled','birthdays','pipeline','pipelineTrash','square'],results=await Promise.allSettled([tasks,bookings,websites,callbacks,scheduled,birthdays,pipeline,pipelineTrash,square]),raw={};
 results.forEach((r,i)=>{raw[keys[i]]=r.status==='fulfilled'?r.value:[]});
 if(results[7].status==='rejected')raw.pipeline=[];
 const events=root.SHOperationsCore.build('company-calendar',raw,now.toISOString()).filter(r=>{const d=root.SHOperationsCore.keyDate(r.when);return d>=day&&d<=until});
 for(const c of raw.birthdays){const b=root.SHAdminAlertsCore.birthdayOccurrence(c.birthday,now);if(b&&b.days<days)events.push({title:name(c),source:'Birthday',when:b.date,path:path('clients.html','client',c.id)})}
 events.sort((a,b)=>String(a.when).localeCompare(String(b.when)));
 return {count:results.some(r=>r.status==='rejected')?null:events.length,partial:results.some(r=>r.status==='rejected'),rows:events.map(r=>({...row([r.title,r.source,date(r.when)],r.path),when:r.when}))};
}
async function payments(ctx){
 const res=await read(ctx.c,'payments','id,customerid,crmid,squareid,status,amount,currency,created,paid',{order:'created'});
 const ids=res.records.map(r=>r.squareid).filter(Boolean),[clients,links,explicit,squares]=await Promise.all([
  clientList(ctx),all(ctx.c,'admin_client_links','client_id,source,external_id',q=>q,'external_id'),
  all(ctx.c,'admin_client_record_links','client_id,record_type,record_id',q=>q.eq('record_type','payments'),'record_id'),
  ids.length?read(ctx.c,'square','id,userid,customerid,crmid,name,company,email',{filter:q=>q.in('id',ids),limit:ids.length,count:false}).then(r=>r.records):[]
 ]);
 const index=root.SHFinancePaymentsCore.relationshipIndex([...links,...explicit.map(r=>({client_id:r.client_id,source:'record:payments',external_id:r.record_id}))],clients);
 const byId=new Map(squares.map(r=>[String(r.id),r]));
 return {count:res.count,rows:res.records.map(p=>{const s=byId.get(String(p.squareid)),rel=index.resolve([['record:payments',p.id],['square_customer',p.customerid],['crm',p.crmid],['square_record',p.squareid],['square_customer',s?.customerid],['crm',s?.crmid],['auth_user',s?.userid]]);const conflict=rel.link==='conflict'||(p.customerid&&s?.customerid&&p.customerid!==s.customerid);const client=conflict?null:rel.client;return row([client?account(client):conflict?'Conflicting links':(s?.name||s?.company||s?.email||'Customer not identified'),pretty(p.status),money(p.amount,p.currency),date(p.paid||p.created)],path('finance-payments.html','record',p.id),client?.id)})};
}
function midnight(day){
 const target=Date.parse(day+'T00:00:00Z');let t=target;
 for(let i=0;i<3;i++){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t));const get=k=>Number(parts.find(p=>p.type===k).value);const local=Date.UTC(get('year'),get('month')-1,get('day'),get('hour'),get('minute'),get('second'));t+=target-local;}return new Date(t);
}
function trendBins(start,end){
 if(!start||!end)return [];
 const span=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;if(!Number.isFinite(span)||span<2||span>366)return [];
 const step=Math.ceil(span/7),bins=[];
 for(let i=0;i<span;i+=step)bins.push({start:root.SHOperationsCore.shift(start,i),end:root.SHOperationsCore.shift(start,Math.min(span-1,i+step-1))});
 return bins;
}
async function analytics(ctx){
 const days=root.SHOperationsCore.period(ctx.period,root.SHAdminAlertsCore.dayInPacific(ctx.now),ctx.from,ctx.to);if(!days)throw Error('Select a valid date range');
 const range={start:days[0]?midnight(days[0]):null,end:days[1]?midnight(root.SHOperationsCore.shift(days[1],1)):null};
 const filter=(q,key)=>{if(range.start)q=q.gte(key,range.start.toISOString());if(range.end)q=q.lt(key,range.end.toISOString());return q};
 const jobs=[
  ['New leads',()=>read(ctx.c,'crm','id',{filter:q=>filter(unarchived(q),'created'),count:true,limit:1})],
  ['Recorded calls',()=>read(ctx.c,'callcenter_call_activity','id',{filter:q=>filter(q,'created_at'),count:true,limit:1})],
  ['Completed Square payments',()=>read(ctx.c,'payments','id',{filter:q=>filter(q.eq('status','COMPLETED'),'paid'),count:true,limit:1})],
  ['New clients',()=>read(ctx.c,'admin_client_records','id',{filter:q=>filter(active(q),'created_at'),count:true,limit:1})]
 ];
 const bins=trendBins(days[0],days[1]);
 const [results,trend]=await Promise.all([Promise.allSettled(jobs.map(([,fn])=>fn())),Promise.allSettled(bins.map(async b=>({...b,count:(await read(ctx.c,'callcenter_call_activity','id',{filter:q=>q.gte('created_at',midnight(b.start).toISOString()).lt('created_at',midnight(root.SHOperationsCore.shift(b.end,1)).toISOString()),count:true,limit:1})).count})))]);
 const counts=results.map(r=>r.status==='fulfilled'?r.value.count:null);
 const trendOK=trend.length>0&&trend.every(r=>r.status==='fulfilled'&&r.value.count!=null);
 return {rows:jobs.map(([label],i)=>row([label,counts[i]],'company-analytics.html')),partial:counts.some(n=>n==null),trend:trendOK?trend.map(r=>r.value):[],trendUnavailable:bins.length>0&&!trendOK};
}
const panels={
 action:panel('Action Center','list-todo','action-center.html',['Issue','Source','Status'],ctx=>attention(ctx)),
 calendar:panel('Company Calendar','calendar-days','company-calendar.html',['Event','Type','Date · PT'],calendar),
 analytics:panel('Analytics','chart-no-axes-combined','company-analytics.html',['Metric','Recorded'],analytics),
 clients:panel('All Clients','briefcase-business','clients.html',['Name / business','Email','Status'],basic('admin_client_records','id,company_name,contact_name,email,site_status,updated_at',{filter:active,order:'updated_at'},r=>({...row([identity(r).primary,distinct(identity(r).primary,r.email),pretty(r.site_status)],path('clients.html','client',r.id)),subtitle:distinct(identity(r).primary,r.company_name)}))),
 requests:panel('Client & Website Requests','inbox','requests.html',['Request','Status','Date · PT'],async ctx=>{const [a,b]=await Promise.all([read(ctx.c,'website_requests','id,company_name,status,created_at',{filter:active,order:'created_at'}),read(ctx.c,'portal_service_requests','id,company_name,title,status,created_at',{filter:active,order:'created_at'})]);return {count:a.count!=null&&b.count!=null?a.count+b.count:null,rows:[...a.records.map(r=>({...r,type:'website'})),...b.records.map(r=>({...r,type:'portal'}))].sort((a,b)=>byDate({when:a.created_at},{when:b.created_at})).slice(0,LIMIT).map(r=>row([r.company_name||r.title||'Website request',pretty(r.status),date(r.created_at)],path('requests.html','record',r.type+':'+r.id)))}}),
 developer:panel('Developer Requests','message-square','developer-requests.html',['Business / site','Status','Date · PT'],basic('preview_developer_requests','id,business_name,site_slug,status,created_at',{filter:active,order:'created_at'},r=>row([r.business_name||r.site_slug,pretty(r.status),date(r.created_at)],path('developer-requests.html','record',r.id)))),
 support:panel('Support Tickets','life-buoy','support-tickets.html',['Ticket','Website','Priority','Status'],basic('sh_email_support_tickets','id,support_code,app_key,operation,priority,status,created_at',{filter:active,order:'created_at'},r=>row([r.support_code,pretty(r.app_key),pretty(r.priority),pretty(r.status)],path('support-tickets.html','code',r.support_code)))),
 associates:panel('Sales Associates','users','admin.html',['Associate','Access'],async ctx=>summary(await team(ctx),r=>row([root.TeamLearningData.name(r),root.TeamLearningData.inactive(r)?'Inactive':'Active'],'admin.html'))),
 status:panel('Team Status','activity','status.html',['Associate','Status item','Completion'],async ctx=>{const people=await teamMap(ctx),rs=await root.TeamLearningData.forMembers(ctx.c,'associate_status_items','id,user_id,title,completed,created_at','user_id',[...people.keys()],q=>q,'id');return summary(rs.sort((a,b)=>byDate({when:a.created_at},{when:b.created_at})),r=>row([people.get(String(r.user_id)),r.title,r.completed?'Completed':'Open'],'status.html'))}),
 performance:panel('Performance','chart-no-axes-combined','activity.html',[],null),
 hours:panel('Work Hours','clock-3','work-hours.html',['Associate','Recent call','Recorded duration'],async ctx=>{const people=await teamMap(ctx);if(!people.size)return {count:0,rows:[]};const r=await read(ctx.c,'callcenter_call_activity','id,user_id,duration_seconds,created_at',{filter:q=>q.in('user_id',[...people.keys()]),order:'created_at',count:false});return {rows:r.records.map(x=>row([people.get(String(x.user_id)),date(x.created_at),x.duration_seconds==null?'—':Math.floor(x.duration_seconds/60)+'m '+x.duration_seconds%60+'s'],'work-hours.html'))}}),
 tasks:panel('Tasks & Assignments','list-todo','tasks.html',['Task','Status','Due · PT'],basic('outreach_tasks','id,title,status,due_at,assigned_to,created_at',{filter:active,order:'created_at'},r=>row([r.title,pretty(r.status),date(r.due_at)],path('tasks.html','task',r.id)+'&user='+encodeURIComponent(r.assigned_to||'')))),
 onboarding:panel('Onboarding & Training','clipboard-check','onboarding.html',['Associate','Onboarding','Agreement'],async ctx=>{const people=await teamMap(ctx);const rs=await root.TeamLearningData.forMembers(ctx.c,'sh_employee_onboarding','user_id,status,agreement_status,updated_at','user_id',[...people.keys()]);return summary(rs.sort((a,b)=>byDate({when:a.updated_at},{when:b.updated_at})),r=>row([people.get(String(r.user_id)),pretty(r.status),pretty(r.agreement_status)],'onboarding.html'))}),
 agreements:panel('Agreement Actions','file-signature','agreement-actions.html',['Agreement','Recipient','Status'],async ctx=>{const r=await ctx.c.rpc('sh_admin_agreement_actions');if(r.error||!Array.isArray(r.data?.actions))throw Error('Agreements unavailable');const rs=root.SHActionCenterCore.waitingRecords(r.data.actions);return summary(rs,r=>row([r.title,r.subtitle,r.status],r.route))}),
 leads:panel('All Leads','contact-round','leads.html',['Lead / business','Stage','Created · PT'],basic('crm','id,company,name,stage,created',{filter:unarchived,order:'created',count:false},r=>row([r.company||r.name,pretty(r.stage),date(r.created)],path('leads.html','record',r.id)))),
 pipeline:panel('Sales Pipeline','workflow','pipeline.html',['Business','Stage','Updated · PT'],async ctx=>{const d=await edge(ctx,'admin-sales-pipeline',{action:'page',clientId:null,after:null});if(!Array.isArray(d.items))throw Error('Pipeline unavailable');return {rows:d.items.filter(complete).slice(0,LIMIT).map(r=>row([r.company_name||r.contact_name,pretty(r.stage),date(r.updated_at)],path('pipeline.html','record',r.id))),count:d.next?null:d.items.filter(complete).length}}),
 deals:panel('Deals','handshake','deals.html',['Client / business','Associate','Sale','Status'],ctx=>dealPanel(ctx)),
 follow:panel('Follow-ups','calendar-clock','follow-ups.html',['Issue','Source','Status'],ctx=>attention(ctx,['follow-ups.html'])),
 dnc:panel('Do Not Call','phone-off','dnc.html',['Registry','Count'],async ctx=>{const r=(await edge(ctx,'admin-dnc-registry',{action:'stats'})).result;if(!r)throw Error('Registry unavailable');return {rows:[['All unique numbers',r.total],['Internal DNC',r.dnc],['Not registered',r.unregistered],['Needs review',r.review]].map(x=>row(x,'dnc.html'))}}),
 quality:panel('Data Management','database','data-management.html',['Check','Count'],async ctx=>{const r=(await edge(ctx,'admin-dnc-registry',{action:'quality'})).result;if(!r)throw Error('Data unavailable');return {rows:[['CRM records',r.crm_records],['Duplicate phone numbers',r.duplicate_numbers],['Unassigned',r.unassigned]].map(x=>row(x,'data-management.html'))}}),
 calls:panel('Call Management','phone-call','call-management.html',['Associate','Outcome','Date · PT'],async ctx=>{const people=await teamMap(ctx);return basic('callcenter_call_activity','id,user_id,outcome,created_at',{order:'created_at',count:false},r=>row([people.get(String(r.user_id))||'—',pretty(r.outcome),date(r.created_at)],path('call.html','id',r.id)))(ctx)}),
 phones:panel('Phone Numbers','phone-forwarded','phones.html',['Number','Label','Status'],basic('callcenter_phone_numbers','id,phone_number,label,active,twilio_status,created_at',{order:'created_at'},r=>row([root.SHPhone.format(r.phone_number),r.label,r.active?'Active':'Inactive'],'phones.html'))),
 users:panel('Users & Access','user-round-cog','users.html',['Account','Email','Source'],ctx=>directory(ctx,'users')),
 unlinked:panel('Unlinked Customers','link-2','client-directory.html',['Account','Email','Source'],ctx=>directory(ctx,'unlinked')),
 websites:panel('Websites & Domains','globe','client-websites.html',['Domain','Linked client','Health','Renewal'],async ctx=>{const [map,r]=await Promise.all([clientMap(ctx),read(ctx.c,'admin_client_websites','id,client_id,domain_name,company_name,health_status,domain_expires_on,updated_at',{filter:active,order:'updated_at'})]);return {count:r.count,rows:r.records.map(x=>row([x.domain_name||x.company_name,clientLabel(map,x.client_id),pretty(x.health_status),date(x.domain_expires_on)],path('client-websites.html','record',x.id),map.has(String(x.client_id))?x.client_id:null))}}),
 integrations:panel('Client Integrations','plug','client-integrations.html',['Provider','Linked client','Kind'],async ctx=>{const [map,r]=await Promise.all([clientMap(ctx),read(ctx.c,'admin_provider_links','client_id,provider,kind,linked_at',{order:'linked_at'})]);return {count:r.count,rows:r.records.map(x=>row([pretty(x.provider),clientLabel(map,x.client_id),pretty(x.kind)],'client-integrations.html',map.has(String(x.client_id))?x.client_id:null))}}),
 bookings:panel('Bookings','calendar-days','bookings.html',['Business / customer','Appointment · PT','Status'],basic('sh_consultation_bookings','id,business_name,customer_name,start_at,status,created_at',{order:'created_at'},r=>row([r.business_name||r.customer_name,date(r.start_at),pretty(r.status)],path('bookings.html','record',r.id)))),
 documents:panel('Client Documents','folder-open','client-documents.html',['Agreement','Source','Signed · PT'],async ctx=>{const [a,b,c,t]=await Promise.all([all(ctx.c,'agreements','id,company,name,signed,created'),all(ctx.c,'portal_agreement_signatures','id,agreement_title,signed_at'),all(ctx.c,'portal_project_agreements','id,agreement_title,signed_at'),all(ctx.c,'admin_agreement_trash','record_type,record_id,restored_at',q=>q.is('restored_at',null),'record_id')]);const deleted=new Set(t.map(x=>x.record_type+':'+x.record_id));const rs=[...a.map(r=>({...r,title:r.company||r.name,when:r.signed,source:'CRM agreement',type:'agreements'})),...b.map(r=>({...r,title:r.agreement_title,when:r.signed_at,source:'Portal signature',type:'portal_agreement_signatures'})),...c.map(r=>({...r,title:r.agreement_title,when:r.signed_at,source:'Project signature',type:'portal_project_agreements'}))].filter(r=>!deleted.has(r.type+':'+r.id)).sort(byDate);return summary(rs,r=>row([r.title,r.source,date(r.when)],path('client-documents.html','record',r.id))) }),
 email:panel('Email Center','mail','email-center.html',['Subject','Status','Created · PT'],async ctx=>{const d=await mail(ctx);return {count:Number.isSafeInteger(d.total)?d.total:null,rows:d.jobs.slice(0,LIMIT).map(r=>row([r.subject,pretty(r.status),date(r.created_at)],path('email-center.html','job',r.id)))}}),
 automations:panel('Automations','zap','email-automations.html',['Rule','Status'],async ctx=>{const d=await mail(ctx,false,true);if(!Array.isArray(d.rules))throw Error('Rules unavailable');return summary(d.rules,r=>row([r.name,r.enabled?'Enabled':'Disabled'],'email-automations.html'))}),
 newsletters:panel('Newsletters','newspaper','newsletters.html',['Subject','Status','Date · PT'],async ctx=>{const d=await mail(ctx,true,false);return {count:Number.isSafeInteger(d.total)?d.total:null,rows:d.jobs.slice(0,LIMIT).map(r=>row([r.subject,pretty(r.status),date(r.created_at)],path('newsletters.html','job',r.id)))}}),
 welcome:panel('Welcome Letters','mail-open','welcome-letters.html',['Template','Language'],async ctx=>{const d=await mail(ctx);if(!Array.isArray(d.templates))throw Error('Templates unavailable');const rs=[...new Map([...root.SHCommunicationsPresets.templates,...d.templates].map(t=>[t.preset_key?t.preset_key+':'+(t.language||'en'):t.id,t])).values()].filter(t=>t.category==='Welcome letters'&&(t.language||'en')==='en');return summary(rs,r=>row([r.subject,pretty(r.language)],'welcome-letters.html'))}),
 policies:panel('Terms & Policies','shield-check','terms-policies.html',['Document','Publication','Updated · PT'],async ctx=>{const [r,p]=await Promise.all([read(ctx.c,'sh_policy_documents','id,title,updated_at',{filter:q=>q.eq('archived',false),order:'updated_at'}),all(ctx.c,'sh_policy_current','document_id,version_id',q=>q,'document_id')]);const published=new Set(p.map(x=>x.document_id));return {count:r.count,rows:r.records.map(x=>row([x.title,published.has(x.id)?'Published':'Draft',date(x.updated_at)],'terms-policies.html'))}}),
 mailboxes:panel('Mailboxes & Settings','mail-cog','email-settings.html',['Mailbox','Provider','Status'],async ctx=>{const d=await mail(ctx);if(!Array.isArray(d.mailboxes))throw Error('Mailboxes unavailable');return summary(d.mailboxes,r=>row([r.email,pretty(r.provider),r.active?'Active':'Inactive'],'email-settings.html'))}),
 finance:panel('Financial Overview','chart-pie','finance-overview.html',['Recorded source','Amount'],async ctx=>{const [p,m,e]=await Promise.all([all(ctx.c,'payments','id,amount,currency',q=>q.eq('status','COMPLETED')),all(ctx.c,'portal_manual_payments','id,amount,currency'),all(ctx.c,'admin_expenses','id,amount_cents,currency',active)]);const rows=[];for(const [label,rs,key] of [['Completed Square payments',p,'amount'],['Manual payments',m,'amount'],['Recorded expenses',e,'amount_cents']]){const totals=new Map();for(const r of rs){if(!r.currency||r[key]==null||!Number.isSafeInteger(Number(r[key])))throw Error('Financial amounts incomplete');totals.set(r.currency,(totals.get(r.currency)||0)+Number(r[key]))}if(!rs.length)rows.push(row([label,'No records'],'finance-overview.html'));else if(!totals.size)rows.push(row([label,'Amount unavailable'],'finance-overview.html'));else for(const [c,v] of totals)rows.push(row([label,money(v,c)],'finance-overview.html'))}return {rows}}),
 payments:panel('Square payments','receipt','finance-payments.html',['Customer / client','Status','Amount','Date · PT'],payments),
 subscriptions:panel('Subscriptions','repeat','finance-subscriptions.html',['Customer','Plan','Status','Paid through'],async ctx=>{const rs=await all(ctx.c,'square','id,subscriptionid,name,company,plan,status,chargedthrough,updated,created',q=>q.not('subscriptionid','is',null));const latest=new Map();for(const r of rs.sort((a,b)=>byDate({when:a.updated||a.created},{when:b.updated||b.created})))if(!latest.has(r.subscriptionid))latest.set(r.subscriptionid,r);return summary([...latest.values()],r=>row([r.company||r.name,r.plan,pretty(r.status),date(r.chargedthrough)],path('finance-subscriptions.html','record',r.subscriptionid)))}),
 expenses:panel('Expenses','wallet','finance-expenses.html',['Merchant','Category','Amount','Date'],basic('admin_expenses','id,merchant,category,amount_cents,currency,expense_date',{filter:active,order:'expense_date'},r=>row([r.merchant,r.category,money(r.amount_cents,r.currency),date(r.expense_date)],'finance-expenses.html'))),
 payouts:panel('Payouts','circle-dollar-sign','payouts.html',['Client / business','Associate','Amount','Status'],ctx=>dealPanel(ctx,true)),
 merchants:panel('Merchant Integrations','credit-card','merchant-integrations.html',['Merchant','Environment','Recorded connection'],async ctx=>{const d=await edge(ctx,'admin-square-merchants',{action:'list',offset:0});if(!Array.isArray(d.rows))throw Error('Connections unavailable');return {count:d.more?null:d.rows.length,rows:d.rows.slice(0,LIMIT).map(r=>row([r.profile_name||r.merchant_id,pretty(r.environment),date(r.connected_at)],'merchant-integrations.html'))}}),
 develop:panel('Development Workspace','code-2','develop.html',['Company','Status','Received · PT'],basic('development_requests','id,company_name,status,created_at',{order:'created_at'},r=>row([r.company_name,pretty(r.status),date(r.created_at)],path('develop.html','record',r.id)))),
 preview:panel('Preview Access','link-2','preview-access.html',['Site','Recipient','Expiry · PT'],basic('portal_preview_invites','id,site_title,recipient_email,expires_at,revoked_at,created_at',{filter:q=>q.is('revoked_at',null),order:'created_at'},r=>row([r.site_title,r.recipient_email,date(r.expires_at)],'preview-access.html'))),
 systemIntegrations:panel('Integrations','link','integrations.html',['Integration','Recorded records'],async ctx=>{const [p,m]=await Promise.all([read(ctx.c,'admin_provider_links','provider',{order:'linked_at',limit:1}),edge(ctx,'admin-square-merchants',{action:'list',offset:0})]);return {rows:[row(['Client provider links',p.count],'integrations.html'),row(['Square merchant connections',Array.isArray(m.rows)?m.more?'More available':m.rows.length:'Unavailable'],'merchant-integrations.html')]}}),
 emailIntegrations:panel('Email Integrations','mail','merchant-integrations.html#email-integrations',['Mailbox','Provider','Recorded status'],async ctx=>{const d=await mail(ctx);if(!Array.isArray(d.mailboxes))throw Error('Mailboxes unavailable');return summary(d.mailboxes,r=>row([r.email,pretty(r.provider),pretty(r.connection_status)],'merchant-integrations.html#email-integrations'))}),
 login:panel('Login Activity','log-in','login-activity.html',['Account','Provider','Signed in · PT'],basic('callcenter_login_activity','id,email,provider,signed_in_at',{order:'signed_in_at'},r=>row([r.email,pretty(r.provider),date(r.signed_in_at)],'login-activity.html'))),
 audit:panel('Audit Log','scroll-text','audit.html',['Admin','Action','Source','Date · PT'],basic('callcenter_admin_audit_log','id,actor_email,action,table_name,created_at',{order:'created_at'},r=>row([r.actor_email,pretty(r.action),r.table_name,date(r.created_at)],'audit.html'))),
 system:panel('System','activity','system.html',['Check','Result'],async ctx=>{const r=await read(ctx.c,'team_permissions','user_id,active,role',{filter:q=>q.eq('user_id',ctx.actor),count:false,limit:1,order:'user_id'});if(!r.records.length)throw Error('Permission unavailable');return {rows:[row(['Database query','Responded'],'system.html'),row(['Admin permission',r.records[0].active&&r.records[0].role==='ADMIN'?'Active':'Not active'],'system.html')]}}),
 secrets:panel('Secrets','lock-keyhole','secrets.html',[],null)
};
const groups={
 dashboard:{label:'Dashboard',layout:[['analytics'],['action','calendar'],['finance']]},
 requests:{label:'Requests & Support',layout:[['support'],['requests','developer']]},
 team:{label:'Team',layout:[['tasks'],['associates','status'],['onboarding','agreements'],['hours']],shortcuts:['performance']},
 sales:{label:'Sales & CRM',layout:[['leads','pipeline'],['follow'],['deals'],['dnc','quality'],['calls','phones']]},
 clients:{label:'Clients',layout:[['clients'],['websites'],['users','unlinked'],['bookings','documents'],['integrations']]},
 communications:{label:'Communications',layout:[['email'],['automations','newsletters'],['welcome','policies'],['mailboxes']]},
 finance:{label:'Finance',layout:[['finance'],['payments'],['subscriptions'],['expenses','payouts'],['merchants']]},
 development:{label:'Development',layout:[['develop','preview']]},
 settings:{label:'System & Settings',layout:[['system','systemIntegrations'],['emailIntegrations'],['login'],['audit']],shortcuts:['secrets']}
};
for(const g of Object.values(groups))g.keys=[...g.layout.flat(),...(g.shortcuts||[])];
const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>'<i data-lucide="'+n+'" aria-hidden="true"></i>';
const statusTone=v=>{
 const s=String(v??'').toLowerCase().replace(/[_-]/g,' ').trim();
 if(['completed','resolved','signed','published','active','enabled','connected','paid','live','up','up · recorded','confirmed','approved','won','sold','responded','sent'].includes(s))return 'good';
 if(['failed','error','high','critical','overdue','expired','down','rejected','conflicting links'].includes(s))return 'danger';
 if(['pending','due','new','open','draft','needs review','awaiting payment','awaiting connection','upcoming','scheduled','in progress','follow up','needs scheduling'].includes(s))return 'warn';
 return 'neutral';
};
const statusCell=(v)=>v==null||v===''||v==='—'?'—':'<span class="sh-hub-badge tone-'+statusTone(v)+'">'+esc(v)+'</span>';
const isStatus=c=>/^(status|priority|stage|health|access|completion|onboarding|agreement|publication|recorded status|outcome)$/i.test(c);
const listKeys=new Set(['action','follow','calendar']);
const statKeys=new Set(['finance','dnc','quality','systemIntegrations','system']);
const subhead={finance:'All time',calendar:'Next 30 days'};
const metricIcons=['contact-round','phone-call','receipt','briefcase-business'];
const statIcons={finance:['credit-card','wallet','banknote'],dnc:['phone','phone-off','circle-minus','circle-alert'],quality:['database','copy','user-round'],systemIntegrations:['plug','credit-card'],system:['database','shield-check']};
const shortDate=k=>new Date(k+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
const dateKey=v=>root.SHOperationsCore.keyDate(v);
function recordLink(x,p,content){return x.href&&x.href!==p.href?'<a class="sh-hub-record" href="'+esc(x.href)+'">'+content+'</a>':content}
function clientLink(x){const href=x.clientId?path('clients.html','client',x.clientId):null;return href&&href!==x.href?'<a class="sh-hub-client" title="Open linked client" aria-label="Open linked client" href="'+esc(href)+'">'+icon('user-round')+'</a>':''}
function tableMarkup(p,rows){
 const hasClients=rows.some(x=>clientLink(x));
 return '<div class="sh-hub-scroll"><table><thead><tr>'+p.columns.map(c=>'<th scope="col">'+esc(c)+'</th>').join('')+(hasClients?'<th scope="col"><span class="sr-only">Client</span></th>':'')+'</tr></thead><tbody>'+rows.map(x=>'<tr>'+x.cells.map((c,i)=>{
 const col=p.columns[i],value=c==null?'—':c;
 const markup=i===0?recordLink(x,p,esc(value||'—'))+(x.subtitle?'<small>'+esc(x.subtitle)+'</small>':''):isStatus(col)?statusCell(value):esc(value);
 return '<td'+(/^(amount|sale|count)$/i.test(col)?' class="sh-hub-number"':'')+'>'+markup+'</td>';
 }).join('')+(hasClients?'<td class="sh-hub-client-cell">'+clientLink(x)+'</td>':'')+'</tr>').join('')+'</tbody></table></div>';
}
function listMarkup(key,p,rows){return '<ul class="sh-hub-list">'+rows.map(x=>{
 const day=key==='calendar'&&dateKey(x.when),details=key==='calendar'?x.cells[1]+(String(x.when).includes('T')?' · '+new Date(x.when).toLocaleTimeString('en-US',{timeZone:tz,hour:'numeric',minute:'2-digit'})+' PT':''):([x.subtitle,key==='action'?x.cells[1]:''].filter(Boolean).join(' · '));
 const marker=day?'<span class="sh-hub-day"><strong>'+esc(Number(day.slice(8)))+'</strong><span>'+esc(shortDate(day).split(' ')[0])+'</span></span>':'<span class="sh-hub-list-icon '+(x.priority==='high'?'urgent':'')+'">'+icon(key==='calendar'?'calendar-days':x.priority==='high'?'circle-alert':'list-todo')+'</span>';
 return '<li>'+marker+'<div class="sh-hub-list-text">'+recordLink(x,p,esc(x.cells[0]||'—'))+(details?'<small>'+esc(details)+'</small>':'')+'</div>'+(key==='calendar'?'':statusCell(x.cells[2]))+clientLink(x)+'</li>';
 }).join('')+'</ul>'}
function statMarkup(key,p,rows){return '<div class="sh-hub-stats">'+rows.map((x,i)=>{
 const glyph=key==='finance'?({'Completed Square payments':'credit-card','Manual payments':'wallet','Recorded expenses':'banknote'}[x.cells[0]]||p.icon):(statIcons[key]?.[i]||p.icon);
 const value=typeof x.cells[1]==='number'?x.cells[1].toLocaleString():x.cells[1]??'Unavailable';
 return '<div class="sh-hub-stat"><span class="sh-hub-stat-icon">'+icon(glyph)+'</span><div><span>'+recordLink(x,p,esc(x.cells[0]))+'</span><strong>'+esc(value)+'</strong></div></div>';
 }).join('')+'</div>'}
const emptyText={action:'No items require attention',follow:'No follow-ups require attention',calendar:'No upcoming events'};
function notice(key,r){
 if(!r)return '<p class="sh-hub-message" role="status">Loading…</p>';
 if(r.error||r.partial||r.trendUnavailable)return '<div class="sh-hub-message sh-hub-warning" role="status">'+(r.error?'Unavailable':r.partial?'Some data unavailable':'Call trend unavailable')+' <button class="ops-btn" type="button" data-retry="'+key+'">Retry</button></div>';
 return '';
}
function panelMarkup(key,r){
 const p=panels[key],count=!r?.partial&&Number.isSafeInteger(r?.count)?'<span class="sh-hub-count" title="Total records">'+r.count.toLocaleString()+'</span>':'';
 const link='<a class="sh-hub-link" href="'+esc(p.href)+'" aria-label="Open '+esc(p.title)+'">View all '+icon('arrow-up-right')+'</a>';
 const head='<header class="sh-hub-panel-head"><h2>'+icon(p.icon)+esc(p.title)+count+'</h2><div class="sh-hub-panel-actions">'+(subhead[key]?'<span class="sh-hub-context">'+subhead[key]+'</span>':'')+link+'</div></header>';
 const rows=r?.rows||[];
 const content=notice(key,r)+(!r||r.error?'':rows.length?(listKeys.has(key)?listMarkup(key,p,rows):statKeys.has(key)?statMarkup(key,p,rows):tableMarkup(p,rows)):'<p class="sh-hub-empty">'+icon(key==='action'||key==='follow'?'check-circle-2':'inbox')+esc(r.partial?'No available records':emptyText[key]||'No records')+'</p>');
 return '<section class="sh-hub-panel sh-hub-panel-'+key+'">'+head+content+'</section>';
}
function analyticsMarkup(r){
 if(!r||r.error)return notice('analytics',r);
 const tiles='<div class="sh-hub-analytics-tiles">'+(r.rows||[]).map((x,i)=>'<div class="sh-hub-stat"><span class="sh-hub-stat-icon">'+icon(metricIcons[i]||'chart-column')+'</span><div><span>'+esc(x.cells[0])+'</span><strong>'+esc(x.cells[1]==null?'Unavailable':Number(x.cells[1]).toLocaleString())+'</strong></div></div>').join('')+'</div>';
 const trend=r.trend||[],max=Math.max(1,...trend.map(x=>x.count));
 const chart=trend.length?'<div class="sh-hub-chart"><h3>Call activity</h3><div class="sh-hub-bars" role="list" aria-label="Recorded calls by date">'+trend.map(b=>{
  const label=shortDate(b.start)+(b.end===b.start?'':' – '+shortDate(b.end));
  return '<div role="listitem" class="sh-hub-bar-item" aria-label="'+esc(label+': '+b.count+' calls')+'"><span class="sh-hub-bar-number">'+b.count.toLocaleString()+'</span><div class="sh-hub-bar-track"><span style="height:'+Math.max(0,Math.min(100,b.count/max*100))+'%"></span></div><span class="sh-hub-bar-label">'+esc(label)+'</span></div>';
 }).join('')+'</div></div>':'';
 return notice('analytics',r)+tiles+chart;
}

const metric=(label,icon,href,load)=>({label,icon,href,load});
async function count(ctx,table,filter=q=>q,field='id'){
 const r=await filter(ctx.c.from(table).select(field,{count:'exact',head:true}));if(r.error||!Number.isSafeInteger(r.count))throw Error('Count unavailable');return r.count
}
function dateFilter(ctx,key){const days=root.SHOperationsCore.period(ctx.period,root.SHAdminAlertsCore.dayInPacific(ctx.now),ctx.from,ctx.to);if(!days)throw Error('Invalid date range');return q=>{if(days[0])q=q.gte(key,midnight(days[0]).toISOString());if(days[1])q=q.lt(key,midnight(root.SHOperationsCore.shift(days[1],1)).toISOString());return q}}
function amountTotal(rows,key){const amounts=new Map();for(const r of rows){if(!/^[A-Z]{3}$/i.test(r.currency||'')||r[key]==null||!Number.isSafeInteger(Number(r[key])))throw Error('Invalid amount');const c=r.currency.toUpperCase(),v=(amounts.get(c)||0)+Number(r[key]);if(!Number.isSafeInteger(v))throw Error('Amount exceeds safe range');amounts.set(c,v)}return amounts.size?[...amounts].sort().map(([c,v])=>money(v,c)).join(' · '):'No records'}
const squareReceipts=ctx=>all(ctx.c,'payments','id,amount,currency',q=>dateFilter(ctx,'paid')(q.eq('status','COMPLETED'))).then(r=>amountTotal(r,'amount'));
const overviewMetrics={
 dashboard:[
  metric('Completed Square receipts','receipt','finance-payments.html',squareReceipts),
  metric('New clients','user-round-plus','clients.html',ctx=>count(ctx,'admin_client_records',q=>dateFilter(ctx,'created_at')(active(q)))),
  metric('Recorded deals','handshake','deals.html',async ctx=>{const range=root.SHOperationsCore.period(ctx.period,root.SHAdminAlertsCore.dayInPacific(ctx.now),ctx.from,ctx.to);if(!range)throw Error('Invalid date range');return (await deals(ctx,'deal')).filter(r=>{const day=root.SHOperationsCore.keyDate(r.created_at);return (!range[0]||day>=range[0])&&(!range[1]||day<=range[1])}).length}),
  metric('Tracked websites · current','globe','client-websites.html',ctx=>count(ctx,'admin_client_websites',active))
 ],
 requests:[
  metric('Client & website requests','inbox','requests.html',async ctx=>(await Promise.all(['website_requests','portal_service_requests'].map(t=>count(ctx,t,active)))).reduce((a,b)=>a+b,0)),
  metric('Developer requests','code','developer-requests.html',ctx=>count(ctx,'preview_developer_requests',active)),
  metric('Support tickets','life-buoy','support-tickets.html',ctx=>count(ctx,'sh_email_support_tickets',active))
 ],
 team:[
  metric('Active sales associates','users','admin.html',async ctx=>(await team(ctx)).filter(r=>!root.TeamLearningData.inactive(r)).length),
  metric('Inactive sales associates','user-round-x','admin.html',async ctx=>(await team(ctx)).filter(root.TeamLearningData.inactive).length),
  metric('Awaiting signatures','file-signature','agreement-actions.html',async ctx=>{const r=await ctx.c.rpc('sh_admin_agreement_actions');if(r.error||!Array.isArray(r.data?.actions))throw Error('Agreements unavailable');return root.SHActionCenterCore.waitingRecords(r.data.actions).length})
 ],
 sales:[
  metric('CRM leads','contact-round','leads.html',ctx=>count(ctx,'crm',unarchived)),
  metric('Recorded deals','handshake','deals.html',async ctx=>(await deals(ctx,'deal')).length),
  metric('Active phone numbers','phone','phones.html',ctx=>count(ctx,'callcenter_phone_numbers',q=>q.eq('active',true)))
 ],
 clients:[
  metric('Client profiles','briefcase-business','clients.html',ctx=>count(ctx,'admin_client_records',active)),
  metric('Tracked websites','globe','client-websites.html',ctx=>count(ctx,'admin_client_websites',active)),
  metric('Unlinked customers','link-2-off','client-directory.html',async ctx=>(await directory(ctx,'unlinked')).count)
 ],
 communications:[
  metric('Enabled automations','zap','email-automations.html',async ctx=>{const d=await mail(ctx,false,true);if(!Array.isArray(d.rules))throw Error('Rules unavailable');return d.rules.filter(r=>r.enabled===true).length}),
  metric('Newsletter jobs','newspaper','newsletters.html',async ctx=>{const d=await mail(ctx,true,false);return Number.isSafeInteger(d.total)?d.total:null}),
  metric('Policy documents','shield-check','terms-policies.html',ctx=>count(ctx,'sh_policy_documents',q=>q.eq('archived',false)))
 ],
 finance:[
  metric('Completed Square receipts','receipt','finance-payments.html',squareReceipts),
  metric('Manual payments','wallet','finance-overview.html',ctx=>all(ctx.c,'portal_manual_payments','id,amount,currency').then(r=>amountTotal(r,'amount'))),
  metric('Recorded expenses','banknote','finance-expenses.html',ctx=>all(ctx.c,'admin_expenses','id,amount_cents,currency',active).then(r=>amountTotal(r,'amount_cents')))
 ],
 development:[
  metric('Development requests','code-2','develop.html',ctx=>count(ctx,'development_requests')),
  metric('Unexpired preview invites','link-2','preview-access.html',ctx=>count(ctx,'portal_preview_invites',q=>q.is('revoked_at',null).gt('expires_at',ctx.now.toISOString())))
 ],
 settings:[
  metric('Database access','database','system.html',async ctx=>(await panels.system.load(ctx)).rows[0].cells[1]),
  metric('Provider links','plug','integrations.html',ctx=>count(ctx,'admin_provider_links',q=>q,'provider')),
  metric('Recorded mailboxes','mail','merchant-integrations.html#email-integrations',async ctx=>{const d=await mail(ctx);if(!Array.isArray(d.mailboxes))throw Error('Mailboxes unavailable');return d.mailboxes.length})
 ]
};
async function systemActivity(ctx){
 const start=midnight(root.SHOperationsCore.shift(root.SHAdminAlertsCore.dayInPacific(ctx.now),-6)).toISOString();
 const defs=[['callcenter_login_activity','id,email,provider,signed_in_at','signed_in_at','login-activity.html','Login activity',r=>['Sign-in',r.email,pretty(r.provider)]],['callcenter_admin_audit_log','id,actor_email,action,table_name,created_at','created_at','audit.html','Audit log',r=>[pretty(r.action),r.actor_email,pretty(r.table_name)]]];
 const results=await Promise.allSettled(defs.map(async ([table,fields,key,href,label,map])=>(await all(ctx.c,table,fields,q=>q.gte(key,start))).map(r=>{const [title,subtitle,status]=map(r);return {...row([title,label,status],href),key:table+':'+r.id,source:href,reference:r.id,subtitle,when:r[key]}})));
 const rows=results.flatMap(r=>r.status==='fulfilled'?r.value:[]).sort(byDate),partial=results.some(r=>r.status==='rejected');return {rows,count:partial?null:rows.length,partial}
}
async function metrics(ctx,id){const definitions=overviewMetrics[id]||[];return Promise.all(definitions.map(async m=>{try{return {...m,value:await m.load(ctx)}}catch{return {...m,value:null}}}))}
function filteredQueue(rows,f,now){const query=f.search.trim().toLowerCase(),ranks={high:0,normal:1,low:2};const days=root.SHOperationsCore.period(f.period||'all',root.SHAdminAlertsCore.dayInPacific(now),f.from,f.to);if(!days)return [];return rows.filter(r=>{const d=root.SHOperationsCore.keyDate(r.when);return (f.source==='all'||r.source===f.source)&&(f.status==='all'||r.cells[2]===f.status)&&(!days[0]||d>=days[0])&&(!days[1]||d<=days[1])&&(!query||[...r.cells,r.subtitle,r.reference].some(v=>String(v||'').toLowerCase().includes(query)))}).sort((a,b)=>f.sort==='oldest'?String(a.when||'').localeCompare(String(b.when||'')):f.sort==='name'?String(a.cells[0]).localeCompare(String(b.cells[0])):f.sort==='newest'?byDate(a,b):(ranks[a.priority]??1)-(ranks[b.priority]??1)||byDate(a,b))}
root.SHCategoryHubsCore={read,all,groups,panels,complete,attention,calendar,analytics,midnight,trendBins,identity,statusTone,tableMarkup,panelMarkup,analyticsMarkup,metrics,overviewMetrics,amountTotal,filteredQueue,systemActivity};
if(!root.document||!root.document.getElementById('shHub'))return;
const doc=root.document,$=id=>doc.getElementById(id);
const id=doc.documentElement.dataset.adminPage==='index'?'dashboard':new URLSearchParams(location.search).get('group');
const group=groups[id];if(!group){$('shHub').textContent='Category unavailable.';return}
$('shHubTitle').textContent=group.label;document.title=group.label+' • Steady Hands Admin';
let actor='',timer,lastRefresh=0,version=0,metricVersion=0,queue=null,selection=null,page=0,now=new Date();
const f={search:'',source:'all',status:'all',sort:'priority',size:25,period:'all',from:'',to:''};
const activeSession=()=>root.steadyHandsAdminSession?.permission?.active===true&&String(root.steadyHandsAdminSession.permission.role).toUpperCase()==='ADMIN'&&root.steadyHandsAdminSession.user.id===actor;
const refreshIcons=()=>root.lucide?.createIcons();
const ctx=()=>({actor,c:root.steadyHandsCRMClient,now,cache:new Map(),period:id==='dashboard'?$('shHubPeriod').value:'all',from:$('shHubFrom').value,to:$('shHubTo').value});
const link=(label,href,ic='arrow-up-right')=>'<a class="sh-hub-link" href="'+esc(href)+'">'+esc(label)+icon(ic)+'</a>';
const retry=()=>'<button class="ops-btn" type="button" data-refresh>Retry</button>';
function noticeLine(t,warn=false){return '<p class="sh-hub-message'+(warn?' sh-hub-warning':'')+'">'+icon(warn?'alert-circle':'check-circle-2')+esc(t)+(warn?retry():'')+'</p>'}
async function drawMetrics(c){
 const token=++metricVersion;const d=overviewMetrics[id];
 $('shHubSummary').innerHTML=d.map(m=>'<div class="sh-work-metric">'+icon(m.icon)+'<div><span>'+esc(m.label)+'</span><strong>…</strong></div></div>').join('');
 const rs=await metrics(c,id);if(!activeSession()||token!==metricVersion)return;
 $('shHubSummary').innerHTML=rs.map(m=>'<a class="sh-work-metric" href="'+esc(m.href)+'">'+icon(m.icon)+'<div><span>'+esc(m.label)+'</span><strong'+(m.value==null?' class="sh-work-unavailable"':'')+'>'+esc(m.value==null?'Unavailable':typeof m.value==='number'?m.value.toLocaleString():m.value)+'</strong></div>'+icon('chevron-right')+'</a>').join('');
 refreshIcons()
}
function renderQueue(){
 const body=$('shHubQueueBody'),tools=$('shHubQueueTools');if(!queue){tools.hidden=true;body.innerHTML='<p class="sh-hub-message" role="status">Loading records…</p>';return}
 const rows=queue.rows||[];
 $('shHubQueueCount').textContent=queue.partial?'':String(queue.count??'');
 $('shHubQueueCount').hidden=queue.partial||queue.count==null;
 if(!rows.length){tools.hidden=true;body.innerHTML=queue.partial?noticeLine('Records could not be fully loaded.',true):noticeLine(id==='settings'?'No system activity in the last 7 days':'No items require attention');refreshIcons();return}
 tools.hidden=false;
 const shown=filteredQueue(rows,f,now),pages=Math.max(1,Math.ceil(shown.length/f.size));page=Math.min(page,pages-1);
 const view=shown.slice(page*f.size,(page+1)*f.size),selected=shown.find(r=>r.key===selection);
 if(!selected)selection=null;
 const tbl=view.length?'<div class="sh-hub-scroll"><table class="sh-work-queue"><thead><tr><th scope="col">Issue / record</th><th scope="col">Source</th><th scope="col">Status</th><th scope="col">Date · PT</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead><tbody>'+view.map(r=>'<tr'+(selection===r.key?' class="sh-work-selected"':'')+'><td><button class="sh-work-record" type="button" data-select="'+esc(r.key)+'" aria-expanded="'+String(selection===r.key)+'">'+(r.priority==='high'?'<span class="sh-work-urgent" title="High priority">'+icon('alert-circle')+'</span>':'')+'<span>'+esc(r.cells[0])+(r.subtitle?'<small>'+esc(r.subtitle)+'</small>':'')+'</span></button></td><td>'+esc(r.cells[1])+'</td><td>'+statusCell(r.cells[2])+'</td><td>'+esc(date(r.when))+'</td><td>'+link('Open',r.href)+'</td></tr>').join('')+'</tbody></table></div>':noticeLine('No matching records');
 const detail=selected?'<div class="sh-work-detail"><div><strong>'+esc(selected.cells[0])+'</strong>'+(selected.subtitle?'<small>'+esc(selected.subtitle)+'</small>':'')+'<small>'+esc(selected.reference?'Reference: '+selected.reference:'')+'</small></div><div class="sh-work-detail-actions">'+(selected.amount!=null&&selected.currency?'<strong>'+esc(root.SHFinancePaymentsCore.money(selected.amount,selected.currency))+'</strong>':'')+(selected.reference?'<button class="ops-btn" type="button" data-copy>'+icon('copy')+' Copy ID</button>':'')+(selected.clientId?link('Client profile',path('clients.html','client',selected.clientId),'user-round'):'')+link('Open record',selected.href)+'<button class="ops-btn" type="button" data-close aria-label="Close details">'+icon('x')+'</button></div></div>':'';
 body.innerHTML=(queue.partial?noticeLine('Some sources are unavailable. Showing verified records only.',true):'')+tbl+detail+'<div class="sh-work-pagination"><span>'+esc(shown.length?(page*f.size+1)+'–'+Math.min((page+1)*f.size,shown.length)+' of '+shown.length:'0 records')+'</span><div><label>Rows <select id="shHubRows" aria-label="Rows per page">'+[25,50,100].map(n=>'<option'+(n===f.size?' selected':'')+'>'+n+'</option>').join('')+'</select></label><button class="ops-btn" data-prev'+(page===0?' disabled':'')+'>Previous</button><button class="ops-btn" data-next'+(page+1>=pages?' disabled':'')+'>Next</button></div></div>';
 $('shHubRows').onchange=e=>{f.size=Number(e.target.value);page=0;renderQueue()};refreshIcons()
}
function applyQueue(result){queue=result;const rows=result.rows||[];const fill=(el,values,label)=>{const previous=el.value;el.innerHTML='<option value="all">'+label+'</option>'+values.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('');el.value=values.some(([v])=>v===previous)?previous:'all';return el.value};f.source=fill($('shHubSource'),[...new Map(rows.map(r=>[r.source,r.cells[1]]))].sort((a,b)=>String(a[1]).localeCompare(String(b[1]))),'All sources');f.status=fill($('shHubStatus'),[...new Set(rows.map(r=>r.cells[2]))].sort().map(v=>[v,v]),'All statuses');renderQueue()}
function renderAgenda(r){
 const el=$('shHubAgendaBody');if(!r){el.innerHTML='<p class="sh-hub-message">Loading calendar…</p>';return}
 const rows=r.rows||[],visible=rows.slice(0,5);$('shHubAgendaCount').textContent=r.partial?'':String(r.count??'');$('shHubAgendaCount').hidden=r.partial||r.count==null;
 el.innerHTML=(r.partial?noticeLine('Some calendar sources are unavailable.',true):'')+(visible.length?'<ul class="sh-hub-list sh-work-agenda">'+visible.map(r=>{const k=dateKey(r.when);return '<li><div class="sh-hub-day"><strong>'+esc(k?.slice(-2)||'—')+'</strong><span>'+esc(k?shortDate(k).split(' ')[0]:'')+'</span></div><div class="sh-hub-list-text">'+link(r.cells[0],r.href)+'<small>'+esc(r.cells[1])+'</small></div><span class="sh-work-agenda-date">'+esc(r.cells[2])+'</span></li>'}).join('')+'</ul>':r.partial?'':noticeLine('No upcoming events'));refreshIcons()
}
function refresh(){
 if(!activeSession())return;const gen=++version;lastRefresh=Date.now();now=new Date();const c=ctx();drawMetrics(c);queue=null;selection=null;renderQueue();
 {const routes=id==='dashboard'?null:group.keys.map(k=>panels[k].href);(id==='settings'?systemActivity(c):attention(c,routes)).then(r=>{if(activeSession()&&gen===version)applyQueue(r)}).catch(()=>{if(activeSession()&&gen===version)applyQueue({rows:[],partial:true})})}
 if(id==='dashboard'){renderAgenda();calendar(c).then(r=>{if(activeSession()&&gen===version)renderAgenda(r)}).catch(()=>{if(activeSession()&&gen===version)renderAgenda({rows:[],partial:true})})}
}
function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;if(!actor||!activeSession())return;
 $('shHubTools').hidden=false;$('shHubDateTools').hidden=id!=='dashboard';$('shHubPeriod').innerHTML=root.SHOpsPeriod.options('month');$('shHubQueuePeriod').innerHTML=root.SHOpsPeriod.options('all');
 $('shHubQueue').hidden=false;if(id==='settings'){$('shHubQueueLabel').textContent='System activity · last 7 days';$('shHubQueuePeriod').hidden=true;}$('shHubAgenda').hidden=id!=='dashboard';$('shHubActionCenter').hidden=id!=='dashboard';$('shHubAnalyticsLink').hidden=id!=='dashboard';
 // Standalone fallback: workspace normally provides the same owning-page tabs.
 if(!root.steadyHandsWorkspaceHost){const allowed=group.keys.filter(k=>k!=='secrets'||root.steadyHandsAdminSession.user.email?.toLowerCase()==='kiara@steadyhandsop.com');$('shHubLocalTabs').hidden=false;$('shHubLocalTabs').innerHTML=allowed.map(k=>link(panels[k].title,panels[k].href,panels[k].icon)).join('')}
 refresh()}
$('shHubRefresh').onclick=refresh;
$('shHubPeriod').onchange=()=>{$('shHubCustom').hidden=$('shHubPeriod').value!=='custom';if($('shHubPeriod').value!=='custom'&&activeSession())drawMetrics(ctx())};
$('shHubApply').onclick=()=>{if($('shHubFrom').value&&$('shHubFrom').value<=$('shHubTo').value&&activeSession())drawMetrics(ctx());else $('shHubTo').reportValidity?.()};
for(const [element,key] of [['shHubSearch','search'],['shHubSource','source'],['shHubStatus','status'],['shHubSort','sort']])$(element).addEventListener(key==='search'?'input':'change',e=>{f[key]=e.target.value;page=0;selection=null;renderQueue()});
$('shHubQueuePeriod').onchange=e=>{$('shHubQueueCustom').hidden=e.target.value!=='custom';if(e.target.value!=='custom'){f.period=e.target.value;page=0;renderQueue()}};
$('shHubQueueApply').onclick=()=>{const from=$('shHubQueueFrom').value,to=$('shHubQueueTo').value;if(from&&to&&from<=to){Object.assign(f,{period:'custom',from,to});page=0;renderQueue()}};
$('shHub').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-refresh'))refresh();else if(b.hasAttribute('data-select')){selection=selection===b.dataset.select?null:b.dataset.select;renderQueue()}else if(b.hasAttribute('data-close')){selection=null;renderQueue()}else if(b.hasAttribute('data-next')){page++;selection=null;renderQueue()}else if(b.hasAttribute('data-prev')){page=Math.max(0,page-1);selection=null;renderQueue()}else if(b.hasAttribute('data-copy')){const r=queue?.rows.find(r=>r.key===selection);if(r?.reference)try{await navigator.clipboard.writeText(r.reference);b.textContent='Copied'}catch{b.textContent='Copy failed'}}
});
root.addEventListener('steadyhands:admin-ready',start,{once:true});if(root.steadyHandsAdminSession)start();
root.addEventListener('focus',()=>{clearTimeout(timer);if(Date.now()-lastRefresh>30000)timer=setTimeout(()=>refresh(),250)});
})(typeof window==='undefined'?globalThis:window);
