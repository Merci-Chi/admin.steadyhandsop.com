import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),ctx={Date,Intl};
for(const f of ['ops-period.js','admin-finance-expenses.js'])vm.runInNewContext(read(f),ctx);
const E=ctx.SHExpenseCore,plain=v=>JSON.parse(JSON.stringify(v)),now=new Date(2026,11,29,12);
const row=(id,merchant,category,date,amount,extra={})=>({id,merchant,category,expense_date:date,amount_cents:amount,currency:'USD',created_at:'2026-12-29T12:00:00Z',updated_at:'2026-12-29T12:00:00Z',deleted_at:null,...extra});
const rows=[row('a','Hosting Co','Hosting','2026-12-29',2000,{notes:'monthly site hosting'}),row('b','Example Software','Software','2026-11-30',1299),row('c','Another Software',' software ','2026-12-22',1000),row('d','Deleted','Hosting','2026-12-29',100000,{deleted_at:'2026-12-29T14:00:00Z'})];
const base={tab:'active',record:'',search:'',category:'',period:'all',sort:'date-desc',from:'',to:''};
test('amount validation uses exact cents, enforces database ceiling, merchant/category/date and text validation',()=>{
 assert.equal(E.amountCents('0.01'),1);assert.equal(E.amountCents('12.30'),1230);assert.equal(E.amountCents('1000000000.00'),100000000000);for(const bad of ['0','-1','1.001','1e3','1000000000.01','NaN',''])assert.throws(()=>E.amountCents(bad));
 const input={merchant:'  Example ',category:'Hosting ',expense_date:'2026-12-29',amount:'12.30',notes:'  note  '};assert.deepEqual(plain(E.validate(input)),{merchant:'Example',category:'Hosting',expense_date:'2026-12-29',amount_cents:1230,currency:'USD',notes:'note'});
 for(const f of [{merchant:'   '},{category:' '},{expense_date:'2026-02-30'},{expense_date:'2026-13-01'},{expense_date:'2025-02-29'},{notes:'x'.repeat(10001)}])assert.throws(()=>E.validate({...input,...f}));
 assert(E.dateValid('2024-02-29'));assert.equal(E.money(1230n),'$12.30');assert.equal(E.money(9007199254740993n),'$90,071,992,547,409.93')
});
test('active summary and categories ignore trash and normalize duplicate category spelling; empty source is actually zero',()=>{
 const stats=E.summary(rows);assert.equal(stats.amount,4299n);assert.equal(stats.count,3);assert.equal(stats.categories,2);assert.equal(stats.trash,1);assert.equal(E.summary([]).amount,0n);
});
test('all supported dates, exact reference, search, category, amount sort and trash filters work',()=>{
 const run=f=>Array.from(E.filterRows(rows,{...base,...f},ctx.SHOpsPeriod,now),r=>r.id);
 assert.deepEqual(run({}),['a','c','b']);assert.deepEqual(run({tab:'trash'}),['d']);assert.deepEqual(run({period:'today'}),['a']);
 assert.deepEqual(run({period:'month'}),['a','c']);assert.deepEqual(run({period:'last-month'}),['b']);assert.deepEqual(run({period:'week'}),['a']);assert.deepEqual(run({period:'last-week'}),['c']);
 assert.deepEqual(run({period:'custom',from:'2026-12-22',to:'2026-12-29'}),['a','c']);assert.deepEqual(run({period:'custom',from:'2026-02-30',to:'2026-12-29'}),[]);assert.deepEqual(run({period:'custom',from:'2026-12-29',to:'2026-12-22'}),[]);
 assert.deepEqual(run({category:'Software'}),['c','b']);assert.deepEqual(run({search:'monthly'}),['a']);assert.deepEqual(run({search:'$12.99'}),['b']);assert.deepEqual(run({record:'b'}),['b']);assert.deepEqual(run({sort:'amount-asc'}),['c','b','a']);
});
test('CSV export quotes text and defeats spreadsheet formula injection',()=>{
 const csv=E.csv([row('a','=SUM(1,2)','@formula','2026-12-29',123,{notes:'user "notes"\nnew line'})]);assert.ok(csv.startsWith('\uFEFF'));assert.match(csv,/"'=SUM\(1,2\)"/);assert.match(csv,/"'@formula"/);assert.match(csv,/"1\.23"/);assert.match(csv,/"user ""notes""\nnew line"/);
});
test('paged source loading never silently truncates; update and trash use version and lifecycle filters',async()=>{
 const pages=[];const db={from(table){assert.equal(table,'admin_expenses');return{select(){return this},order(){return this},range(a,b){pages.push([a,b]);return Promise.resolve({data:Array.from({length:a===0?500:1},(_,i)=>({id:String(a+i)}))})}}}};assert.equal((await E.fetchAll(db)).length,501);assert.deepEqual(pages,[[0,499],[500,999]]);
 const calls=[];const make=()=>({update(p){calls.push(['update',p]);return this},insert(p){calls.push(['insert',p]);return this},eq(k,v){calls.push(['eq',k,v]);return this},is(k,v){calls.push(['is',k,v]);return this},not(k,o,v){calls.push(['not',k,o,v]);return this},select(){return this},maybeSingle(){return Promise.resolve({data:{id:'a'}})}});
 await E.saveRecord({from:make},{merchant:'New'},rows[0]);assert.deepEqual(calls.slice(1),[['eq','id','a'],['eq','updated_at',rows[0].updated_at],['is','deleted_at',null]]);
 calls.length=0;assert.deepEqual(plain(await E.moveRecords({from:make},[rows[0],rows[1]],true,'admin')),{moved:1,failed:1});assert.ok(calls.some(x=>x[0]==='is'&&x[1]==='deleted_at'));calls.length=0;await E.moveRecords({from:make},[rows[3]],false,'admin');assert.ok(calls.some(x=>x[0]==='not'&&x[1]==='deleted_at'));
});
test('expense page uses compact independent ledger and overview excludes deleted entries and links exact record',()=>{
 const html=read('finance-expenses.html'),hub=read('admin-operations.js');assert.match(html,/admin-finance-expenses\.js/);assert.doesNotMatch(html,/admin-operations\.js/);assert.match(html,/bulk-selection\.js/);assert.match(html,/25<\/option><option>50<\/option><option>100<\/option>/);assert.match(hub,/expenses:\['admin_expenses'[^\n]+q=>q\.is\('deleted_at',null\)/);assert.match(hub,/finance-expenses\.html\?record='\+encodeURIComponent\(x.id\)/);assert.match(hub,/state.errors.some\(e=>e.startsWith\('expenses:'\)\)\?'Unavailable'/);assert.doesNotMatch(read('admin-finance-expenses.js'),/from\('admin_expenses'\)\.delete\(/);
});
test('database preserves admin-only RLS, restores same record, records actual deletion actor, denies hard deletes and non-admin writes',async()=>{
 const db=new PGlite(),admin='10000000-0000-4000-8000-000000000001',sales='10000000-0000-4000-8000-000000000002',inactive='10000000-0000-4000-8000-000000000003';
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;grant usage on schema auth to authenticated,anon;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create table public.team_permissions(user_id uuid primary key,role text,active boolean);
  insert into public.team_permissions values('${admin}','ADMIN',true),('${sales}','SALES',true),('${inactive}','ADMIN',false);grant select on public.team_permissions to authenticated;`);
  await db.exec(read('sql/admin-operations.sql').split('-- Separate admin-only aggregates')[0]+'commit;');
  const migration=process.env.SH_EXPENSE_MIGRATION_SQL?readFileSync(process.env.SH_EXPENSE_MIGRATION_SQL,'utf8'):read('supabase/migrations/'+readdirSync(new URL('../supabase/migrations',import.meta.url)).find(f=>f.endsWith('_admin_expense_trash.sql')));
  await db.exec(migration);
  const actor=id=>db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false)`);
  await actor(admin);const inserted=(await db.query("insert into public.admin_expenses(expense_date,merchant,category,amount_cents) values ('2026-12-29','Local smoke test','Hosting',2000) returning *")).rows[0];assert.equal(inserted.created_by,admin);
  const id=inserted.id;await db.query("update public.admin_expenses set deleted_at='2026-01-01',deleted_by=$2 where id=$1",[id,sales]);let r=(await db.query('select * from public.admin_expenses where id=$1',[id])).rows[0];assert.equal(r.deleted_by,admin);assert.ok(r.deleted_at);assert.notEqual(String(r.deleted_at),String(new Date('2026-01-01')));assert.equal((await db.query('select count(*)::int as n from public.admin_expenses where deleted_at is null')).rows[0].n,0);
  await db.query('update public.admin_expenses set deleted_at=null where id=$1',[id]);r=(await db.query('select * from public.admin_expenses where id=$1',[id])).rows[0];assert.equal(r.deleted_at,null);assert.equal(r.deleted_by,null);assert.equal(r.created_by,admin);assert.equal(r.amount_cents,2000);await assert.rejects(()=>db.query('delete from public.admin_expenses where id=$1',[id]),/permission denied/);
  for(const who of [sales,inactive]){await actor(who);assert.equal((await db.query('select count(*)::int as n from public.admin_expenses')).rows[0].n,0);await assert.rejects(()=>db.query("insert into public.admin_expenses(expense_date,merchant,category,amount_cents) values ('2026-12-29','invalid','Test',1)"),/row-level security/);assert.equal((await db.query('update public.admin_expenses set amount_cents=1 where id=$1 returning id',[id])).rows.length,0);}
 }finally{await db.close()}
});
