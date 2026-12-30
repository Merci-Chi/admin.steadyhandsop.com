import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Project links are explicit, conflict-checked, recoverable, and service-only for changes',async()=>{
 const db=new PGlite(),id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
 const admin=id(1),ordinary=id(2),a=id(3),b=id(4),p1=id(5),p2=id(6),p3=id(7),site=id(8),otherSite=id(9),unowned=id(10);
 try{
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth;create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''app.test_uid'',true),'''')::uuid';
 create table public.team_permissions(user_id uuid,active boolean,role text);
 create table public.admin_client_records(id uuid primary key,deleted_at timestamptz);
 create table public.portal_website_projects(id uuid primary key,client_id uuid);
 create table public.admin_client_websites(id uuid primary key,client_id uuid,deleted_at timestamptz);
 create function public.sh_admin_record_context(p_actor uuid,p_type text,p_id text) returns jsonb language sql as $$
 select jsonb_build_object('client_ids',case when client_id is null then '[]'::jsonb else jsonb_build_array(client_id) end)
 from (select client_id from public.portal_website_projects where p_type='portal_website_projects' and id=p_id::uuid union all select client_id from public.admin_client_websites where p_type='admin_client_websites' and id=p_id::uuid) t
 $$;
 grant usage on schema auth to authenticated;grant select on public.team_permissions to authenticated;
 grant all on public.team_permissions,public.admin_client_records,public.portal_website_projects,public.admin_client_websites to service_role;
 insert into team_permissions values('${admin}',true,'ADMIN'),('${ordinary}',true,'SALES');
 insert into admin_client_records values('${a}',null),('${b}',null);
 insert into portal_website_projects values('${p1}','${a}'),('${p2}','${a}'),('${p3}','${b}');
 insert into admin_client_websites values('${site}','${a}',null),('${otherSite}','${b}',null),('${unowned}',null,null);`);
 await db.exec(read('sql/admin-website-project-links.sql'));
 const set=(actor,project,website,expected=null)=>db.query('select sh_admin_set_website_project($1,$2,$3,$4) as link',[actor,project,website,expected]);
 await db.exec('set role service_role');
 await assert.rejects(set(ordinary,p1,site),/Active administrator/);
 await assert.rejects(set(admin,p1,otherSite),/conflicting verified client/);
 assert.equal((await set(admin,p1,site)).rows[0].link.website_id,site);
 await assert.rejects(set(admin,p1,unowned),/link changed/);
 assert.equal((await set(admin,p2,site)).rows[0].link.website_id,site);
 assert.equal((await db.query('select count(*)::int n from admin_client_websites')).rows[0].n,3);
 await set(admin,p1,unowned,site);
 await assert.rejects(set(admin,p3,unowned),/different verified client/);
 await db.query('update admin_client_websites set deleted_at=now() where id=$1',[site]);
 await assert.rejects(set(admin,p1,site,unowned),/in Trash/);
 assert.equal((await db.query('select website_id from admin_website_project_links where project_id=$1',[p2])).rows[0].website_id,site);
 await db.query('update admin_client_websites set deleted_at=null where id=$1',[site]);
 assert.equal((await set(admin,p1,null,unowned)).rows[0].link.website_id,null);
 await db.exec('set role authenticated');
 await db.query("select set_config('app.test_uid',$1,false)",[ordinary]);
 assert.equal((await db.query('select count(*)::int n from admin_website_project_links')).rows[0].n,0);
 await db.query("select set_config('app.test_uid',$1,false)",[admin]);
 assert.equal((await db.query('select count(*)::int n from admin_website_project_links')).rows[0].n,1);
 await assert.rejects(set(admin,p1,site),/permission denied/);
 await assert.rejects(db.query('delete from admin_website_project_links'),/permission denied/);
 }finally{await db.close();}
});
test('the secure directory action uses the authenticated actor and checks the expected prior website',()=>{
 const src=read('supabase/functions/admin-client-directory/index.ts');
 assert.match(src,/b.action==="website-project-link"/);
 assert.match(src,/p_actor:user.id,p_project:b.projectId,p_website:b.websiteId,p_expected:b.expectedWebsiteId/);
 assert.match(src,/b.expectedWebsiteId!==null&&!uuid.test/);
});
