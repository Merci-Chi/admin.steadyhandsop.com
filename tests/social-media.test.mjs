import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
let handle,key='test-key',role='ADMIN',owner='kiara@steadyhandsop.com',wrongPage=false,oldMessage=false,vaultKey=null,metaToken='',metaWrongIG=false,metaPageMode='ok';
let calls=[];
const FB='1439095632612436',post=FB+'_1234',conv='t_1';
const pageToken='mock-meta-page-token-readonly';
const profile={username:'default',facebook_page_id:FB,social_accounts:{facebook:{display_name:'Kiara'},instagram:{handle:'steadyhandsop'}},platforms:['instagram']};
const mockFetch=async(url,options={})=>{
 const u=new URL(url),method=options.method||'GET';calls.push({u,method,body:options.body,authorization:options.headers?.Authorization});
 if(u.hostname==='example.supabase.co'){
   if(u.pathname==='/auth/v1/user')return Response.json({id:'test',email:owner});
   if(u.pathname==='/rest/v1/team_permissions')return Response.json([{active:true,role}]);
   if(u.pathname==='/rest/v1/rpc/sh_social_provider_key')return Response.json(vaultKey);
   if(u.pathname==='/rest/v1/rpc/sh_social_set_provider_key'){vaultKey=JSON.parse(options.body).p_key;return new Response(null,{status:204})}
 }
 if(u.hostname==='graph.facebook.com'){
   const usesPageToken=u.pathname==='/v27.0/'+FB+'/posts'||u.pathname==='/v27.0/me';
   assert.equal(options.headers.Authorization,'Bearer '+(usesPageToken?pageToken:metaToken));
   assert.equal(method,'GET');
   assert.equal(u.searchParams.has('access_token'),false);
   const f=u.searchParams.get('fields')||'';
   if(u.pathname==='/v27.0/me/accounts'){
     assert.equal(f,'id,name,tasks,access_token');
     return Response.json({data:metaPageMode==='missing'?[{id:'other',name:'Another Page',tasks:['ANALYZE'],access_token:'other-page-token'}]:[{id:FB,name:'Steady Hands Operations',tasks:metaPageMode==='broad'?['ANALYZE','CREATE_CONTENT']:metaPageMode==='no-tasks'?[]:['ANALYZE'],access_token:metaPageMode==='no-token'?'':pageToken}]});
   }
   if(u.pathname==='/v27.0/me')return Response.json({id:metaPageMode==='wrong-identity'?'other':FB,name:'Steady Hands Operations'});
   if(u.pathname==='/v27.0/'+FB&&f.includes('instagram_business_account'))return Response.json({id:FB,name:'Steady Hands Operations',instagram_business_account:{id:'17841421941184601',username:metaWrongIG?'different':'steadyhandsop'}});
   if(u.pathname==='/v27.0/'+FB+'/posts')return Response.json({data:[{id:post,message:'Page post'},{id:'different_123'}],paging:{next:'https://graph.facebook.com/v27.0/ignored',cursors:{after:'next'}}});
   if(u.pathname==='/v27.0/17841421941184601/media')return Response.json({data:[{id:'178999',caption:'Instagram post',like_count:0}]});
   if(u.pathname==='/v27.0/17841421941184601')return Response.json({id:'17841421941184601',username:'steadyhandsop',followers_count:0,media_count:4});
   if(u.pathname==='/v27.0/'+FB)return Response.json({id:FB,followers_count:1,fan_count:0});
 }
 if(u.pathname==='/api/uploadposts/users')return Response.json({profiles:[{...profile,facebook_page_id:wrongPage?'wrong':FB}]});
 if(u.pathname==='/api/uploadposts/media')return Response.json({media:[{id:post},{id:'another_123'}]});
 if(u.pathname==='/api/uploadposts/comments')return Response.json({comments:[{id:'12345'}]});
 if(u.pathname==='/api/uploadposts/comments/create'||u.pathname==='/api/uploadposts/dms/send')return Response.json({success:true});
 if(u.pathname==='/api/uploadposts/dms/conversations')return Response.json({page:{id:FB},conversations:[{id:conv,participants:{data:[{id:FB,is_me:true},{id:'12345'}]},messages:{data:[{from:{id:'12345'},created_time:new Date(Date.now()-(oldMessage?48:1)*3600000).toISOString()}]}}]});
 if(u.pathname==='/api/analytics/default')return Response.json({facebook:{followers:11,reach:0}});
 throw Error('unexpected request '+u);
};
const sandbox={Deno:{env:{get:n=>n==='META_SOCIAL_ACCESS_TOKEN'?metaToken:n==='UPLOAD_POST_API_KEY'?key:n==='SUPABASE_URL'?'https://example.supabase.co':'test-service'},serve:fn=>{handle=fn}},fetch:mockFetch,Response,Request,URL,URLSearchParams,AbortSignal,Date,console};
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


