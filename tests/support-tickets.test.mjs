import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
test('admin support page searches a code and saves only editable fields',async()=>{
  const nodes=new Map(),calls=[]
  function node(){return {value:'',hidden:false,dataset:{},children:[],textContent:'',listeners:{},classList:{toggle(){}},addEventListener(n,fn){this.listeners[n]=fn},setAttribute(){},removeAttribute(){},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},scrollIntoView(){}}}
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)}
  const row={id:'ticket-id',support_code:'E45AA815',reference:null,source:'reported',error_code:'message_missing',operation:'get',mailbox_email:'kiara@steadyhandsop.com',status:'open',priority:'low',created_at:'2026-12-28T23:00:00Z',updated_at:'2026-12-28T23:00:00Z',admin_note:'Reported from screenshot'}
  const db={from(table){assert.equal(table,'sh_email_support_tickets');let payload,head;const chain={
    select(fields,options){head=options?.head;return chain},order(){return chain},eq(k,v){calls.push([k,v]);return chain},ilike(k,v){calls.push([k,v]);return chain},
    range(){return Promise.resolve({data:[row],count:1,error:null})},update(p){payload=p;calls.push(['update',p]);return chain},maybeSingle(){return Promise.resolve({error:null,data:{...row,...payload}})},then(ok){return Promise.resolve({count:1,error:null}).then(ok)}};return chain}}
  const document={getElementById:get,querySelectorAll:()=>[],createElement:node,hidden:false}
  const window={steadyHandsAdminSession:{user:{id:'admin'}},steadyHandsCRMClient:db,matchMedia:()=>({matches:false}),confirm:()=>true}
  vm.runInNewContext(readFileSync('support-tickets.js','utf8'),{window,document,location:{search:'?code=E45AA815'},URLSearchParams,setInterval:()=>0})
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(calls.some(c=>c[0]==='support_code'&&c[1]==='E45AA815%'))
  assert.equal(get('detail-code').textContent,'E45AA815')
  assert.equal(get('detail-title').textContent,'Email unavailable from provider')
  get('edit-status').value='resolved';get('edit-note').value='Refreshed the mailbox.'
  await get('support-edit').listeners.submit({preventDefault(){}})
  const patch=calls.find(c=>c[0]==='update')[1]
  assert.deepEqual(Object.keys(patch).sort(),['admin_note','priority','status'])
  assert.equal(patch.status,'resolved')
  assert.ok(calls.some(c=>c[0]==='updated_at'&&c[1]===row.updated_at))
})
