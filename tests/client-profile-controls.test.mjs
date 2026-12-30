import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import vm from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('client identity prefers full name, then business, then a single email without duplicate fallback values',()=>{
 const src=read('admin-clients.js'),start=src.indexOf('const clean='),end=src.indexOf('const iconBtn=',start);
 const ctx={};vm.runInNewContext('const savedEmails=()=>[];'+src.slice(start,end)+';globalThis.identity=identity;',ctx);
 const compare=(c,p,s)=>assert.equal(JSON.stringify(ctx.identity(c)),JSON.stringify({primary:p,secondary:s}));
 compare({contact_name:'Jane Client',company_name:'Example LLC',email:'jane@example.com'},'Jane Client','Example LLC');
 compare({contact_name:'Jane Client',company_name:'Jane Client',email:'jane@example.com'},'Jane Client','jane@example.com');
 compare({company_name:'Example LLC',email:'jane@example.com'},'Example LLC','jane@example.com');
 compare({company_name:'jane@example.com',email:'jane@example.com'},'jane@example.com','');
});
test('client Trash denies direct client deletion and preserves linked websites, phones and saved contacts',async()=>{
 const db=new PGlite();
 const owner='10000000-0000-0000-0000-000000000001',other='10000000-0000-0000-0000-000000000002',cid='20000000-0000-0000-0000-000000000001';
 try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create function auth.uid() returns uuid language sql as 'select ''${owner}''::uuid';grant usage on schema auth to authenticated;
 create table team_permissions(user_id uuid,role text,active boolean);
 create table admin_vault_owner(singleton boolean,user_id uuid);
 create table admin_client_records(id uuid primary key default gen_random_uuid(), company_name text not null,contact_name text,email text,phone text,site_url text,site_status text,hosting_plan text,billing_status text,portal_user_id uuid);
 create table admin_client_links(client_id uuid references admin_client_records,source text,external_id text,linked_by uuid,is_primary boolean,created_at timestamptz default now(),unique(source,external_id));
 create table admin_client_emails(client_id uuid references admin_client_records,email text,added_by uuid,primary key(client_id,email));
 create table admin_client_record_links(client_id uuid references admin_client_records);
 create table admin_client_websites(client_id uuid references admin_client_records);
 create table admin_provider_links(client_id uuid references admin_client_records);
 alter table admin_client_records enable row level security;
 create policy admin_client_records_admin on admin_client_records for all to authenticated using(true) with check(true);
 grant all on all tables in schema public to authenticated,service_role;
 insert into team_permissions values('${owner}','ADMIN',true),('${other}','ADMIN',true);
 insert into admin_vault_owner values(true,'${owner}');
 insert into admin_client_records(id,company_name,email) values('${cid}','','a@example.com');
 insert into admin_client_websites values('${cid}');
 `);
 await db.exec(read('sql/admin-client-profile-controls.sql'));
 await db.exec(`set role authenticated;insert into admin_client_phones(client_id,phone,label) values('${cid}','+1 702-555-0123','Office');`);
 await assert.rejects(db.exec(`delete from admin_client_records where id='${cid}'`),/permission denied/);
 await assert.rejects(db.exec(`update admin_client_records set deleted_at=now() where id='${cid}'`),/Protected client deletion fields|row-level security/);
 await assert.rejects(db.query('select sh_admin_client_trash($1,$2,false)',[owner,cid]),/permission denied/);
 await db.exec('reset role;set role service_role');
 await assert.rejects(db.query('select sh_admin_client_trash($1,$2,false)',[other,cid]),/Owner access required/);
 await db.query('select sh_admin_client_contact($1,$2,$3,$4)',[owner,cid,'add-email','extra@example.com']);
 await db.query('select sh_admin_client_edit_email($1,$2,$3,$4)',[owner,cid,'extra@example.com','changed@example.com']);
 assert.equal((await db.query('select email from admin_client_emails')).rows[0].email,'changed@example.com');
 await db.query('select sh_admin_client_trash($1,$2,false)',[owner,cid]);
 await assert.rejects(db.query('insert into admin_client_websites values($1)',[cid]),/Client missing or archived/);
 await db.exec('reset role;set role authenticated');
 assert.equal((await db.query('select * from admin_client_records')).rows.length,0);
 assert.equal((await db.query('select * from admin_client_phones')).rows.length,0);
 await db.exec('reset role;set role service_role');
 await db.query('select sh_admin_client_trash($1,$2,true)',[owner,cid]);
 assert.equal((await db.query('select * from admin_client_websites')).rows.length,1);
 assert.equal((await db.query('select * from admin_client_phones')).rows.length,1);
 assert.equal((await db.query('select * from admin_client_emails')).rows.length,1);
 }finally{await db.close();}
});
test('client delete and restore use the existing verified password, and direct email drafts verify recipients',()=>{
 const vault=read('supabase/functions/admin-secret-vault/index.ts');
 assert.ok(vault.indexOf('matchesMaster(body.masterPassword)')<vault.indexOf('db.rpc("sh_admin_client_trash"'));
 assert.match(read('admin-clients.js'),/draft=1/);
 assert.match(read('communications.js'),/draft'\)===\x271\x27.*advance\(\)/);
 assert.doesNotMatch(read('admin-clients.js'),/from\('admin_client_records'\)\.delete\(/);
 assert.match(read('client-websites.js'),/returnClient/);
});
