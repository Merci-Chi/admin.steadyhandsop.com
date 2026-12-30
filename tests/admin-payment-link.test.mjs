import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const source=read('supabase/functions/admin-client-payment-link/index.ts').replace(/^import.*\n/,'');
const id='12345678-1234-4234-a234-123456789abc',cid='abcdefab-1234-4234-a234-abcdefabcdef',email='client@example.test',url='https://square.link/u/test',origin='https://admin.steadyhandsop.com';
const body={action:'create',request_id:id,client_id:cid,email,purpose:'Example service',amount_cents:14900};
function mock({role='ADMIN',active=true,verified=true}={}){
 let handler,squareCalls=0,row=null,link=null;const calls=[];
 const db={auth:{getUser:async()=>({data:{user:{id:'actor'}}})},from(table){
 let op='select',obj,filter={};const q={select(){return q},eq(k,v){filter[k]=v;return q},is(){return q},upsert(v){op='upsert';obj=v;return q},update(v){op='update';obj=v;return q},maybeSingle(){return q},single(){return q},then(resolve){
  let data=null;
  if(table==='team_permissions')data={role,active};
  if(table==='admin_client_records')data={id:cid,company_name:'Example'};
  if(table==='square'){if(op==='upsert'){if(!row)row=structuredClone(obj)}else if(op==='update'){if(row?.status===filter.status){row={...row,...obj};data={status:row.status}}}else data=row;}
  if(table==='admin_client_links'){if(op==='upsert'){if(!link)link=structuredClone(obj)}else data=link;}
  resolve({data,error:null});
 }};return q;
 }};
 const ctx={Deno:{env:{get:k=>({SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',SQUARE_ACCESS_TOKEN:'test',SQUARE_LOCATION_ID:'loc'})[k]},serve:f=>handler=f},createClient:()=>db,Response,URL,console,Number,fetch:async(path,opts)=>{
 calls.push([path,JSON.parse(opts.body)]);
 if(path.includes('admin-client-directory'))return Response.json({items:verified?[{source:'client',id:cid,email}]:[]});
 squareCalls++;return Response.json({payment_link:{id:'link-1',order_id:'order-1',url}});
 }};
 vm.runInNewContext(stripTypeScriptTypes(source),ctx);
 const call=(fields={},headers={})=>handler(new Request('https://example.test',{method:'POST',headers:{origin,authorization:'Bearer token','content-type':'application/json',...headers},body:JSON.stringify({...body,...fields})}));
 return {call,calls,get row(){return row},get link(){return link},get squareCalls(){return squareCalls}};
}
test('Verified admin payment request is explicitly linked, pending, and idempotent',async()=>{
 const m=mock();const r=await m.call();assert.equal(r.status,200);assert.equal((await r.json()).url,url);assert.equal(m.row.status,'PENDING');assert.equal(m.row.amount,14900);assert.equal(m.row.original.orderid,'order-1');assert.equal(m.link.client_id,cid);assert.equal(m.calls[1][1].idempotency_key,id);assert.equal(m.calls[1][1].quick_pay.price_money.amount,14900);assert.equal(m.row.userid,undefined);
 assert.equal((await m.call()).status,200);assert.equal(m.squareCalls,1);assert.equal((await m.call({amount_cents:200})).status,409);assert.equal(m.squareCalls,1);
});
test('Unauthorized, invalid amount, and unverified recipient never call Square',async()=>{
 for(const options of [{role:'CLIENT'},{active:false},{verified:false}]){const m=mock(options);assert.ok((await m.call()).status>=400);assert.equal(m.squareCalls,0);assert.equal(m.row,null)}
 const m=mock();assert.equal((await m.call({amount_cents:-1})).status,400);assert.equal((await m.call({}, {origin:'https://other.test'})).status,403);assert.equal(m.squareCalls,0);
});
test('Webhook matches generated requests by exact order, amount and currency; composer cannot test-send generated link',()=>{
 const webhook=read('supabase/functions/square-webhook/index.ts');
 assert.match(webhook,/\.neq\('source','admin_payment_link'\)/);assert.match(webhook,/payment\.order_id === linkedSquare\.original\?\.orderid/);assert.match(webhook,/payment\.amount_money\?\.currency === linkedSquare\.currency/);
 const comm=read('communications.js');assert.match(comm,/if\(test\|\|recips\.length!==1/);assert.match(comm,/delivery='now'/);assert.match(comm,/call\('create',paymentRequest,'admin-client-payment-link'\)/);assert.match(comm,/form\.elements\.button_url\.value=url/);
});
