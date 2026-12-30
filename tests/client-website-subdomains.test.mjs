import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Database migration links only unambiguous existing child hosts, guards suffix and preserves one registration',async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon; create role authenticated; create role service_role; create table public.admin_client_records(id uuid primary key);");
 const schema=read('sql/admin-client-website-monitor.sql').split('alter table public.admin_client_websites enable row level security;')[0];
 await db.exec(schema+'commit;');
 const client='00000000-0000-0000-0000-000000000001',root='00000000-0000-0000-0000-000000000002',legacy='00000000-0000-0000-0000-000000000003',other='00000000-0000-0000-0000-000000000004';
 await db.query('insert into admin_client_records values ($1)',[client]);
 await db.query("insert into admin_client_websites(id,client_id,company_name,site_url,domain_name,domain_expires_on) values ($1,$2,'Root','https://example.com/','example.com','2027-12-19'),($3,$2,'Admin','https://admin.example.com/','admin.example.com',null),($4,$2,'Separate record','https://fr.example.com/','fr.example.com','2027-04-01')",[root,client,legacy,other]);
 await db.exec(read('sql/admin-client-website-subdomains.sql'));
 const rows=(await db.query('select id,parent_website_id,domain_expires_on from admin_client_websites')).rows;
 assert.equal(rows.find(r=>r.id===legacy).parent_website_id,root);assert.equal(rows.find(r=>r.id===other).parent_website_id,null);
 const insert=(host,domain=host,expiry=null,parent=root)=>db.query("insert into admin_client_websites(client_id,company_name,site_url,domain_name,parent_website_id,domain_expires_on) values ($1,'Test',$2,$3,$4,$5)",[client,'https://'+host+'/',domain,parent,expiry]);
 await insert('email.example.com');
 await assert.rejects(insert('evil.example.org'),/selected main domain/);
 await assert.rejects(insert('example.com'),/selected main domain/);
 await assert.rejects(insert('email.example.com'),/already tracked|duplicate key/);
 await assert.rejects(insert('fake.example.com','fake.example.com','2027-12-19'),/Registration details/);
 await assert.rejects(insert('nested.admin.example.com','nested.admin.example.com',null,legacy),/tracked main domain/);
 await assert.rejects(db.query("update admin_client_websites set domain_name='other.com' where id=$1",[root]),/has subdomains/);
 assert.equal((await db.query('select count(*)::int as n from admin_client_websites where parent_website_id=$1 and domain_expires_on is null',[root])).rows[0].n,2);
 }finally{await db.close();}
});
