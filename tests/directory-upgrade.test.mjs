import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const src=load('supabase/functions/admin-client-directory/index.ts');
const sql=load('sql/admin-directory-upgrade.sql');
const ctx={Deno:{serve(handler){ctx.handler=handler},env:{get(){return ''}}},Response,console};
vm.runInNewContext(stripTypeScriptTypes(src.replace(/^import .*?;/,''))+';globalThis.api={scoreAccount,pageUsers,mapRecipient,resolveRecipients,moderate,recipients};',ctx);
const api=ctx.api;
const actor={id:'11111111-1111-4111-8111-111111111111',email:'kiara@steadyhandsop.com',email_confirmed_at:'2020-01-01'};
const id='22222222-2222-4222-8222-222222222222';
const suspect={source:'auth_user',id,email:'someone123456789@example.org',accountCreated:'2020-01-01'};
const preview='55555555-5555-4555-8555-555555555555';
test('risk suggests review only for inactive, unverified accounts, with fail-closed checks',()=>{
 const flagged=api.scoreAccount(suspect,{reason:null});
 assert.equal(flagged.eligible,true);
 assert.equal(flagged.risk,65);
 assert.equal(flagged.reasons.length,3);
 assert.equal(api.scoreAccount(suspect,null).eligible,false);
 assert.equal(api.scoreAccount(suspect,{reason:'Client history'}).eligible,false);
 assert.equal(api.scoreAccount(suspect,{}, {disposition:'legitimate'}).eligible,false);
 for(const field of ['staff','confirmed','disabled','client_id','lastSignIn','portal'])assert.equal(api.scoreAccount({...suspect,[field]:true},{},{disposition:'spam'}).eligible,false,field);
 const protectedUser=api.scoreAccount({...suspect,id:actor.id,confirmed:true},{});
 assert.equal(api.pageUsers([protectedUser,flagged],'all','risk')[0].id,id);
 assert.equal(api.pageUsers([protectedUser,flagged],'review','risk').length,1);
});
test('client recipients use primary and secondary choices once, block suppressed addresses and reject stale recipient IDs',()=>{
 const r=api.mapRecipient({source:'client',id,email:'Main@example.org',emails:['MAIN@example.org','other@example.org','blocked@example.org','invalid']},new Set(['blocked@example.org']));
 assert.equal(r.email,'main@example.org');
 assert.equal(r.emails.join(','),'main@example.org,other@example.org');
 const result=api.resolveRecipients([{source:'client',id,email:'Other@example.org'},{source:'crm',id,email:r.email},{source:'client',id,email:'old@example.org'}],[r]);
 assert.equal(result.items.length,1);assert.equal(result.items[0].email,'other@example.org');
 assert.equal(result.missing.length,2);
});
test('directory and clients load shared range selection and give provider connections a stable mount',()=>{
 for(const file of ['client-directory.html','clients.html','users.html']){
   const html=load(file);assert.match(html,/bulk-selection\.js\?v=20261229-support-workspace-v8/);assert.match(html,file==='clients.html'?/styles\.css\?v=20261229-subscriptions-v1/:/styles\.css\?v=20261230-visual-hubs-v2/);
 }
 assert.match(load('clients.html'),/client-provider-links\.js/);
 for(const file of ['admin-clients.js','client-directory.js']){
   assert.match(load(file),/sh\.composeRecipients/);assert.match(load(file),/email-center\.html\?compose=directory/);
 }
 assert.match(load('admin-clients.js'),/clientLinkedProviders/);
 assert.match(load('admin-clients.js'),/sh:client-profile/);
});
test('server role RPCs protect payment, account, portal and sales identities and only store extra addresses in the directory',()=>{
 for(const table of ['team_permissions','portal_manual_payments','crm','admin_square_customers','admin_client_links','payments','portal_website_projects','portal_agreement_signatures','portal_service_requests','sh_email_mail_access','admin_vault_owner'])assert.ok(sql.includes('public.'+table),table);
 assert.match(sql,/where source='square_customer' and is_primary/);
 assert.match(sql,/insert into public.admin_client_emails\(client_id,email,added_by\) values\(p_client,old_addr,p_actor\)/i);
 assert.doesNotMatch(sql,/(update|delete from) (auth\.users|public\.(square|payments|portal_profiles))\b/i);
 for(const func of ['sh_admin_directory_guard','sh_admin_link_addresses','sh_admin_client_contact'])assert.match(sql,new RegExp('revoke all on function public\\.'+func+'\\(.*?\\) from public,anon,authenticated'));
});
function mock({owner=true,reason=null,current=null,confirmed=false,fail=false}={}){
 let guardReads=0;let consumed=false;
 const log=[];
 const target={...suspect,created_at:suspect.accountCreated};
 const db={from(table){
  let op='read',body;
  const q={select(){return q},order(){return q},eq(){return q},gt(){return q},lt(){return q},delete(){op='delete';return q},insert(value){body=value;op='insert';return q},upsert(value){body=value;op='upsert';return q},
   async range(){return {data:[]}},
   then(resolve){log.push([table,op,body]);return Promise.resolve({error:null}).then(resolve)},
   async single(){log.push([table,op,body]);return {data:{id:preview}}},
   async maybeSingle(){if(consumed)return {data:null};consumed=true;return {data:{subjects:[{id,email:target.email}]}}}
  };return q;
 },rpc:async()=>({data:[{user_id:id,owner_access:owner,reason:guardReads++>0?current:reason}]}),
 auth:{admin:{listUsers:async()=>({data:{users:[target]}}),getUserById:async()=>({data:{user:{...target,email_confirmed_at:confirmed?'now':null}}}),deleteUser:async(uid,soft)=>{log.push(['deleteUser',uid,soft]);return {error:fail?{}:null}}}}};
 return {db,log};
}
const deletion={action:'delete-users',preview,confirm:'DELETE 1'};
test('review only never deletes, owner, explicit confirmation and target checks are mandatory',async()=>{
 const {db,log}=mock();
 const data=await (await api.moderate(db,actor,{action:'preview-delete',ids:[id]})).json();
 assert.equal(data.allowed.length,1);assert.equal(data.preview,preview);
 assert.equal((await api.moderate(db,{...actor,email:'other@example.org'},deletion)).status,403);
 assert.equal((await api.moderate(db,actor,{...deletion,preview:''})).status,400);
 assert.equal((await api.moderate(db,actor,{...deletion,confirm:'yes'})).status,409);
 assert.equal(log.some(r=>r[0]==='deleteUser'),false);
 for(const flag of [{owner:false},{reason:'Confirmed'},{current:'Account linked'},{confirmed:true}]){
   const h=mock(flag);await api.moderate(h.db,actor,deletion);
   assert.ok(!h.log.some(r=>r[0]==='deleteUser'));
 }
});
test('only a fresh owner preview reaches mocked soft deletion, once, and writes an audit entry',async()=>{
 const h=mock();
 const result=await (await api.moderate(h.db,actor,deletion)).json();
 assert.equal(result.deleted,1);assert.equal(result.failed,0);
 assert.equal((await api.moderate(h.db,actor,deletion)).status,409);
 assert.deepEqual(h.log.filter(r=>r[0]==='deleteUser'),[['deleteUser',id,true]]);
 assert.ok(h.log.some(r=>r[0]==='admin_directory_audit'&&r[2]?.action==='deleted'));
 const failed=mock({fail:true});const failure=await (await api.moderate(failed.db,actor,deletion)).json();
 assert.equal(failure.failed,1);assert.equal(failure.deleted,0);
 assert.ok(!failed.log.some(r=>r[0]==='admin_directory_reviews'&&r[1]==='upsert'));
});
test('unknown origins and anonymous requests never reach data operations',async()=>{
 for(const [headers,status] of [[{origin:'https://invalid.example'},403],[{},401]]){
  assert.equal((await ctx.handler(new Request('https://function.invalid/',{method:'POST',headers}))).status,status);
 }
});
test('directory rows select a range, toggle individuals and preserve other pages for compose',async()=>{
 const nodes=new Map(),calls=[];
 const elem=id=>{
  if(!nodes.has(id))nodes.set(id,{disabled:false,checked:id==='directoryStaff',value:'',dataset:{},classList:{toggle(){}},querySelectorAll:()=>[],setAttribute(){},showModal(){this.open=true},close(){this.open=false;this.onclose?.();}});
  return nodes.get(id);
 };
 const rows=Array.from({length:106},(_,i)=>({...suspect,id:'r'+i,email:'sample'+i+'@example.org',eligible:i!==4,protectedReason:i===4?'Confirmed':'',risk:40,reasons:['Never signed in']}));
 const events={},handoff={};
 const win={
   addEventListener(k,f){events[k]=f},steadyHandsWorkspaceHost:{navigateFrom(w,path){handoff.path=path}},
   steadyHandsCRMClient:{functions:{async invoke(name,{body:b}){
    calls.push(b);
    if(b.action==='list')return {data:{items:rows.slice(b.offset,b.offset+100),owner:true,total:rows.length,more:b.offset===0}};
    if(b.action==='preview-delete')return {data:{preview,allowed:rows.filter(r=>r.eligible&&b.ids.includes(r.id)),blocked:rows.filter(r=>!r.eligible&&b.ids.includes(r.id))}};
    throw Error('Unsupported action in UI test');
   }}}
 };
 const doc={documentElement:{dataset:{adminPage:'users'}},getElementById:elem,querySelectorAll:()=>[],addEventListener(){}};
 const context=vm.createContext({window:win,document:doc,location:{search:''},URLSearchParams,sessionStorage:{setItem(k,v){handoff[k]=JSON.parse(v)}}});
 vm.runInContext(load('bulk-selection.js'),context);vm.runInContext(load('client-directory.js'),context);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 await events['steadyhands:admin-ready']();await flush();
 assert.equal(calls[0].source,'users');assert.equal(elem('directoryCount').textContent,'1–100 of 106');
 const click=(idx,opts={})=>elem('directoryRows').onclick({...opts,target:{closest(s){return s==='button,a'?null:{dataset:{directoryKey:'auth_user:r'+idx}}}}});
 click(1);click(6,{shiftKey:true});click(2,{ctrlKey:true});click(3,{metaKey:true});
 assert.equal(elem('directorySelected').textContent,'4 selected');
 await elem('directoryDelete').onclick();await flush();
 assert.match(elem('directoryConfirmation').innerHTML,/3 eligible · 1 protected or unavailable/);
 assert.match(elem('directoryConfirmation').innerHTML,/DELETE 3/);
 elem('directoryTyped').value='DELETE 4';elem('directoryTyped').oninput();assert.equal(elem('directoryApply').disabled,true);
 elem('directoryTyped').value='DELETE 3';elem('directoryTyped').oninput();assert.equal(elem('directoryApply').disabled,false);
 elem('directoryCancel').onclick();assert.equal(calls.length,2);
 elem('directoryNext').onclick();await flush();
 assert.equal(calls.at(-1).offset,100);assert.equal(elem('directoryCount').textContent,'101–106 of 106');
 elem('directoryPage').onclick({currentTarget:{checked:true}});elem('directoryEmail').onclick();
 assert.equal(handoff.path,'email-center.html?compose=directory');
 assert.equal(handoff['sh.composeRecipients'].length,10);
 elem('directoryClear').onclick();assert.equal(elem('directoryActions').hidden,true);
});
test('recipient picker limits sales to listed active associates and returns only explicitly linked addresses',async()=>{
 const authRows=[actor,suspect,{id:'admin',email:'admin@example.org'},{id:'disabled',email:'disabled@example.org'},{id:'hidden',email:'hidden@example.org'}];
 const links=[{client_id:'clientA',email:'linked@example.org'}];
 const tables={
  team_permissions:[{user_id:actor.id,role:'ADMIN',listed:true,active:true},{user_id:id,role:'SALES',listed:true,active:true},{user_id:'disabled',role:'SALES',active:false},{user_id:'hidden',role:'SALES',listed:false,active:true}],
  admin_client_records:[{id:'clientA',company_name:'Example',email:'main@example.org'},{id:'clientB',company_name:'Missing'},{id:'archived',company_name:'Archived',email:'archived@example.org',deleted_at:'2026-12-29'}],
  admin_client_emails:[{client_id:'clientA',email:'secondary@example.org'}],
  admin_square_customers:[{customer_id:'square1',email:'square@example.org'},{customer_id:'square2',email:'other@example.org'}],
  crm:[{id,company:'Example lead',email:'lead@example.org'}]
 };
 const query=rows=>({order(){return this},is(k,v){rows=rows.filter(r=>(r[k]??null)===v);return this},not(){return this},eq(){return this},select(){return this},range(a,b){return {data:rows.slice(a,b+1)}}});
 const db={from:table=>query(tables[table]||[]),rpc:()=>query(links),auth:{admin:{listUsers:async()=>({data:{users:authRows}})}}};
 const lookup=async(source,more={})=>(await api.recipients(db,actor.id,{action:'recipients',source,...more},r=>({...r,client_id:r.id==='square1'?'clientA':null}))).json();
 const sales=await lookup('sales');assert.equal(sales.items.length,1);assert.equal(sales.items[0].id,id);
 const clients=await lookup('clients');assert.equal(clients.items[0].emails.join(','),'main@example.org,secondary@example.org,linked@example.org');
 assert.equal(clients.items[1].email,'');
 assert.equal((await lookup('clients',{hasEmail:true})).items.length,1);
 const unlinked=await lookup('unlinked');assert.equal(unlinked.items.length,1);assert.equal(unlinked.items[0].id,'square2');
 const leads=await lookup('leads');assert.equal(leads.items[0].email,'lead@example.org');
 const all=await lookup('all');assert.equal(all.items.length,8);
 tables.admin_directory_reviews=[{user_id:id,email:suspect.email,disposition:'spam'}];
 assert.equal((await lookup('sales')).items.length,0);
});
test('client integrations render linked addresses and both Square customers without changing original email or billing ownership',async()=>{
 const data={
  admin_client_records:[{id:'c1',company_name:'Example',email:'primary@example.org',site_status:'live'}],
  admin_client_emails:[{client_id:'c1',email:'second@example.org'},{client_id:'c2',email:'other-client@example.org'}],
  admin_client_links:[{client_id:'c1',source:'square_customer',external_id:'sq1',is_primary:true},{client_id:'c1',source:'square_customer',external_id:'sq2',is_primary:false}]
 };
 const calls=[],events={},mounts=[],nodes=new Map();
 function node(id){
  if(!nodes.has(id))nodes.set(id,{hidden:false,innerHTML:'',textContent:'',value:'',classList:{toggle(){}},querySelectorAll:()=>[]});
  return nodes.get(id);
 }
 const doc={querySelector:node,querySelectorAll:()=>[],addEventListener(){},body:{style:{}}};
 const client={
  from(table){const rows=data[table]||[];return {select(){return this},order(){return this},range(a,b){return {data:rows.slice(a,b+1)}}}},
  functions:{async invoke(name,{body:b}){
   calls.push(b);assert.equal(name,'admin-client-directory');assert.equal(b.id,'c1');
   return {data:{items:[{source:'square_customer',external_id:'sq2',email:'linked@example.org'}]}};
  }}
 };
 const win={steadyHandsCRMClient:client,addEventListener(k,f){events[k]=f},dispatchEvent(event){mounts.push(event)}};
 const context=vm.createContext({window:win,document:doc,location:new URL('https://admin.example.org/clients.html?client=c1#integrations'),URL,URLSearchParams,history:{replaceState(){}},CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail;}}});
 vm.runInContext(load('bulk-selection.js'),context);vm.runInContext(load('admin-clients.js'),context);
 await events['steadyhands:admin-ready']();await new Promise(resolve=>setImmediate(resolve));
 const result=node('#clientProfileBody').innerHTML;
 assert.match(result,/primary@example\.org/);assert.match(result,/second@example\.org/);assert.match(result,/linked@example\.org/);
 assert.doesNotMatch(result,/other-client@example\.org/);
 assert.match(result,/data-contact-action="primary-square" data-address="sq2"/);
 assert.doesNotMatch(result,/data-contact-action="primary-square" data-address="sq1"/);
 assert.match(result,/data-contact-action="primary-email" data-address="second@example\.org"/);
 assert.match(result,/data-contact-action="add-email" data-address="linked@example\.org"/);
 assert.equal(mounts.at(-1).type,'sh:client-profile');assert.equal(mounts.at(-1).detail.clientId,'c1');
 assert.equal(calls.length,1);assert.equal(calls[0].action,'profile-addresses');
});
