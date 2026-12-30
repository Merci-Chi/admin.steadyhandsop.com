import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const load=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const records=[
 {source:'square_record',id:'local',email:'one@example.test'},
 {source:'square_customer',id:'customer1',name:'Example Person',company:'Example Business',email:'two@example.test',phone:'123'},
 {source:'square_customer',id:'customer2',name:'Example Person',email:'one@example.test',phone:'123'}
];
async function setup({rows=records,related={},clients=[{id:'existing',company_name:'Existing Business',email:'owner@example.test'}],failAt=0,search=''}={}){
 const nodes=new Map(),calls=[],events={},handoff={};
 const current=rows.map(r=>({...r}));
 const elem=id=>{
  if(!nodes.has(id))nodes.set(id,{disabled:false,checked:false,value:'',dataset:{},classList:{toggle(){}},querySelectorAll:()=>[],setAttribute(){},showModal(){this.open=true},close(){this.open=false;this.onclose?.();}});
  return nodes.get(id);
 };
 const win={
  addEventListener(k,f){events[k]=f},
  steadyHandsWorkspaceHost:{navigateFrom(w,path){handoff.path=path}},
  steadyHandsCRMClient:{
   from(){return {select(){return this},order(){return this},range(a,b){return {data:clients.slice(a,b+1)}}}},
   functions:{async invoke(name,{body:b}){
    calls.push({...b});
    if(b.action==='list')return {data:{items:current,owner:true,total:current.length,syncedAt:new Date().toISOString()}};
    const row=current.find(r=>r.id===b.id&&r.source===b.source);
    if(b.action==='review')return {data:{candidate:{...row},related:related[b.id]||[],suggestions:[]}};
    if(b.action==='attach'){
     if(failAt===calls.filter(x=>x.action==='attach').length)return {data:{error:'Link denied'}};
     row.client_id=b.clientId||'new-client';
     return {data:{clientId:row.client_id}};
    }
    throw Error('Unexpected action '+b.action);
   }}
  }
 };
 const doc={documentElement:{dataset:{adminPage:'client-directory'}},getElementById:elem,querySelectorAll:()=>[],addEventListener(){}};
 const ctx=vm.createContext({window:win,document:doc,location:{search},URLSearchParams});
 vm.runInContext(load('bulk-selection.js'),ctx);vm.runInContext(load('client-directory.js'),ctx);
 await events['steadyhands:admin-ready']();
 elem('directoryPage').onclick({currentTarget:{checked:true}});
 assert.equal(elem('directorySelected').textContent,rows.length+' selected');
 assert.equal(elem('directoryLinkSelected').disabled,false);
 const open=()=>elem('directoryLinkSelected').onclick();
 const choose=value=>{elem('directoryBulkTarget').value=value;elem('directoryBulkTarget').onchange();};
 const submit=()=>elem('directoryBulkForm').onsubmit({preventDefault(){}});
 return {elem,calls,handoff,current,open,choose,submit,attaches:()=>calls.filter(b=>b.action==='attach')};
}
test('both directory pages include a cache-busted bulk link action',()=>{
 for(const path of ['client-directory.html','users.html']){
  assert.match(load(path),/id="directoryLinkSelected"/);
  assert.match(load(path),/client-directory\.js\?v=20261229-directory-bulk-link-v1/);
 }
});
test('one reviewed group creates one profile using the strongest source, then attaches the remaining records',async()=>{
 const h=await setup();
 await h.open();
 assert.match(h.elem('directoryConfirmTitle').textContent,/Link 3 selected/);
 assert.match(h.elem('directoryConfirmation').innerHTML,/Example Business/);
 assert.equal(h.attaches().length,0);
 assert.equal(h.elem('directoryBulkApply').disabled,true);
 h.choose('__new');
 assert.equal(h.elem('directoryBulkPrimary').value,'square_customer:customer1');
 assert.equal(h.elem('directoryBulkCompany').value,'Example Business');
 await h.submit();
 assert.deepEqual(h.attaches().map(b=>[b.id,b.clientId,b.company]),[
  ['customer1',null,'Example Business'],['local','new-client',''],['customer2','new-client','']
 ]);
 assert.equal(h.handoff.path,'clients.html?client=new-client');
 assert.equal(h.current[2].email,'one@example.test');
 assert.equal(h.elem('directoryActions').hidden,true);
});
test('an existing linked source fixes the destination and no new profile is created',async()=>{
 const h=await setup({rows:records.map((r,i)=>i===0?{...r,client_id:'existing'}:r)});
 await h.open();assert.equal(h.elem('directoryBulkTarget').value,'existing');
 assert.equal(h.elem('directoryBulkApply').disabled,false);
 await h.submit();
 assert.equal(h.attaches().length,3);assert.ok(h.attaches().every(r=>r.clientId==='existing'));
});
test('conflicting related IDs cannot be linked or overwritten',async()=>{
 const h=await setup({rows:records.map((r,i)=>i===0?{...r,client_id:'existing'}:r),related:{customer1:[{source:'crm',external_id:'other',client_id:'another'}]}});
 await h.open();assert.match(h.elem('directoryConfirmation').innerHTML,/different or unavailable client profiles/);
 assert.equal(h.attaches().length,0);assert.equal(h.elem('directoryBulkForm').onsubmit,undefined);
});
test('changed data after review blocks all writes',async()=>{
 const h=await setup();
 await h.open();h.choose('existing');
 h.current[2].client_id='different';
 await h.submit();assert.equal(h.attaches().length,0);
 assert.match(h.elem('directoryBulkFeedback').textContent,/No writes were attempted.*changed during review/);
});
test('partial failure stops writes and reports confirmed count with existing target',async()=>{
 const h=await setup({failAt:2});
 await h.open();h.choose('__new');await h.submit();
 assert.equal(h.attaches().length,2);assert.equal(h.attaches()[1].clientId,'new-client');
 assert.match(h.elem('directoryBulkFeedback').textContent,/1 of 3 confirmed/);
 assert.match(h.elem('directoryBulkResult').innerHTML,/client=new-client/);
 assert.equal(h.handoff.path,undefined);assert.equal(h.elem('directoryBulkApply').disabled,true);
 assert.equal(h.elem('directoryCancel').disabled,false);
 h.elem('directoryCancel').onclick();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.calls.at(-1).action,'list');
});
test('a selected team account requires explicit confirmation',async()=>{
 const h=await setup({rows:[...records,{source:'auth_user',id:'staff',email:'staff@example.test',staff:true}]});
 await h.open();h.choose('existing');assert.equal(h.elem('directoryBulkApply').disabled,true);
 h.elem('directoryBulkStaff').checked=true;h.elem('directoryBulkStaff').onchange();assert.equal(h.elem('directoryBulkApply').disabled,false);
 await h.submit();assert.ok(h.attaches().find(b=>b.id==='staff').confirmStaff);
 assert.ok(h.attaches().filter(b=>b.id!=='staff').every(b=>!b.confirmStaff));
});
