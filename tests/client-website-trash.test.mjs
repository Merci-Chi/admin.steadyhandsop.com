import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Website Trash is owner-only, atomic, recoverable, and hides deleted sites from authenticated queries',async()=>{
 const db=new PGlite(),id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
 const owner=id(1),other=id(2),client=id(3),root=id(4),child=id(5),second=id(6);
 try{
 await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.admin_client_records(id uuid primary key); create table public.admin_vault_owner(singleton boolean,user_id uuid); create table public.team_permissions(user_id uuid,active boolean,role text);");
 const schema=read('sql/admin-client-website-monitor.sql').split('alter table public.admin_client_websites enable row level security;')[0];
 await db.exec(schema+'commit;');
 await db.exec("alter table public.admin_client_websites enable row level security; create policy website_admin on public.admin_client_websites for all to authenticated using(true) with check(true); grant select,insert,update on public.admin_client_websites to authenticated; grant all on public.admin_client_websites to service_role; grant select on public.admin_vault_owner,public.team_permissions to service_role;");
 await db.query('insert into admin_client_records values ($1)',[client]);
 await db.query("insert into admin_vault_owner values(true,$1)",[owner]);
 await db.query("insert into team_permissions values($1,true,'ADMIN'),($2,true,'ADMIN')",[owner,other]);
 await db.query("insert into admin_client_websites(id,client_id,company_name,site_url,domain_name,domain_expires_on) values ($1,$2,'Root','https://example.com/','example.com','2027-12-19'),($3,$2,'Admin','https://admin.example.com/','admin.example.com',null),($4,$2,'Email','https://email.example.com/','email.example.com',null)",[root,client,child,second]);
 await db.exec(read('sql/admin-client-website-subdomains.sql'));
 // Other tables referenced by the shared resolver already exist in production.
 // Install only the Trash schema and test its database behavior on this fixture.
 await db.exec(read('sql/admin-client-website-trash.sql').split('create or replace function public.sh_admin_record_context')[0]+'commit;');
 await db.exec('set role authenticated');
 await assert.rejects(db.query("update admin_client_websites set deleted_at=now(),deleted_by=$1,deletion_batch=$2 where id=$3",[owner,root,child]),/Protected website deletion fields|row-level security/);
 await assert.rejects(db.query('delete from admin_client_websites where id=$1',[root]),/permission denied/);
 const move=(actor,website,restore,ids)=>db.query('select sh_admin_website_trash($1,$2,$3,$4::uuid[]) as n',[actor,website,restore,ids]);
 await assert.rejects(move(owner,root,false,[root,child,second]),/permission denied/);
 await db.exec('set role service_role');
 await assert.rejects(move(other,child,false,[child]),/Owner access required/);
 await assert.rejects(move(owner,root,false,[root]),/group changed/);
 assert.equal((await move(owner,child,false,[child])).rows[0].n,1);
 assert.equal((await move(owner,root,false,[root,second])).rows[0].n,2);
 await assert.rejects(move(owner,second,true,[second]),/Restore the main domain first/);
 await db.exec('set role authenticated');
 assert.equal((await db.query('select count(*)::int as n from admin_client_websites')).rows[0].n,0);
 await db.exec('set role service_role');
 assert.equal((await move(owner,root,true,[root,second])).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int as n from admin_client_websites where deleted_at is not null')).rows[0].n,1);
 await db.exec('set role authenticated');
 assert.equal((await db.query('select count(*)::int as n from admin_client_websites')).rows[0].n,2);
 await db.query("update admin_client_websites set company_name='Renamed email' where id=$1",[second]);
 await db.exec('set role service_role');
 assert.equal((await move(owner,child,true,[child])).rows[0].n,1);
 const records=(await db.query('select id,parent_website_id,client_id,deleted_at,domain_expires_on from admin_client_websites')).rows;
 assert.ok(records.every(r=>r.client_id===client&&r.deleted_at===null));
 assert.equal(records.find(r=>r.id===second).parent_website_id,root);assert.ok(records.find(r=>r.id===root).domain_expires_on);
 }finally{await db.close();}
});
test('Website removal uses the existing master gate and checks the server-confirmed group',()=>{
 const source=read('supabase/functions/admin-secret-vault/index.ts');
 const master=source.indexOf('if (!(await matchesMaster(body.masterPassword)))');
 assert.ok(master<source.indexOf('db.rpc("sh_admin_website_trash"'));
 assert.match(source,/body.expectedIds.length/);
 assert.match(read('sql/admin-client-record-link-guards.sql'),/p_type='admin_client_websites' then trash=\(r->>'deleted_at'\) is not null/);
});

