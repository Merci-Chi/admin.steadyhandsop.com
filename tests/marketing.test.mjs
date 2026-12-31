import test from 'node:test';
import assert from 'node:assert/strict';
let handle,envKey='',role='ADMIN',owner='kiara@steadyhandsop.com',wrongPage=false;
let requests=[];
const profile={username:'default',facebook_page_id:'1439095632612436',facebook_page_name:'Steady Hands Operations',social_accounts:{facebook:{},instagram:{handle:'steadyhandsop'},google_business:{}}};
const job={job_id:'testjob',profile_username:'default',editable:true,platforms:['facebook','instagram'],scheduled_date:new Date(Date.now()+30*86400000).toISOString().slice(0,19),post_type:'photo',title:'Test post'};
globalThis.Deno={env:{get:n=>n==='UPLOAD_POST_API_KEY'?envKey:n==='SUPABASE_URL'?'https://example.supabase.co':'mock-service'},serve:fn=>{handle=fn}};
globalThis.fetch=async(url,options={})=>{
 const u=new URL(url);const method=options.method||'GET';requests.push({url:u.href,method,options});
 const r=v=>Response.json(v);
 if(u.hostname==='example.supabase.co'){
  if(u.pathname==='/auth/v1/user')return r({id:'user-id',email:owner});
  if(u.pathname==='/rest/v1/team_permissions')return r([{active:true,role}]);
 }
 if(u.hostname==='api.upload-post.com'){
  if(u.pathname==='/api/uploadposts/users')return r({profiles:[{...profile,facebook_page_id:wrongPage?'wrong':profile.facebook_page_id}]});
  if(u.pathname==='/api/uploadposts/schedule'&&method==='GET')return r({scheduled_posts:[job,{...job,profile_username:'other'}]});
  if(u.pathname==='/api/uploadposts/history')return r({history:[{profile_username:'default',platform:'facebook',success:true,upload_timestamp:'2027-01-01T19:00:00Z'}],total:1});
  if(u.pathname.endsWith('/testjob')&&method==='GET')return r(job);
  if(u.pathname.endsWith('/testjob')&&method==='PATCH')return r({success:true});
  if(u.pathname.endsWith('/testjob')&&method==='DELETE')return r({success:true});
  if(u.pathname==='/api/upload_photos'&&method==='POST')return r({success:true,job_id:'new-job'});
 }
 throw Error('Unexpected mocked request '+url);
};
await import('../supabase/functions/admin-marketing/index.ts');
function call(body,token=true){const headers={Origin:'https://admin.steadyhandsop.com'};if(token)headers.Authorization='Bearer test';if(!(body instanceof FormData))headers['Content-Type']='application/json';return handle(new Request('https://function.test',{method:'POST',headers,body:body instanceof FormData?body:JSON.stringify(body)}))}
function future(){const d=new Date(Date.now()+7*86400000);return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(' ','T')}
test('no session rejected before provider call',async()=>{requests=[];assert.equal((await call({action:'overview'},false)).status,401);assert.equal(requests.length,0)});
test('non-admin rejected',async()=>{role='STAFF';assert.equal((await call({action:'overview'})).status,403);role='ADMIN'});
test('missing secret returns setup state without provider call',async()=>{requests=[];const d=await (await call({action:'overview'})).json();assert.equal(d.configured,false);assert.ok(!requests.some(x=>x.url.includes('upload-post.com')))});
test('verified account queue excludes other profiles and normalizes UTC',async()=>{envKey='mock-key';const d=await (await call({action:'overview'})).json();assert.equal(d.configured,true);assert.equal(d.posts.length,1);assert.equal(d.posts[0].scheduled_date,job.scheduled_date+'Z');assert.equal(d.accounts.length,3)});
test('mismatched profile is rejected',async()=>{wrongPage=true;assert.equal((await call({action:'overview'})).status,409);wrongPage=false});
test('history reads only selected profile',async()=>{const d=await (await call({action:'history',page:1})).json();assert.equal(d.history.length,1);assert.equal(d.history[0].success,true)});
test('non-owner admin cannot write',async()=>{owner='other@example.com';assert.equal((await call({action:'cancel',job_id:'testjob',confirm:'testjob'})).status,403);owner='kiara@steadyhandsop.com'});
test('cancel without explicit confirmation rejected',async()=>{requests=[];assert.equal((await call({action:'cancel',job_id:'testjob'})).status,400);assert.ok(!requests.some(x=>x.method==='DELETE'))});
test('past date cannot schedule; future photos use exact target and idempotency key',async()=>{
 function form(date,p='facebook'){const f=new FormData();f.set('action','schedule');f.set('type','photo');f.set('caption','Mock only');f.set('date',date);f.set('idempotency','aabbccdd-1234-1234-1234-123456789abc');f.append('platform',p);f.append('media',new File(['x'],'test.png',{type:'image/png'}));return f}
 assert.equal((await call(form('2000-01-01T11:00'))).status,400);
 assert.equal((await call(form(future(),'google_business'))).status,400);
 const d=await (await call(form(future()))).json();assert.equal(d.job_id,'new-job');
 const sent=requests.findLast(x=>x.url.endsWith('/api/upload_photos'));
 assert.equal(sent.options.body.get('facebook_page_id'),'1439095632612436');assert.equal(sent.options.body.get('timezone'),'America/Los_Angeles');assert.ok(sent.options.body.get('scheduled_date'));assert.equal(sent.options.headers['Idempotency-Key'],'aabbccdd-1234-1234-1234-123456789abc');
});

test('confirmed reschedule and cancel use the same job, never create a duplicate',async()=>{const res=await call({action:'reschedule',job_id:'testjob',date:future()});assert.equal(res.status,200);const update=requests.findLast(x=>x.method==='PATCH');assert.ok(update.url.endsWith('/testjob'));assert.equal(JSON.parse(update.options.body).timezone,'America/Los_Angeles');assert.equal((await call({action:'cancel',job_id:'testjob',confirm:'testjob'})).status,200);assert.ok(requests.findLast(x=>x.method==='DELETE').url.endsWith('/testjob'))});
