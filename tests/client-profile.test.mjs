import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('client deep link uses the real linked website registry and keeps client profile inline',async()=>{
 const data={admin_client_records:[{id:'c1',company_name:'Example',email:'owner@example.com',portal_user_id:'p1',site_status:'live'},{id:'c2',company_name:'Other'}],portal_service_requests:[],portal_agreement_signatures:[],admin_client_websites:[{id:'w1',client_id:'c1',domain_name:'example.com',site_url:'https://example.com',domain_expires_on:'2027-09-09',health_status:'up'},{id:'w2',client_id:'c2',domain_name:'other.com'}]};
 const queries=[];const client={from(table){let rows=data[table]||[];const query={select(){return this},order(){return this},range(a,b){rows=rows.slice(a,b+1);return this},in(k,v){queries.push([table,k,Array.from(v)]);rows=rows.filter(r=>v.includes(r[k]));return this},eq(k,v){queries.push([table,k,v]);rows=rows.filter(r=>r[k]===v);return this},then(resolve){resolve({data:rows,error:null})}};return query;}};
 const nodes=new Map();function node(s){if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',value:'',hidden:false,classList:{toggle(){}},querySelectorAll(){return []},focus(){},setSelectionRange(){}});return nodes.get(s);}
 const events={};const document={querySelector:node,querySelectorAll:()=>[],addEventListener(){},body:{style:{}}};
 const location=new URL('https://admin.steadyhandsop.com/clients.html?client=c1#websites');
 const window={steadyHandsCRMClient:client,addEventListener(k,f){events[k]=f;}};
 vm.runInNewContext(read('admin-clients.js'),{window,document,location,URL,URLSearchParams,Date,Intl,history:{replaceState(){}},navigator:{}});
 window.steadyHandsAdminSession={};events['steadyhands:admin-ready']();for(let i=0;i<40;i++)await Promise.resolve();
 assert.equal(node('#clientDirectory').hidden,true);assert.equal(node('#clientProfile').hidden,false);
 assert.match(node('#clientProfile').innerHTML,/Websites & domains/);
 assert.match(node('#clientProfileBody').innerHTML,/example\.com/);
 assert.doesNotMatch(node('#clientProfileBody').innerHTML,/other\.com/);
 assert.deepEqual(queries,[['admin_client_websites','client_id','c1'],['portal_website_projects','user_id',['p1']],['admin_website_project_links','website_id',['w1']]]);
 assert.equal(data.admin_client_records.length,2);
});
