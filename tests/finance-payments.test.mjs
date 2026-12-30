import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
import {normalizeInvoice,listInvoices} from '../supabase/functions/admin-finance-invoices/invoice-core.mjs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),ctx={Date,URL,URLSearchParams,Intl};
for(const f of ['ops-period.js','admin-alerts.js','admin-finance-payments.js'])vm.runInNewContext(read(f),ctx);
const F=ctx.SHFinancePaymentsCore,A=ctx.SHAdminAlertsCore,plain=x=>JSON.parse(JSON.stringify(x));
const data={payments:[{id:'p1',status:'COMPLETED',amount:2000,currency:'USD',sourceid:'square-1',squareid:'s1',customerid:'customer1',created:'2026-12-01',receipt:'https://squareup.com/receipt/1',order_id:'order1'},{id:'p2',status:'FAILED',amount:2000,currency:'USD',sourceid:'square-2',customerid:'customer2',crmid:'lead2',created:'2026-12-28'},{id:'p3',status:'DECLINED',amount:1000,currency:'USD',created:'2026-11-05'}, {id:'p4',status:'COMPLETED',amount:2000,currency:'USD',provider_id:'square-1',created:'2026-12-01'}],squares:[{id:'s1',customerid:'customer1',userid:'u1',checkoutid:'check1',order_id:'order1',status:'COMPLETED',amount:2000,currency:'USD'}, {id:'s2',subscriptionid:'sub',checkoutid:'sub-check',status:'ACTIVE',userid:'u1'}],clients:[{id:'c1',company_name:'Verified',portal_user_id:'u1'},{id:'c2',company_name:'Other'}],links:[{source:'square_customer',external_id:'customer1',client_id:'c1'},{source:'square_customer',external_id:'customer2',client_id:'c1'},{source:'crm',external_id:'lead2',client_id:'c2'}],manual:[{id:'m1',user_id:'u1',project_id:'project',amount:10000,currency:'USD',paid_at:'2026-12-14'}],shop:[{id:'o1',user_id:'u1',square_order_id:'order1',payment_ref:'square-1',total_cents:2000,currency:'USD',status:'paid'},{id:'o2',total_cents:8000,currency:'USD',status:'pending'}],reviews:[{payment_id:'p3',reviewed_at:'2026-11-06',restored_at:null}],receipts:[{payment_id:'square-1',state:'accepted',accepted_at:'2026-12-01'}]};
test('Verified multi-source link IDs, portal account and order relationships are exact; conflicts never guess',()=>{
 const rows=F.buildRows(data),p1=rows.find(x=>x.id==='p1'),p2=rows.find(x=>x.id==='p2'),m=rows.find(x=>x.id==='m1'),shop=rows.find(x=>x.id==='o1');
 assert.equal(p1.client.id,'c1');assert.deepEqual(plain(p1.relatedShop),['o1']);assert.equal(p1.receiptState.state,'accepted');assert.equal(p2.link,'conflict');assert.equal(p2.client,null);assert.equal(m.client.id,'c1');assert.equal(m.project,'project');assert.deepEqual(plain(shop.relatedPayments),['p1','p4']);
 assert.equal(F.buildRows(data,{links:false})[0].link,'unknown');
 assert.equal(F.safeSquareUrl('https://squareup.com.evil.example/receipt'),'');assert.equal(F.safeSquareUrl('javascript:alert(1)'),'');assert.equal(F.safeSquareUrl('https://me@squareup.com/receipt'),'');
});
test('Counts, review state, manual payments and shop/checkout never inflate actual Square completed total',()=>{
 const rows=F.buildRows(data),c=F.counts(rows);assert.deepEqual(plain(c),{payments:4,review:1,manual:1,checkout:1,shop:2,invoices:0});
 assert.deepEqual(plain(F.totals(rows,'payments')),{count:1,sums:[['USD',2000]]});assert.deepEqual(plain(F.totals(rows,'manual')),{count:1,sums:[['USD',10000]]});
 assert.equal(F.totals([...rows,{...rows[0],key:'conflict',amount:3000}],'payments'),null);
 assert.equal(A.pendingPaymentReviews(data.payments,data.reviews).length,c.review);
 assert.equal(A.pendingPaymentReviews(data.payments,[{...data.reviews[0],restored_at:'now'}]).length,2);
});
test('Date ranges, review filters, amount sorting, search and exact deep link are functional',()=>{
 const rows=F.buildRows(data),base={tab:'payments',period:'all',status:'all',source:'all',link:'all',search:'',sort:'date-desc',record:''},now=new Date('2026-12-29T12:00:00Z');
 const run=f=>F.filterRows(rows,{...base,...f},ctx.SHOpsPeriod,now);
 assert.equal(run({tab:'review',status:'unreviewed'})[0].id,'p2');assert.equal(run({tab:'review',status:'reviewed'})[0].id,'p3');
 assert.equal(run({period:'month'}).length,3);assert.equal(run({period:'last-month'}).length,1);assert.equal(run({period:'custom',from:'2026-12-01',to:'2026-12-01'}).length,2);
 assert.deepEqual(plain(run({search:'Verified'}).map(r=>r.id)).sort(),['p1','p4']);assert.equal(run({record:'p2'})[0].link,'conflict');assert.equal(run({sort:'amount-asc'})[0].id,'p3');
});
test('Invoice balances require source amounts and completed amounts in the same currency; pending, draft and canceled are not debts',()=>{
 const raw={id:'i',location_id:'l',status:'PARTIALLY_PAID',payment_requests:[{request_type:'BALANCE',computed_amount_money:{amount:10000,currency:'USD'},total_completed_amount_money:{amount:2500,currency:'USD'},due_date:'2026-12-31'}]};
 assert.equal(normalizeInvoice(raw).balance,7500);assert.equal(normalizeInvoice(raw).due_date,'2026-12-31');assert.equal(normalizeInvoice({...raw,status:'PAYMENT_PENDING'}).balance,null);
 assert.equal(normalizeInvoice({...raw,status:'CANCELED'}).balance,null);assert.equal(normalizeInvoice({...raw,payment_requests:[{computed_amount_money:{amount:100,currency:'USD'}}]}).balance,null);
 assert.equal(normalizeInvoice({...raw,payment_requests:[{computed_amount_money:{amount:100,currency:'USD'},total_completed_amount_money:{amount:0,currency:'EUR'}}]}).balance,null);
});
test('Square invoices query every location and cursor and fail closed on partial/repeated results',async()=>{
 const calls=[];const got=await listInvoices(async path=>{calls.push(path);if(path==='/v2/locations')return {locations:[{id:'l1'},{id:'l2'}]};if(path.includes('location_id=l1')&&!path.includes('cursor='))return {invoices:[{id:'i1',location_id:'l1'}],cursor:'next'};if(path.includes('l1'))return {invoices:[{id:'i2',location_id:'l1'}]};return {invoices:[{id:'i3',location_id:'l2'}]}});
 assert.equal(got.length,3);assert.equal(calls.length,4);
 await assert.rejects(listInvoices(async path=>path==='/v2/locations'?{locations:[{id:'l1'}]}:{cursor:'same',invoices:[]}),/repeated/);
 await assert.rejects(listInvoices(async path=>path==='/v2/locations'?{locations:[{id:'l1'}]}:{cursor:'next',invoices:[]},1),/read limit/);
});
test('Financial page uses shared selection, pagination, authenticated read-only Square and existing payment review RPC',()=>{
 const h=read('finance-payments.html'),s=read('admin-finance-payments.js'),edge=read('supabase/functions/admin-finance-invoices/index.ts');
 for(const x of ['bulk-selection.js','admin-finance-payments.js','<option>25</option>','<option>50</option>','<option>100</option>','fp-detail','fp-invoice-info'])assert.ok(h.includes(x));
 assert.doesNotMatch(h,/admin-operations.js/);assert.match(s,/selection.click\(tr.dataset.key,matched\(\).map/);assert.match(s,/rpc\('sh_admin_review_payment_attempts'/);assert.match(s,/SHNotifyAlerts/);assert.doesNotMatch(s,/\.from\('payments'\)\.update/);
 assert.match(edge,/auth.getUser\(/);assert.match(edge,/active!==true/);assert.match(edge,/method:"GET"/);assert.doesNotMatch(edge,/SQUARE_ACCESS_TOKEN.*["'][A-Za-z0-9_-]{30,}/);
 const comm=read('communications.js');assert.match(comm,/financeFields/);assert.match(comm,/p.source==='client'&&p.id===records\[0\].id/);assert.match(read('admin-alerts.js'),/paymentReviewCount\(client\)/);
});
test('Sidebar Finance payment count matches unreviewed failures only across paginated rows',async()=>{
 const db={from(table){const q={select(){return q},is(){return q},order(){return q},range:async()=>({data:table==='payments'?data.payments:data.reviews})};return q}};
 assert.equal(await A.paymentReviewCount(db),1);
 assert.equal(A.aggregate(['finance-payments.html','finance-subscriptions.html'],new Map([['finance-payments.html',1],['finance-subscriptions.html',2]])).count,3);
});
test('Manual payment administrator policy and receipt metadata grants preserve client and anonymous isolation',async()=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema sh_receipts;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;
 create table public.team_permissions(user_id uuid,role text,active boolean);grant select on public.team_permissions to authenticated;
 create table public.portal_manual_payments(id integer,user_id uuid);alter table public.portal_manual_payments enable row level security;create policy own on public.portal_manual_payments for select to authenticated using (auth.uid()=user_id);
 create table sh_receipts.jobs(payment_id text,state text,accepted_at timestamptz,attempts integer,secret text);
 insert into public.team_permissions values ('00000000-0000-4000-8000-000000000001','ADMIN',true),('00000000-0000-4000-8000-000000000002','CLIENT',true),('00000000-0000-4000-8000-000000000003','ADMIN',false);
 insert into public.portal_manual_payments values (1,'00000000-0000-4000-8000-000000000002'),(2,'00000000-0000-4000-8000-000000000009');
 insert into sh_receipts.jobs values ('p','accepted',now(),1,'not exposed');`);
 const file=readFileSync(new URL('../supabase/migrations/20261229141551_admin_finance_read_access.sql',import.meta.url),'utf8');await db.exec(file);
 await db.exec("set role authenticated;select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false)");
 assert.equal((await db.query('select * from portal_manual_payments')).rows.length,2);
 await assert.rejects(db.query('select * from sh_admin_finance_receipt_states()'));
 await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false)");assert.equal((await db.query('select * from portal_manual_payments')).rows.length,1);
 await db.exec("select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false)");assert.equal((await db.query('select * from portal_manual_payments')).rows.length,0);
 await db.exec("reset role;set role service_role");assert.equal((await db.query('select * from sh_admin_finance_receipt_states()')).rows[0].state,'accepted');
 await assert.rejects(db.query('select secret from sh_receipts.jobs'));
 }finally{await db.close()}
});

test('Every payment displays exact Square payer identity independently from the internal client link',()=>{
 const fixture={
  payments:[
   {id:'unlinked',customerid:'a',squareid:'s1',status:'FAILED',sourceid:'provider-a',created:'2026-12-29'},
   {id:'cached-only',customerid:'b',squareid:'s2',status:'COMPLETED',created:'2026-12-28'},
   {id:'local-only',customerid:'c',squareid:'s3',status:'COMPLETED',created:'2026-12-27'},
   {id:'conflicting',customerid:'a',squareid:'s3',status:'FAILED'},
   {id:'unknown',customerid:'unknown',status:'FAILED'}
  ],
  squares:[{id:'s1',customerid:'a',name:'Old Square name',email:'old@example.invalid'},{id:'s2',customerid:'b',email:'b@example.invalid'},{id:'s3',customerid:'c',name:'Local Square Payer',email:'c@example.invalid'}],
  directory:[{source:'square_customer',id:'a',name:'Actual Payer',company:'Example Company',email:'a@example.invalid'},{source:'square_customer',id:'b',name:'Cached Payer',email:'b@example.invalid'},{source:'square_customer',id:'different',name:'Wrong Customer',email:'c@example.invalid'}],
  clients:[{id:'client1',company_name:'Different internal label'}],links:[{source:'square_customer',external_id:'c',client_id:'client1'}]
 };
 const rows=F.buildRows(fixture),find=id=>rows.find(x=>x.id===id);
 assert.equal(F.customerLabel(find('unlinked')),'Actual Payer');assert.equal(find('unlinked').link,'unmatched');assert.equal(find('unlinked').identity.email,'a@example.invalid');
 assert.equal(F.customerLabel(find('cached-only')),'Cached Payer');assert.equal(F.customerLabel(find('local-only')),'Local Square Payer');assert.equal(find('local-only').client.id,'client1');
 assert.equal(find('conflicting').link,'conflict');assert.equal(find('conflicting').client,null);assert.equal(F.customerLabel(find('conflicting')),'Actual Payer');
 assert.equal(F.customerLabel(find('unknown')),'Customer not identified');
 assert.equal(F.customerLabel(F.buildRows(fixture,{links:false})[0]),'Actual Payer');
 const f={tab:'payments',period:'all',status:'all',source:'all',link:'all',search:'cached payer',sort:'client-asc',record:''};
 assert.deepEqual(plain(F.filterRows(rows,f,ctx.SHOpsPeriod).map(x=>x.id)),['cached-only']);
 assert.deepEqual(plain(F.filterRows(rows,{...f,search:'a@example.invalid'},ctx.SHOpsPeriod).map(x=>x.id)).sort(),['conflicting','unlinked']);
});
test('Manual payments and resource orders show exact account names; invoices use exact Square customer ID',()=>{
 const x={manual:[{id:'m',user_id:'u',amount:100}],shop:[{id:'o',user_id:'u'}],invoices:[{id:'i',customer_id:'c'}],accounts:[{source:'auth_user',id:'u',name:'Portal Payer',email:'u@example.invalid'}],directory:[{source:'square_customer',id:'c',name:'Invoice Payer'}]};
 const rows=F.buildRows(x);assert.equal(F.customerLabel(rows.find(r=>r.id==='m')),'Portal Payer');assert.equal(F.customerLabel(rows.find(r=>r.id==='o')),'Portal Payer');assert.equal(F.customerLabel(rows.find(r=>r.id==='i')),'Invoice Payer');
 assert.equal(F.buildRows(x).find(r=>r.id==='m').link,'unmatched');
});
test('Customer and client profile columns are separate, and provider identity comes from existing authenticated directory',()=>{
 const h=read('finance-payments.html'),s=read('admin-finance-payments.js');
 assert.match(h,/Customer \/ payer/);assert.match(h,/Client profile/);assert.match(s,/action:'list',source,query,offset,staff:'all'/);assert.match(s,/directoryPage\('square'/);assert.match(s,/r\.source==='square_customer'/);assert.match(s,/Customer not identified/);assert.match(s,/Customer email/);
});

test('Shared Payments scopes every record type to verified client and tracks a generated link without revenue',()=>{
 const generated={id:'snew',source:'admin_payment_link',checkoutid:'link',order_id:'new-order',checkout_url:'https://square.link/u/example',status:'PENDING',amount:14900,currency:'USD'};
 const rows=F.buildRows({...data,squares:[...data.squares,generated],links:[...data.links,{source:'square_record',external_id:'snew',client_id:'c1'}]});
 const checkout=rows.find(r=>r.id==='snew');
 assert.equal(checkout.client.id,'c1');assert.equal(checkout.checkoutUrl,generated.checkout_url);assert.equal(checkout.source,'Payment request');
 assert.deepEqual(plain(F.totals(rows,'payments')),{count:1,sums:[['USD',2000]]});
 const base={tab:'checkout',period:'all',status:'all',source:'all',link:'all',search:'',sort:'date-desc',record:'',client:'c1'};
 assert.equal(F.filterRows(rows,base,ctx.SHOpsPeriod).length,2);
 assert.equal(F.filterRows(rows,{...base,client:'c2'},ctx.SHOpsPeriod).length,0);
 assert.deepEqual(plain(F.filterRows(rows,{...base,tab:'payments'},ctx.SHOpsPeriod).map(r=>r.id)).sort(),['p1','p4']);
});
