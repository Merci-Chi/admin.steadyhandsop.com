import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const ctx={Date,URLSearchParams};for(const f of ['ops-period.js','admin-alerts.js','admin-action-center.js'])vm.runInNewContext(read(f),ctx);
const A=ctx.SHAdminAlertsCore,C=ctx.SHActionCenterCore,plain=x=>JSON.parse(JSON.stringify(x));
const now=new Date('2026-12-29T12:00:00Z');
test('Action Center reuses the sidebar query and assigns exact source record links; source counts are not duplicated',()=>{
 const logs=[],q={};for(const k of ['eq','lte','is','in','or','not'])q[k]=(...args)=>{logs.push([k,...args]);return q};
 A.sources['tasks.html'][0].filter(q,now,'owner');
 assert.deepEqual(logs,[['is','deleted_at',null],['eq','assigned_to','owner'],['eq','status','open'],['lte','due_at',now.toISOString()]]);
 assert.equal(A.sources['action-center.html'],undefined);
 const task=C.sourceRecord('tasks.html','outreach_tasks',{id:'task-1',title:'Follow up',assigned_to:'owner',due_at:'2026-12-28',status:'open',priority:'high'},now,A);
 assert.equal(task.route,'tasks.html?task=task-1&user=owner');assert.equal(task.priority,'high');
 const ticket=C.sourceRecord('support-tickets.html','sh_email_support_tickets',{id:'a',support_code:'AABBCCDD',operation:'delivery',app_key:'email',status:'in_progress',priority:'high'},now,A);
 assert.equal(ticket.route,'support-tickets.html?code=AABBCCDD');
 assert.equal(C.sourceRecord('requests.html','portal_service_requests',{id:'p',status:'submitted'},now,A).route,'requests.html?record=portal%3Ap');
});
test('DNC callback variants are removed, and latest subscription state wins per subscription ID',()=>{
 assert.deepEqual(plain(A.dueCallbackRows([{id:1,outcome:'Do not contact'},{id:2,outcome:'DNC'},{id:3,outcome:null}])).map(x=>x.id),[3]);
 assert.deepEqual(plain(A.subscriptionIssues([{subscriptionid:'a',status:'FAILED',updated:'2026-12-01'},{subscriptionid:'a',status:'ACTIVE',updated:'2026-12-02'},{subscriptionid:'b',status:'PAST_DUE',updated:'2026-12-01'},{subscriptionid:'b',status:'FAILED',updated:'2026-12-03'}])).map(x=>x.subscriptionid),['b']);
});
test('Payments remain separate from attention, review can be restored, verified client IDs only, conflicting connections do not guess',()=>{
 const payments=[{id:'1',status:'FAILED',customerid:'c',crmid:'lead',created:'2026-12-28'},{id:'2',status:'COMPLETED'},{id:'3',status:'DECLINED',customerid:'c2'}];
 const links=[{source:'square_customer',external_id:'c',client_id:'a'},{source:'crm',external_id:'lead',client_id:'b'},{source:'square_customer',external_id:'c2',client_id:'a'}];
 const clients=[{id:'a',company_name:'Verified'}];
 const rows=C.paymentRecords(payments,[{payment_id:'1',reviewed_at:'2026-12-29',restored_at:null}],links,clients);
 assert.equal(rows.length,2);assert.equal(rows[0].group,'reviewed');assert.equal(rows[0].clientId,null);assert.match(rows[0].subtitle,/Conflicting/);assert.equal(rows[1].clientId,'a');
 assert.equal(C.paymentRecords(payments,[{payment_id:'1',reviewed_at:'2026-12-29',restored_at:'2026-12-29'}],links,clients)[0].group,'review');
 assert.equal(payments[0].status,'FAILED');
 assert.deepEqual(plain(C.pageCounts(rows)),{attention:0,review:1,waiting:0,reviewed:1});
});
test('Waiting only includes pending unsigned actions; filter, source, status, sort and date use existing period rules',()=>{
 const rows=C.waitingRecords([{code:'a',status:'pending',issued_at:'2026-12-20',email:'a@example.com'},{code:'b',status:'signed',issued_at:'2026-12-22'},{code:'c',status:'pending',signed_at:'2026-12-24'}]);
 assert.equal(rows.length,1);assert.equal(rows[0].group,'waiting');
 const base={tab:'waiting',search:'a@example',source:'all',status:'all',period:'all',sort:'priority',from:'',to:''};
 assert.equal(C.filterRows(rows,base,ctx.SHOpsPeriod,now).length,1);
 assert.equal(C.filterRows(rows,{...base,period:'today'},ctx.SHOpsPeriod,now).length,0);
 assert.equal(C.filterRows(rows,{...base,status:'Signed'},ctx.SHOpsPeriod,now).length,0);
 assert.equal(C.filterRows(rows,{...base,source:'tasks.html'},ctx.SHOpsPeriod,now).length,0);
 assert.equal(C.filterRows(rows,{...base,period:'custom',from:'2026-12-19',to:'2026-12-21'},ctx.SHOpsPeriod,now).length,1);
});
test('Email alert source uses existing authorized state endpoint with owning-page predicates',async()=>{
 const calls=[],client={auth:{getSession:async()=>({data:{session:{user:{id:'admin'},access_token:'token'}}})},functions:{invoke:async(name,args)=>{calls.push([name,args]);return {data:{isAdmin:true,total:2,jobs:[{id:'a',status:'failed',newsletter:false,automation_id:'rule',subject:'Failed'},{id:'b',status:'sent',newsletter:false,automation_id:'rule'}]}}}}};
 const rows=await C.loadEmail(client,'email-automations.html','admin');assert.equal(rows.length,1);assert.equal(rows[0].priority,'high');assert.equal(rows[0].route,'email-automations.html?tab=attention&job=a');
 assert.equal(calls[0][0],'sh-email-control');assert.equal(calls[0][1].body.automated,true);
 await assert.rejects(C.loadEmail(client,'newsletters.html','other'),/session changed/);
});
test('Action Center uses compact shared CSS, source-only navigation, shared selection and 25/50/100 pagination',()=>{
 const html=read('action-center.html'),script=read('admin-action-center.js');
 for(const s of ['task-workspace','admin-action-center.js','bulk-selection.js','admin-alerts.js','<option>25</option>','<option>50</option>','<option>100</option>'])assert.ok(html.includes(s),s);
 assert.doesNotMatch(html,/admin-operations.js/);assert.match(script,/selection.click\(tr.dataset.key,matched\(\).map/);assert.match(script,/rpc\('sh_admin_review_payment_attempts'/);
 assert.doesNotMatch(script,/from\('payments'\)\.update/);
});
test('Payment review migration: admin only, recoverable, atomic, no changes to payment status',async()=>{
 const db=new PGlite();
 const a='11111111-1111-4111-8111-111111111111',u='22222222-2222-4222-8222-222222222222',p='33333333-3333-4333-8333-333333333333',paid='44444444-4444-4444-8444-444444444444';
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;
 create table public.team_permissions(user_id uuid primary key,role text,active boolean);create table public.payments(id uuid primary key,status text);
 grant select on team_permissions,payments to authenticated;insert into team_permissions values ('${a}','ADMIN',true),('${u}','SALES',true);
 insert into payments values ('${p}','FAILED'),('${paid}','COMPLETED');`);
 await db.exec(read('supabase/migrations/20261229133604_admin_action_payment_reviews.sql'));
 await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${a}',false)`);
 await assert.rejects(db.query(`select public.sh_admin_review_payment_attempts(array['${p}'::uuid,'${paid}'::uuid],false)`));
 assert.equal((await db.query('select * from admin_action_payment_reviews')).rows.length,0);
 assert.equal((await db.query(`select public.sh_admin_review_payment_attempts(array['${p}'::uuid],false) as n`)).rows[0].n,1);
 await assert.rejects(db.query(`select public.sh_admin_review_payment_attempts(array['${p}'::uuid],false)`));
 assert.equal((await db.query(`select public.sh_admin_review_payment_attempts(array['${p}'::uuid],true) as n`)).rows[0].n,1);
 assert.ok((await db.query('select restored_at from admin_action_payment_reviews')).rows[0].restored_at);
 assert.equal((await db.query("select status from payments where id='"+p+"'")).rows[0].status,'FAILED');
 await db.exec(`select set_config('request.jwt.claim.sub','${u}',false)`);
 assert.equal((await db.query('select * from admin_action_payment_reviews')).rows.length,0);
 await assert.rejects(db.query(`select public.sh_admin_review_payment_attempts(array['${p}'::uuid],false)`));
 await assert.rejects(db.query(`insert into admin_action_payment_reviews(payment_id) values ('${paid}')`));
 }finally{await db.close()}
});

test('Birthday alerts open the precise client and are not classified high priority',()=>{
 const row=C.sourceRecord('clients.html','admin_client_records',{id:'c',contact_name:'Client',birthday_due_on:'2027-01-02',birthday_days:4},now,A);
 assert.equal(row.route,'clients.html?client=c#overview');assert.equal(row.status,'In 4 days');assert.equal(row.priority,'normal');
 assert.equal(row.date,'2027-01-02');assert.equal(row.title,'Upcoming client birthday');
});
