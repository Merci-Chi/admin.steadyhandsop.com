import {readFileSync,readdirSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ctx={Date,URL};for(const p of ['ops-period.js','developer-requests.js','admin-alerts.js','communications-presets.js'])vm.runInNewContext(read(p),ctx);
const d=ctx.SHDeveloperRequestsCore,p=ctx.SHOpsPeriod;
const fixture='\n  previews: {\n "SHS-EXAMPLE-123": "https://steadyhandsop.com/sites/sample/",\n "sample": "https://steadyhandsop.com/sites/sample/",\n "bad": "https://untrusted.example/sites/sample/",\n "other": "https://steadyhandsop.com/sites/other/"\n },\n customPreviews: []';
const registry=d.parseRegistry(fixture);
const rows=[{id:'a',site_slug:'sample',business_name:'Example',full_name:'Alex',contact_method:'email',contact_value:'alex@example.com',message:'Color updates',status:'new',created_at:'2026-12-29T12:00:00Z'},{id:'b',site_slug:'other',business_name:'Another',contact_method:'text',status:'contacted',created_at:'2026-12-22T12:00:00Z'},{id:'c',site_slug:'sample',business_name:'Old',contact_method:'email',status:'new',created_at:'2026-12-29T12:00:00Z',deleted_at:'2026-12-29'}];
test('Developer inbox filters preserve statuses, date/source search and trash exclusion',()=>{
 const matches=f=>Array.from(d.filterRows(rows,{...d.defaults,...f},p,registry),r=>r.id);
 assert.deepEqual(matches({}),['a','b']);assert.deepEqual(matches({tab:'new'}),['a']);assert.deepEqual(matches({tab:'trash'}),['c']);
 assert.deepEqual(matches({method:'email',search:'color'}),['a']);assert.deepEqual(matches({search:'SHS-EXAMPLE-123'}),['a']);
 assert.deepEqual(matches({period:'custom',from:'2026-12-29',to:'2026-12-29'}),['a']);assert.deepEqual(matches({period:'custom',from:'2026-12-30',to:'2026-12-29'}),[]);
 assert.deepEqual({...d.counts(rows)},{all:2,new:1,contacted:1,in_progress:0,resolved:0,trash:1});
});
test('Preview links are derived from valid exact site identifiers and registry codes, never remote execution or untrusted hosts',()=>{
 assert.equal(d.previewLink('sample'),'https://steadyhandsop.com/sites/preview.html?site=sample');assert.equal(d.previewLink('../private'),'');assert.equal(d.previewCode('sample',registry).code,'SHS-EXAMPLE-123');assert.equal(d.previewCode('other',registry).code,'OTHER');assert.equal(d.previewCode('missing',registry).code,null);
 assert.equal(d.previewCode('sample',d.parseRegistry(fixture.replace('"sample":','"conflicting":'))).code,null);
 assert.equal(d.previewCode('sample',d.parseSnapshot({source:'https://steadyhandsop.com/config.js',entries:[{slug:'sample',code:'ExactCaseCode'}]})).code,'ExactCaseCode');assert.equal(d.parseSnapshot({source:'https://untrusted.example/config.js',entries:[{slug:'sample',code:'BAD'}]}).size,0);assert.ok(d.parseSnapshot(JSON.parse(read('preview-registry.json'))).size>0);
 assert.equal(d.validEmail('a@example.com?bcc=b@example.com'),false);assert.equal(d.validEmail('a@example.com'),true);
 assert.doesNotMatch(read('developer-requests.js'),/greenhousewaterheaters|SHS-GHWH|\beval\(/);
});
test('Paginated reads do not cap at 200 and update batches verify the actual returned IDs',async()=>{
 const calls=[];const db={from(table){assert.equal(table,'preview_developer_requests');return {select(columns){assert.match(columns,/deleted_at/);assert.doesNotMatch(columns,/request_fingerprint/);return {order(){return this},range(a,b){calls.push([a,b]);return Promise.resolve({data:Array.from({length:a===0?500:2},(_,i)=>({id:a+i}))})}}}}}};
 assert.equal((await d.fetchRows(db)).length,502);assert.equal(calls.length,2);
 const queries=[];const write={from(){return {update(patch){const q={patch};queries.push(q);return {in(k,ids){q.ids=ids;return this},is(k,v){q.filter=[k,v];return this},not(k,op,v){q.filter=[k,op,v];return this},select(){return Promise.resolve({data:q.ids.map(id=>({id}))})}}}}}};
 const result=await d.writeBatch(write,Array.from({length:102},(_,i)=>({id:String(i)})),'trash');assert.equal(result.changed,102);assert.equal(queries.length,2);assert.equal(queries[0].patch.status,undefined);assert.equal(queries[0].filter[0],'deleted_at');
 await d.writeBatch(write,[{id:'a'}],'restore');assert.equal(queries[2].patch.deleted_at,null);assert.equal(queries[2].patch.status,undefined);
 const failing={from(){return {update(){return {in(){return this},is(){return this},select(){return Promise.resolve({data:[{id:'wrong'}]})}}}}}};
 const partial=await d.writeBatch(failing,[{id:'a'}],'status','resolved');assert.equal(partial.changed,0);assert.match(partial.error,/could not be updated/);
});
test('New alerts exclude trash, templates are contextual and page uses the shared workspace',()=>{
 const seen=[];const q={is(a,b){seen.push([a,b]);return this},eq(a,b){seen.push([a,b]);return this}};ctx.SHAdminAlertsCore.sources['developer-requests.html'][0].filter(q);assert.deepEqual(seen,[['deleted_at',null],['status','new']]);
 const shell=read('admin-shell.js');for(const key of ['revision','revision-info','revision-progress','revision-done'])assert.match(shell,new RegExp("'"+key+"'"));
 assert.match(read('developer-requests.html'),/task-workspace developer-request-workspace/);assert.match(read('developer-requests.html'),/bulk-selection\.js/);assert.match(read('developer-requests.js'),/source:'manual'/);
 assert.doesNotMatch(read('developer-requests.js'),/\.from\([^)]*\)\.delete\(/);
});
test('Trash column preserves existing admin-only RLS, submission function, and previous status; no physical deletion permission',async()=>{
 const db=new PGlite(),admin='10000000-0000-4000-8000-000000000001',sales='10000000-0000-4000-8000-000000000002',inactive='10000000-0000-4000-8000-000000000003',id='20000000-0000-4000-8000-000000000001';
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;grant usage on schema auth to authenticated,anon;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.team_permissions(user_id uuid primary key,role text,active boolean);grant select on public.team_permissions to authenticated;
 insert into public.team_permissions values('${admin}','ADMIN',true),('${sales}','SALES',true),('${inactive}','ADMIN',false);`);
 await db.exec(read('supabase/migrations/202612080005_preview_developer_requests.sql'));
 const fn=readdirSync(new URL('../supabase/migrations/',import.meta.url)).find(x=>x.endsWith('_preview_developer_request_trash.sql'));assert.ok(fn);await db.exec(read('supabase/migrations/'+fn));
 await db.exec(`set role service_role;select public.submit_preview_developer_request('${id}','sample','Example','Alex','email','alex@example.com','Update please','fixture');reset role;`);
 const actor=uid=>db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${uid}',false)`);
 await actor(sales);assert.equal((await db.query('select id from public.preview_developer_requests')).rows.length,0);assert.equal((await db.query('update public.preview_developer_requests set deleted_at=now() returning id')).rows.length,0);
 await actor(inactive);assert.equal((await db.query('update public.preview_developer_requests set deleted_at=now() returning id')).rows.length,0);
 await actor(admin);assert.equal((await db.query("update public.preview_developer_requests set status='contacted' returning id")).rows.length,1);assert.equal((await db.query('update public.preview_developer_requests set deleted_at=now() returning id')).rows.length,1);
 assert.equal((await db.query('select id from public.preview_developer_requests where deleted_at is null')).rows.length,0);const restored=await db.query('update public.preview_developer_requests set deleted_at=null returning id,status');assert.equal(restored.rows[0].status,'contacted');
 await assert.rejects(()=>db.exec("update public.preview_developer_requests set message='changed'"),/permission denied/);await assert.rejects(()=>db.exec('delete from public.preview_developer_requests'),/permission denied/);
 await db.exec('reset role;set role anon');await assert.rejects(()=>db.exec('select id from public.preview_developer_requests'),/permission denied/);
 }finally{await db.close()}
});
