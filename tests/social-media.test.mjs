import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
let handle,key='test-key',role='ADMIN',owner='kiara@steadyhandsop.com',wrongPage=false,oldMessage=false,vaultKey=null;
let calls=[];
const FB='1439095632612436',post=FB+'_1234',conv='t_1';
const profile={username:'default',facebook_page_id:FB,social_accounts:{facebook:{display_name:'Kiara'},instagram:{handle:'steadyhandsop'}},platforms:['instagram']};
const mockFetch=async(url,options={})=>{
 const u=new URL(url),method=options.method||'GET';calls.push({u,method,body:options.body});
 if(u.hostname==='example.supabase.co'){
   if(u.pathname==='/auth/v1/user')return Response.json({id:'test',email:owner});
   if(u.pathname==='/rest/v1/team_permissions')return Response.json([{active:true,role}]);
   if(u.pathname==='/rest/v1/rpc/sh_social_provider_key')return Response.json(vaultKey);
   if(u.pathname==='/rest/v1/rpc/sh_social_set_provider_key'){vaultKey=JSON.parse(options.body).p_key;return new Response(null,{status:204})}
 }
 if(u.pathname==='/api/uploadposts/users')return Response.json({profiles:[{...profile,facebook_page_id:wrongPage?'wrong':FB}]});
 if(u.pathname==='/api/uploadposts/media')return Response.json({media:[{id:post},{id:'another_123'}]});
 if(u.pathname==='/api/uploadposts/comments')return Response.json({comments:[{id:'12345'}]});
 if(u.pathname==='/api/uploadposts/comments/create'||u.pathname==='/api/uploadposts/dms/send')return Response.json({success:true});
 if(u.pathname==='/api/uploadposts/dms/conversations')return Response.json({page:{id:FB},conversations:[{id:conv,participants:{data:[{id:FB,is_me:true},{id:'12345'}]},messages:{data:[{from:{id:'12345'},created_time:new Date(Date.now()-(oldMessage?48:1)*3600000).toISOString()}]}}]});
 if(u.pathname==='/api/analytics/default')return Response.json({facebook:{followers:11,reach:0}});
 throw Error('unexpected request '+u);
};
const sandbox={Deno:{env:{get:n=>n==='UPLOAD_POST_API_KEY'?key:n==='SUPABASE_URL'?'https://example.supabase.co':'test-service'},serve:fn=>{handle=fn}},fetch:mockFetch,Response,Request,URL,URLSearchParams,AbortSignal,Date,console};
vm.runInNewContext(stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/admin-social/index.ts',import.meta.url),'utf8'),{mode:'transform'}),sandbox);
const call=(b,token=true)=>handle(new Request('https://function.test',{method:'POST',headers:{Origin:'https://admin.steadyhandsop.com',...(token?{Authorization:'Bearer test'}:{}),'Content-Type':'application/json'},body:JSON.stringify(b)}));
test('authentication and active ADMIN required',async()=>{calls=[];assert.equal((await call({action:'status'},false)).status,401);assert.equal(calls.length,0);role='STAFF';assert.equal((await call({action:'status'})).status,403);role='ADMIN'});
test('missing credential returns setup, not false connection',async()=>{key='';assert.equal((await (await call({action:'status'})).json()).configured,false);key='test-key'});
test('accounts independently identify exact profile and selected page',async()=>{const d=await (await call({action:'status'})).json();assert.equal(d.accounts[0].linked,true);assert.equal(d.accounts[1].linked,true);assert.equal(d.accounts[1].listed,false);assert.equal(d.accounts[0].readable,true);assert.equal(d.accounts[1].readable,true);wrongPage=true;assert.equal((await call({action:'media',platform:'facebook'})).status,409);wrongPage=false});
test('Facebook media excludes another Page',async()=>{const d=await (await call({action:'media',platform:'facebook'})).json();assert.deepEqual(d.rows,[{id:post}]);assert.equal(d.filtered,true)});
test('comments cannot be fetched for another Page',async()=>{assert.equal((await call({action:'comments',platform:'facebook',post_id:'another_123'})).status,403)});
test('reply requires owner, owned post, actual comment and explicit confirmation',async()=>{const b={action:'reply',platform:'facebook',post_id:post,comment_id:'12345',message:'Mock reply'};owner='staff@example.com';assert.equal((await call({...b,confirm:'12345'})).status,403);owner='kiara@steadyhandsop.com';assert.equal((await call(b)).status,400);assert.equal((await call({...b,confirm:'12345'})).status,200);const payload=JSON.parse(calls.findLast(x=>x.u.pathname.endsWith('/comments/create')).body);assert.equal(payload.user,'default');assert.equal(payload.comment_id,'12345')});
test('message sending is limited to verified recent incoming conversations',async()=>{const b={action:'send',platform:'facebook',conversation_id:conv,confirm:conv,message:'Mock reply'};oldMessage=true;assert.equal((await call(b)).status,409);oldMessage=false;assert.equal((await call(b)).status,200);const payload=JSON.parse(calls.findLast(x=>x.u.pathname.endsWith('/dms/send')).body);assert.equal(payload.recipient_id,'12345');assert.equal(payload.page_id,FB)});
test('analytics preserves a true zero without inventing missing values',async()=>{const d=await (await call({action:'analytics',platform:'facebook'})).json();assert.deepEqual(d.metrics,{followers:11,reach:0})});
test('setup is owner-only and validates both pinned accounts before writing the vault',async()=>{
 const b={action:'configure',api_key:'mock-new-key'};vaultKey=null;owner='staff@example.com';calls=[];
 assert.equal((await call(b)).status,403);assert.equal(vaultKey,null);owner='kiara@steadyhandsop.com';
 wrongPage=true;assert.equal((await call(b)).status,409);assert.equal(vaultKey,null);wrongPage=false;
 const res=await call(b);assert.equal(res.status,200);const d=await res.json();assert.equal(d.configured,true);assert.equal(vaultKey,'mock-new-key');assert(!JSON.stringify(d).includes('mock-new-key'));
 key='';const status=await (await call({action:'status'})).json();assert.equal(status.configured,true);vaultKey=null;key='test-key';
});
test('follow and unsupported endpoints are rejected',async()=>{assert.equal((await call({action:'follow',platform:'instagram'})).status,400)});

