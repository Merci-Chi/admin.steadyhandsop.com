import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const admin='10000000-0000-0000-0000-000000000001',sales='10000000-0000-0000-0000-000000000002',client='20000000-0000-0000-0000-000000000001',other='20000000-0000-0000-0000-000000000002',lead='30000000-0000-0000-0000-000000000001',lead2='30000000-0000-0000-0000-000000000002',one='40000000-0000-0000-0000-000000000001',two='40000000-0000-0000-0000-000000000002',missing='40000000-0000-0000-0000-000000000099';
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(read('admin-pipeline.js'),ctx);const core=ctx.window.SHPipeline;
test('pipeline shows no inferred client links and distinguishes historical, linked and conflict states',()=>{
 const clients=new Map([[client,{id:client,contact_name:'Example'}]]);
 const r={id:one,owner_kind:'inactive',lead_id:lead,context:{client_ids:[]}};
 assert.equal(core.relationship(r,clients).kind,'unlinked');assert.equal(core.inTab(r,'active'),false);assert.equal(core.inTab(r,'inactive'),true);
 r.context.client_ids=[client];assert.equal(core.relationship(r,clients).id,client);
 r.context.client_ids=[client,other];assert.equal(core.relationship(r,clients).kind,'conflict');
 r.context.client_ids=[other];assert.equal(core.relationship(r,clients).kind,'unavailable');
 r.context.trashed=true;assert.equal(core.inTab(r,'trash'),true);assert.equal(core.inTab(r,'all'),false);
 assert.equal(core.blocked({...r,lead_stage:'Do Not Call'}),true);assert.equal(core.blocked({...r,lead_id:null}),true);
});
test('pipeline RPC links actual CRM identities atomically, keeps source history, scopes clients, and rejects unauthorized actors',async()=>{
 const db=new PGlite();try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema crm_dnc_private;create table crm_dnc_private.suppressed_phones(phone text primary key);create function crm_dnc_private.normalize_phone(text) returns text language sql as 'select $1';
 create schema auth;create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''test.actor'',true),'''')::uuid';
 create table team_permissions(user_id uuid primary key,active boolean,role text,listed boolean);
 create table callcenter_profiles(user_id uuid primary key,display_name text,email text,disabled_at timestamptz);
 create table admin_client_records(id uuid primary key,portal_user_id uuid,company_name text,contact_name text,email text,deleted_at timestamptz);
 create table admin_client_links(source text,external_id text,client_id uuid,primary key(source,external_id));
 create table admin_client_record_links(record_type text,record_id text,client_id uuid, primary key(record_type,record_id));
 create table admin_agreement_trash(record_type text,record_id uuid,restored_at timestamptz);
 create table crm(id uuid primary key,userid uuid,company text,name text,email text,phone text,stage text,outcome text,do_not_call boolean,admin_archived boolean,assigned_user_id uuid,assigned text,liveurl text,website text,altphone text);
 create table sh_pipeline_records(id uuid primary key,crm_id text,salesperson_user_id uuid,company_name text,stage text,follow_up_category text,follow_up_at timestamptz,notes text,updated_at timestamptz);
 create table square(id uuid,subscriptionid text,customerid text,userid uuid,crmid uuid,agreementid uuid,portal_agreement_signature_id uuid,portal_agreement_id uuid,portal_project_id uuid,original jsonb,updated timestamptz,created timestamptz);
 create table admin_square_customers(customer_id text);create table payments(id uuid,customerid text,squareid uuid,crmid uuid,sourceid text,original jsonb);
 create table resource_orders(id uuid,user_id uuid,square_order_id text,payment_ref text);
 create function sh_admin_attach_client(p_actor uuid,p_client uuid,p_source text,p_external text,p_fields jsonb,p_related jsonb) returns uuid language plpgsql set search_path='public' as $$
 begin if not exists(select 1 from admin_client_records where id=p_client and deleted_at is null) then raise exception 'Client not found';end if;
 insert into admin_client_links values(p_source,p_external,p_client) on conflict(source,external_id) do nothing;
 if not exists(select 1 from admin_client_links where source=p_source and external_id=p_external and client_id=p_client) then raise exception 'Identity conflict';end if;return p_client;end;$$;
 insert into team_permissions values('${admin}',true,'ADMIN',true),('${sales}',true,'SALES',true);
 insert into admin_client_records values('${client}',null,'Example',null,null,null),('${other}',null,'Second',null,null,null);
 insert into crm values('${lead}',null,'First prospect','A',null,null,'notstarted','',false,false,null,'',null,null,null),('${lead2}',null,'Second prospect','B',null,null,'notstarted','',false,false,null,'',null,null,null);
 insert into sh_pipeline_records values('${one}','${lead}','${sales}','First','called',null,null,'',now()),('${two}','${lead2}',null,'Second','called',null,null,'',now());
 `);
 await db.exec('alter table sh_pipeline_records add column phone text');
 await db.exec(read('sql/admin-sales-pipeline.sql'));
 const link=(ids,target=client,actor=admin)=>db.query('select sh_admin_pipeline_link($1,$2::uuid[],$3) id',[actor,ids,target]);
 const page=(target=null)=>db.query('select sh_admin_pipeline_page($1,$2,null,200) result',[admin,target]);
 assert.equal((await page()).rows[0].result.items.length,2);
 await assert.rejects(link([one],client,sales),/Administrator access/);
 await assert.rejects(link([one,missing]),/missing its CRM lead/);
 assert.equal((await db.query('select count(*)::int n from admin_client_links')).rows[0].n,0);
 assert.equal((await link([one,two])).rows[0].id,client);
 assert.equal((await page(client)).rows[0].result.items.length,2);
 assert.equal((await page(other)).rows[0].result.items.length,0);
 await db.exec(`insert into square(id,crmid,customerid) values('${missing}','${lead}','verified-square'); insert into admin_client_links values('square_customer','verified-square','${other}');`);
 assert.equal((await page(client)).rows[0].result.items.length,1);
 await assert.rejects(link([one]),/Conflicting verified/);
 await db.exec("delete from admin_client_links where source='square_customer';delete from square;");

 await assert.rejects(link([one],other),/another client/);
 let res=await db.query('select sh_admin_record_context($1,$2,$3) ctx',[admin,'crm',lead]);assert.deepEqual(res.rows[0].ctx.client_ids,[client]);
 const archive=(ids,restore=false,actor=admin)=>db.query('select sh_admin_pipeline_archive($1,$2::uuid[],$3) n',[actor,ids,restore]);
 await assert.rejects(archive([one],false,sales),/Administrator access/);
 await assert.rejects(archive([one,missing]),/no longer exists/);
 assert.equal((await db.query('select count(*)::int n from admin_pipeline_trash')).rows[0].n,0);
 assert.equal((await archive([one,two])).rows[0].n,2);
 assert.ok((await page()).rows[0].result.items.every(x=>x.context.trashed));
 await assert.rejects(link([one]),/Restore archived/);
 assert.equal((await archive([one,two],true)).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from sh_pipeline_records')).rows[0].n,2);
 assert.equal((await db.query('select count(*)::int n from admin_client_links')).rows[0].n,2);
 const edit=(expected,stage='follow_up')=>db.query('select sh_admin_pipeline_edit($1,$2,$3,$4,$5,$6,$7,$8) id',[one,expected,stage,'Interested',null,'Edited',sales,true]);
 const expected=(await db.query('select updated_at from sh_pipeline_records where id=$1',[one])).rows[0].updated_at;
 await assert.rejects(edit(expected),/Administrator access/);
 await db.query("select set_config('test.actor',$1,false)",[admin]);
 assert.equal((await edit(expected)).rows[0].id,one);
 assert.equal((await db.query('select assigned_user_id from crm where id=$1',[lead])).rows[0].assigned_user_id,sales);
 await db.query('update crm set do_not_call=true where id=$1',[lead]);
 await assert.rejects(edit(expected,'called'),/suppressed or archived/);

 assert.equal((await db.query("select has_function_privilege('authenticated','sh_admin_pipeline_link(uuid,uuid[],uuid)','execute') allowed")).rows[0].allowed,false);
 assert.equal((await db.query("select has_table_privilege('authenticated','admin_pipeline_trash','insert') allowed")).rows[0].allowed,false);
 }finally{await db.close();}
});
test('client profile, follow-up and pipeline use shared verified relationships and selection',()=>{
 assert.match(read('clients.html'),/admin-pipeline\.js\?v=/);assert.match(read('admin-clients.js'),/profileRecords\(c.id/);
 assert.match(read('client-record-links.js'),/sh_pipeline_records:'pipeline'/);
 assert.match(read('admin-ops-workspace.js'),/pipelineTrashed.has/);
 assert.match(read('pipeline.html'),/bulk-selection\.js/);assert.match(read('pipeline.html'),/id="sp-detail".*hidden/);
 assert.match(read('supabase/functions/admin-sales-pipeline/index.ts'),/auth.getUser\(token\)/);
});
