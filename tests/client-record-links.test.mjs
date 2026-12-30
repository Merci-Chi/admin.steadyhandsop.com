import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('explicit links and agreement Trash enforce verified relationships, ownership and atomic state changes',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
 create table public.team_permissions(user_id uuid,active boolean,role text);
 create table public.admin_vault_owner(singleton boolean,user_id uuid);
 create table public.admin_client_records(id uuid primary key,portal_user_id uuid);
 create table public.admin_client_links(source text,external_id text,client_id uuid);
 create table public.portal_profiles(user_id uuid);
 create table public.portal_agreement_signatures(id uuid primary key,user_id uuid,agreement_title text);
 create table public.portal_project_agreements(id uuid primary key,user_id uuid);
 create table public.agreements(id uuid primary key,userid uuid,crmid uuid,name text);
 create table public.square(id uuid,subscriptionid text,customerid text,userid uuid,crmid uuid,agreementid uuid,portal_agreement_signature_id uuid,portal_agreement_id uuid,portal_project_id uuid,original jsonb,updated timestamptz,created timestamptz);
 create table public.admin_square_customers(customer_id text);
 create table public.payments(id uuid,customerid text,squareid uuid,crmid uuid,sourceid text,original jsonb);
 create table public.resource_orders(id uuid,user_id uuid,square_order_id text,payment_ref text);
 create table public.admin_client_websites(id uuid,client_id uuid);
 `);
 await db.exec(read('sql/admin-client-record-links.sql'));
 await db.exec(read('sql/admin-client-record-link-guards.sql'));
 const owner='10000000-0000-0000-0000-000000000001',ordinary='10000000-0000-0000-0000-000000000002',first='20000000-0000-0000-0000-000000000001',second='20000000-0000-0000-0000-000000000002',a='30000000-0000-0000-0000-000000000001',b='30000000-0000-0000-0000-000000000002';
 await db.exec(`insert into team_permissions values('${owner}',true,'ADMIN'),('${ordinary}',true,'SALES');insert into admin_vault_owner values(true,'${owner}');insert into admin_client_records values('${first}',null),('${second}',null);insert into agreements values('${a}',null,null,'Test one'),('${b}',null,null,'Test two');`);
 const link=(client,actor=owner)=>db.query('select sh_admin_set_record_link($1,$2,$3,$4,false) ctx',[actor,'agreements',a,client]);
 await assert.rejects(link(first,ordinary),/Administrator access required/);
 let r=await link(first);assert.deepEqual(r.rows[0].ctx.client_ids,[first]);
 await assert.rejects(link(second),/conflict/i);
 const trash=(ids,restore=false,actor=owner)=>db.query('select sh_admin_agreement_trash($1,$2::jsonb,$3) n',[actor,JSON.stringify(ids.map(id=>({type:'agreements',id}))),restore]);
 await assert.rejects(trash([a],false,ordinary),/Owner access required/);
 const missing='30000000-0000-0000-0000-000000000099';
 await assert.rejects(trash([a,missing]),/Record not found/);
 assert.equal((await db.query('select count(*)::int n from admin_agreement_trash')).rows[0].n,0);
 assert.equal((await trash([a,b])).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from agreements')).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from admin_agreement_trash where restored_at is null')).rows[0].n,2);
 await assert.rejects(link(first),/Restore this agreement/);
 assert.equal((await trash([a,b],true)).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from admin_client_record_links')).rows[0].n,1);
 const acl=(await db.query("select has_table_privilege('authenticated','public.admin_agreement_trash','INSERT') w,has_function_privilege('authenticated','public.sh_admin_agreement_trash(uuid,jsonb,boolean)','EXECUTE') f")).rows[0];assert.equal(acl.w,false);assert.equal(acl.f,false);
 }finally{await db.close();}
});
test('agreement mutations verify the existing master password on the server and use a recoverable UI',()=>{
 const vault=read('supabase/functions/admin-secret-vault/index.ts'),ui=read('client-record-links.js');
 assert.ok(vault.indexOf('matchesMaster(body.masterPassword)')<vault.indexOf('db.rpc("sh_admin_agreement_trash"'));
 assert.match(vault,/admin_vault_master_attempt/);assert.match(ui,/password\.type='password'/);assert.match(ui,/password\.value=''/);
 assert.match(read('client-documents.html'),/id="owTrashToggle"/);assert.match(read('admin-ops-workspace.js'),/root\.SHClientLinks\.agreementTrash/);
});
