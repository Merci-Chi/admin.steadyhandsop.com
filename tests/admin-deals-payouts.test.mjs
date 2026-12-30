import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const admin=id(1),sales=id(2),client=id(3),other=id(4),lead=id(5),pay=id(6),wrong=id(7),bonus=id(8);
test('shared deals UI preserves unknown values and rejects ambiguous client associations',()=>{
 const ctx={};vm.runInNewContext(read('admin-deals.js'),ctx);const core=ctx.SHDeals;
 assert.equal(core.amountInput('25.30'),2530);assert.equal(core.amountInput(''),null);assert.throws(()=>core.amountInput('-1'));
 assert.equal(core.money(null),'Not set');assert.equal(core.relationship({context:{client_ids:[client,other]}},new Map()).kind,'conflict');assert.equal(core.trashed({parent_deleted_at:'x'}),true);
 for(const page of ['deals.html','payouts.html']){assert.match(read(page),/admin-deals\.js/);assert.match(read(page),/dp-list/);}
 assert.match(read('admin-clients.js'),/SHDeals\?\.profileRecords/);
});
test('deal RPCs enforce same-client paid source, one attribution, archive, referrals, owner purge and service-only writes',async()=>{
 const db=new PGlite();try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;create schema private;
 create table team_permissions(user_id uuid primary key,active boolean,role text,listed boolean);
 create table callcenter_profiles(user_id uuid primary key,display_name text,email text,disabled_at timestamptz);
 create table admin_client_records(id uuid primary key,portal_user_id uuid,company_name text,contact_name text,email text,deleted_at timestamptz);
 create table admin_client_links(source text,external_id text,client_id uuid,primary key(source,external_id));
 create table admin_client_record_links(record_type text,record_id text,client_id uuid,primary key(record_type,record_id));
 create table admin_agreement_trash(record_type text,record_id uuid,restored_at timestamptz);
 create table admin_pipeline_trash(pipeline_id uuid,restored_at timestamptz);
 create table crm(id uuid primary key,userid uuid,company text,name text,email text,stage text,relationship text);
 create table square(id uuid,subscriptionid text,customerid text,userid uuid,crmid uuid,agreementid uuid,portal_agreement_signature_id uuid,portal_agreement_id uuid,portal_project_id uuid,original jsonb,updated timestamptz,created timestamptz);
 create table admin_square_customers(customer_id text);
 create table payments(id uuid primary key,customerid text,squareid uuid,crmid uuid,sourceid text,original jsonb,amount bigint,currency text,status text,paid timestamptz,created timestamptz,source text);
 create table portal_manual_payments(id uuid primary key,user_id uuid,amount bigint,currency text,paid_at timestamptz);
 create table resource_orders(id uuid,user_id uuid,square_order_id text,payment_ref text);
 create table callcenter_commissions(id uuid primary key default gen_random_uuid(),user_id uuid,crm_id uuid,client_name text,sale_amount_cents bigint,commission_amount_cents bigint,status text,source text default 'crm',source_payment_id uuid,pending_at timestamptz,completed_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now(),unique(crm_id,user_id));
 create table callcenter_referral_bonuses(id uuid primary key,commission_id uuid references callcenter_commissions,referrer_user_id uuid,referred_user_id uuid,amount_cents integer,status text,created_at timestamptz default now(),completed_at timestamptz);
 create table admin_vault_owner(singleton boolean,user_id uuid);
 create function private.callcenter_resolve_sales_user(crm) returns uuid language sql as 'select ''${sales}''::uuid';
 create function public.sh_admin_set_record_link(uuid,text,text,uuid,boolean) returns uuid language plpgsql set search_path='public' as $$begin insert into admin_client_record_links values($2,$3,$4) on conflict do nothing; if not exists(select 1 from admin_client_record_links where record_type=$2 and record_id=$3 and client_id=$4) then raise exception 'Conflict';end if;return $4;end;$$;
 insert into team_permissions values('${admin}',true,'ADMIN',true),('${sales}',true,'SALES',true);
 insert into callcenter_profiles values('${sales}','Associate','sales@example.test',null);
 insert into admin_client_records values('${client}',null,'Example',null,null,null),('${other}',null,'Second',null,null,null);
 insert into crm values('${lead}',null,'Example','A',null,'complete','client');
 insert into admin_client_links values('crm','${lead}','${client}');
 insert into payments(id,crmid,amount,currency,status,paid) values('${pay}','${lead}',10000,'USD','COMPLETED',now()),('${wrong}',null,10000,'USD','COMPLETED',now());
 insert into admin_client_record_links values('payments','${wrong}','${other}');
 insert into admin_vault_owner values(true,'${admin}');
 `);
 await db.exec(read('sql/admin-deals-payouts.sql'));
 const scalar=async(sql,args=[]) => (await db.query(sql,args)).rows[0]?.v;
 const save=(a=admin,c=client,l=lead,p=pay,status='pending',r=null,expected=null)=>scalar('select sh_admin_deal_save($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) v',[a,r,expected,c,sales,l,p?'payments':null,p,9000,2000,status]);
 const opts=await scalar('select sh_admin_deal_options($1,$2) v',[admin,client]);assert.equal(opts.leads.length,1);assert.equal(opts.payments.length,1);
 await assert.rejects(save(sales),/Administrator/);await assert.rejects(save(admin,client,lead,wrong),/Link the payment/);await assert.rejects(save(admin,client,lead,null),/verified payment/);
 const deal=await save();assert.ok(deal);await assert.rejects(save(),/already has a deal/);
 const page=await scalar('select sh_admin_deal_page($1,$2,$3,null,200) v',[admin,'deal',client]);assert.equal(page.items.length,1);assert.equal(Number(page.items[0].sale_amount_cents),10000);assert.equal(page.items[0].payment.id,pay);
 assert.equal((await scalar('select sh_admin_deal_page($1,$2,$3,null,200) v',[admin,'deal',other])).items.length,0);
 await assert.rejects(scalar('select sh_admin_deal_link($1,$2::uuid[],$3) v',[admin,[deal],other]),/Conflicting/);
 await db.query('insert into callcenter_referral_bonuses(id,commission_id,referrer_user_id,referred_user_id,amount_cents,status) values($1,$2,$3,$3,5000,\'pending\')',[bonus,deal,sales]);
 assert.equal((await scalar('select sh_admin_deal_page($1,$2,$3,null,200) v',[admin,'referral',client])).items.length,1);
 await assert.rejects(save(admin,client,lead,pay,'complete',deal,page.items[0].updated_at),/financial history/);
 await assert.rejects(scalar('select sh_admin_referral_save($1,$2,$3,$4,$5,$6) v',[admin,bonus,'complete',2000,'pending',5000]),/valid referral/);
 await scalar('select sh_admin_referral_save($1,$2,$3,$4,$5,$6) v',[admin,bonus,'complete',5000,'pending',5000]);
 await scalar('select sh_admin_deal_archive($1,$2,$3::uuid[],false) v',[admin,'deal',[deal]]);
 assert.ok((await scalar('select sh_admin_deal_page($1,$2,$3,null,200) v',[admin,'referral',client])).items[0].parent_deleted_at);
 await assert.rejects(scalar('select sh_admin_deal_purge($1,$2) v',[admin,deal]),/isolated unpaid/);
 await scalar('select sh_admin_deal_archive($1,$2,$3::uuid[],true) v',[admin,'deal',[deal]]);
 const draft=await save(admin,client,null,null,'waiting_client_payment');await scalar('select sh_admin_deal_archive($1,$2,$3::uuid[],false) v',[admin,'deal',[draft]]);assert.equal(await scalar('select sh_admin_deal_purge($1,$2) v',[admin,draft]),1);
 assert.equal(await scalar("select has_table_privilege('authenticated','callcenter_commissions','UPDATE') v"),false);
 assert.equal(await scalar("select has_function_privilege('authenticated','sh_admin_deal_link(uuid,uuid[],uuid)','EXECUTE') v"),false);
 }finally{await db.close();}
});