import vm from 'node:vm';
async function websiteUI(search='',{initialTrash=false}={}){
 const nodes=new Map(),events={},calls=[];
 const root={id:'root',company_name:'Main',domain_name:'example.test',site_url:'https://example.test/',client_id:'client',health_status:'up'};
 const child={id:'child',company_name:'Email',domain_name:'email.example.test',site_url:'https://email.example.test/',client_id:'client',parent_website_id:'root',health_status:'unknown'};
 const other={id:'other',company_name:'Other',domain_name:'other.test',site_url:'https://other.test/',client_id:'other-client',health_status:'unknown'};
 const clients=[{id:'client',company_name:'Client',site_url:root.site_url},{id:'other-client',company_name:'Other client'}];
 let active=initialTrash?[]:[root,child,other],trash=initialTrash?[root,child,other].map(r=>({...r,deleted_at:'2026-12-29',deletion_batch:r.id==='other'?'b2':'b1'})):[];
 function elem(id){
  if(!nodes.has(id))nodes.set(id,{value:id==='webFilter'?'all':'',hidden:false,innerHTML:'',textContent:'',classList:{toggle(){}},elements:{},addEventListener(k,f){this[k]=f},showModal(){this.open=true},close(){this.open=false},replaceChildren(){this.innerHTML=''}});
  return nodes.get(id);
 }
 const win={addEventListener(k,f){events[k]=f},steadyHandsCRMClient:{
  from(table){return {select(){return this},order(){return this},range(a,b){return {data:(table==='admin_client_websites'?active:table==='admin_client_records'?clients:[]).slice(a,b+1)}}}},
  functions:{async invoke(name,{body}){
   calls.push({...body});assert.equal(name,'admin-secret-vault');
   if(body.action==='website-trash-list')return {data:{items:trash,more:false}};
   if(body.action==='website-trash'){const set=new Set(body.expectedIds);trash.push(...active.filter(r=>set.has(r.id)).map(r=>({...r,deleted_at:'2026-12-29',deletion_batch:'b1'})));active=active.filter(r=>!set.has(r.id));return {data:{ok:true,count:set.size}};}
   if(body.action==='website-restore'){const set=new Set(body.expectedIds);active.push(...trash.filter(r=>set.has(r.id)));trash=trash.filter(r=>!set.has(r.id));return {data:{ok:true,count:set.size}};}
   throw Error('Unexpected request');
  }}
 }};
 const ctx=vm.createContext({window:win,document:{getElementById:elem},location:{search},URLSearchParams,URL,FormData:class{constructor(form){this.form=form}get(k){return this.form.elements[k]?.value}}});
 vm.runInContext(read('client-websites.js'),ctx);
 await events['steadyhands:admin-ready']();
 const submit=async()=>{const button={disabled:false},form={id:'webTrashForm',elements:{secret:{value:'mock-password'}},querySelector(){return button}};elem('webEditor').submit({target:form,preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));assert.equal(form.elements.secret.value,'');};
 return {elem,calls,submit};
}
test('profile deletion opens the same reviewed group and hides the trashed site from inventory and tracking suggestions',async()=>{
 const h=await websiteUI('?client=client&record=root&delete=1');
 assert.match(h.elem('webEditor').innerHTML,/Delete websites/);
 assert.match(h.elem('webEditor').innerHTML,/email\.example\.test/);
 assert.match(h.elem('webEditor').innerHTML,/Secret password/);
 assert.ok(!h.calls.some(c=>c.action==='website-trash'));
 await h.submit();
 assert.deepEqual([...h.calls.find(c=>c.action==='website-trash').expectedIds],['root','child']);
 assert.doesNotMatch(h.elem('webList').innerHTML,/example\.test/);
 assert.equal(h.elem('webClientCandidates').hidden,true);
});
test('client-specific Trash displays only that client and restores an explicitly reviewed group',async()=>{
 const h=await websiteUI('?trash=1&client=client',{initialTrash:true});
 assert.match(h.elem('webList').innerHTML,/example\.test/);
 assert.doesNotMatch(h.elem('webList').innerHTML,/other\.test/);
 assert.match(h.elem('webList').innerHTML,/Restore main domain first/);
 h.elem('webList').click({target:{closest(q){return q==='[data-restore-site]'?{dataset:{restoreSite:'root'}}:null}}});
 assert.match(h.elem('webEditor').innerHTML,/Restore websites/);
 await h.submit();
 assert.deepEqual([...h.calls.find(c=>c.action==='website-restore').expectedIds],['root','child']);
 assert.match(h.elem('webList').innerHTML,/Website Trash is empty/);
});