test('direct Meta checks pinned accounts without leaking the access token',async()=>{
 metaToken='mock-meta-test';const d=await (await call({action:'status'})).json();
 assert.equal(d.provider,'meta');assert.equal(d.read_only,true);assert.equal(d.accounts.length,2);assert(d.accounts.every(a=>a.readable));assert(!JSON.stringify(d).includes(metaToken));
 metaWrongIG=true;const bad=await (await call({action:'status'})).json();assert.equal(bad.configured,false);assert.equal((await call({action:'media',platform:'instagram'})).status,409);metaWrongIG=false;metaToken='';
});
test('direct Meta returns only scoped posts and real metrics; writes stay blocked',async()=>{
 metaToken='mock-meta-test';const d=await (await call({action:'media',platform:'facebook'})).json();assert.equal(d.rows.length,1);assert.equal(d.rows[0].id,post);assert.equal(d.pagination.next_cursor,'next');
 const a=await (await call({action:'analytics',platform:'instagram'})).json();assert.deepEqual(a.metrics,{followers:0,posts:4});assert.equal(a.snapshot,true);
 for(const action of ['comments','inbox','reply','send'])assert.equal((await call({action,platform:'instagram'})).status,403);
 metaToken='';
});
test('Facebook post read derives and uses the exact Insights-only Page credential, never returning it',async()=>{
 metaToken='mock-meta-test';calls=[];
 const response=await call({action:'media',platform:'facebook'}),body=await response.text();
 assert.equal(response.status,200);assert(!body.includes(pageToken));assert(!body.includes(metaToken));
 assert(calls.some(x=>x.u.pathname.endsWith('/me/accounts')&&x.authorization==='Bearer '+metaToken));
 assert(calls.some(x=>x.u.pathname.endsWith('/me')&&x.authorization==='Bearer '+pageToken));
 assert(calls.some(x=>x.u.pathname.endsWith('/posts')&&x.authorization==='Bearer '+pageToken));
 calls=[];await call({action:'media',platform:'instagram'});assert(!calls.some(x=>x.u.pathname.endsWith('/me/accounts')));
 metaToken='';
});
test('a missing, broader, unverified or wrong-Page credential is never used for Facebook posts',async()=>{
 metaToken='mock-meta-test';
 for(const mode of ['missing','broad','no-tasks','no-token','wrong-identity']){
   metaPageMode=mode;calls=[];
   const response=await call({action:'media',platform:'facebook'}),body=await response.text();
   assert.notEqual(response.status,200);assert(!body.includes(pageToken));assert(!body.includes(metaToken));
   assert(!calls.some(x=>x.u.pathname.endsWith('/posts')));
   if(mode!=='wrong-identity')assert(!calls.some(x=>x.authorization==='Bearer '+pageToken));
   const status=await (await call({action:'status'})).json();
   assert.equal(status.configured,true);assert.equal(status.accounts.find(a=>a.platform==='instagram').readable,true);assert.equal(status.accounts.find(a=>a.platform==='facebook').readable,false);
 }
 metaPageMode='ok';metaToken='';
});
