import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
function harness(search=''){
 const nodes=new Map(),events={},log=[];
 function node(id){
  if(!nodes.has(id)){
   const n={id,innerHTML:'',textContent:'',dataset:{},hidden:false,disabled:false,isConnected:true,value:'',attrs:{},events:{},classList:{toggle(k,v){n.attrs[k]=v}},setAttribute(k,v){n.attrs[k]=v},addEventListener(k,f){n.events[k]=f},focus(){},replaceChildren(){n.innerHTML=''},querySelector(s){return node(s)},append(){}};
   nodes.set(id,n);
  }
  return nodes.get(id);
 }
 const permissions=[
  {user_id:'a',role:'SALES',active:true,listed:true,sales_enabled:false},
  {user_id:'b',role:'USER',active:true,listed:true,sales_enabled:false},
  {user_id:'c',role:'ADMIN',active:true,listed:true,sales_enabled:true},
  {user_id:'d',role:'SALES',active:false,listed:true,sales_enabled:false},
  {user_id:'e',role:'SALES',active:true,listed:false,sales_enabled:false},
  {user_id:'f',role:'ADMIN',active:true,listed:true,sales_enabled:false},
 ];
 const profiles=['a','b','c','d','e','f','g'].map(id=>({user_id:id,display_name:'Person '+id.toUpperCase(),email:id+'@example.com',last_call_at:null}));
 const data={team_permissions:permissions,callcenter_profiles:profiles,outreach_associates:[{user_id:'a',current_basis:'hourly'}],callcenter_call_activity:[{user_id:'a',duration_seconds:75,created_at:'2026-12-28T12:00:00Z'}],callcenter_commissions:[],callcenter_phone_assignments:[]};
 const client={from(table){const q={table,rows:data[table]||[],select(){return q},or(expr){log.push(['or',table,expr]);q.rows=q.rows.filter(r=>r.role==='SALES'||r.sales_enabled===true);return q},in(k,ids){log.push(['in',table,ids]);q.rows=q.rows.filter(r=>ids.includes(r[k]));return q},eq(k,v){log.push(['eq',table,k,v]);q.rows=q.rows.filter(r=>r[k]===v);return q},order(){return q},async range(a,b){log.push(['range',table,a,b]);return {data:q.rows.slice(a,b+1)}},async maybeSingle(){return {data:q.rows[0]||null}}};return q}};
 const w={steadyHandsCRMClient:client,SalesAssociateData:{summary:u=>'<span>Calls: '+u.call_count+'</span>'},addEventListener(k,f){events[k]=f},dispatchEvent(e){log.push(['event',e.type,e.detail?.userId])}};
 const document={getElementById:node,createElement:()=>node('created')};
 const ctx={window:w,document,location:{search},URLSearchParams,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},confirm:()=>false,prompt:()=>null};
 vm.runInNewContext(read('admin-users.js'),ctx);
 return {node,events,log,settle:()=>new Promise(r=>setImmediate(r)),async ready(){w.steadyHandsAdminSession={};await events['steadyhands:admin-ready']();await new Promise(r=>setImmediate(r));}};
}
test('directory waits for verified admin ready, reads only explicit listed sales users, keeps disabled and dual-role sales tags',async()=>{
 const h=harness();assert.equal(h.log.length,0);await h.ready();
 const html=h.node('adminUserList').innerHTML;
 assert.match(html,/Person A/);assert.match(html,/Person C/);assert.match(html,/Person D/);
 assert.doesNotMatch(html,/Person [BEFG]/);
 assert.match(html,/Hourly/);assert.match(html,/Disabled/);
 assert.equal(h.log.some(x=>x[0]==='range'&&x[1]==='callcenter_call_activity'),false);
 assert.deepEqual(Array.from(h.log.find(x=>x[0]==='in'&&x[1]==='callcenter_profiles')[2]),['a','c','d']);
});
test('directory clicks open inline selected profile and back restores search and filter',async()=>{
 const h=harness();await h.ready();
 h.node('adminUserSearch').events.input({target:{value:'Person A'}});
 h.node('adminUserFilters').events.change({target:{value:'active'}});
 h.node('adminUserList').events.click({target:{closest:s=>s==='[data-id]'?{dataset:{id:'a'}}:null}});
 await h.settle();
 assert.equal(h.node('adminAssociateLayout').attrs['is-split'],true);
 assert.equal(h.node('adminUserSummary').hidden,true);
 assert.match(h.node('adminUserDrawer').innerHTML,/Person A/);
 assert.match(h.node('adminUserDrawer').innerHTML,/Account management/);
 assert.equal(h.log.find(x=>x[0]==='eq'&&x[1]==='callcenter_call_activity')[3],'a');
 h.node('adminBackToDirectory').events.click();
 assert.equal(h.node('adminAssociateLayout').attrs['is-split'],false);
 assert.match(h.node('adminUserList').innerHTML,/Person A/);
 assert.doesNotMatch(h.node('adminUserList').innerHTML,/Person C|Person D/);
});
test('direct link cannot open non-sales login and directory state never reloads',async()=>{
 const h=harness('?user=b');await h.ready();
 assert.equal(h.node('adminUserDrawer').hidden,true);
 assert.match(h.node('adminDirectoryNotice').textContent,/not a listed sales associate/);
 assert.doesNotMatch(read('admin-users.js'),/location\.reload/);
 assert.match(read('admin.html'),/id="adminAssociateLayout"[\s\S]*id="adminUserDrawer"/);
 assert.doesNotMatch(read('admin.html'),/adminUserDrawerOverlay/);
});
test('associate tools bind async actions to the selected detail DOM and preserve existing protected account functions',()=>{
 const tools=read('admin-salespeople-tools.js');
 assert.match(tools,/const field=id=>wrap\.querySelector/);
 assert.match(tools,/user_id:userId/);
 assert.match(tools,/admin-salesperson-accounts/);
 assert.match(tools,/steadyhands:associate-directory-refresh/);
 assert.match(read('admin-users.js'),/admin-remove-associate/);
});
