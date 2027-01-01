// Marketing integration. The provider credential is stored only in Edge Function secrets.
const PROFILE = 'default';
const FB = '1439095632612436';
const IG = 'steadyhandsop';
const TZ = 'America/Los_Angeles';
const OWNER = 'kiara@steadyhandsop.com';
const ORIGIN = 'https://admin.steadyhandsop.com';
const API = 'https://api.upload-post.com';
const CORS = {'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin','Cache-Control':'no-store'};
const json=(data:any,status=200)=>new Response(JSON.stringify(data),{status,headers:{...CORS,'Content-Type':'application/json'}});
class Fault extends Error {status:number;constructor(message:string,status=400){super(message);this.status=status;}}
const reject=(message:string,status=400):never=>{throw new Fault(message,status)};
const allowed=['facebook','instagram'];
const clean=(s:any)=>typeof s==='string'?s:'';
const iso=(s:any)=>{let value=clean(s);if(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value))value+='Z';return value};
function futureTime(value:any){
  const dt=clean(value);
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(dt))reject('Choose a valid Pacific date and time.');
  const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const base=Date.parse(dt+'Z');
  // Reject daylight-saving gaps and ambiguities instead of silently changing times.
  const matches=[7,8].map(h=>base+h*3600000).filter(t=>fmt.format(new Date(t)).replace(' ','T')===dt);
  if(matches.length!==1)reject('That Pacific time is ambiguous or unavailable. Choose a different time.');
  const t=matches[0];if(t<Date.now()+5*60000||t>Date.now()+365*86400000)reject('Schedule at least five minutes ahead and within one year.');
  return new Date(t).toISOString();
}
async function authenticate(req:Request){
  const authorization=req.headers.get('Authorization')||'';
  if(!/^Bearer [^ ]+$/.test(authorization))reject('Sign in first.',401);
  const url=Deno.env.get('SUPABASE_URL'), service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!service)reject('Server authentication is not configured.',503);
  const auth=await fetch(url+'/auth/v1/user',{headers:{apikey:service,Authorization:authorization},signal:AbortSignal.timeout(10000)});
  if(!auth.ok)reject('Sign in again.',401);
  const user=await auth.json();
  if(!user.id)reject('Sign in again.',401);
  const p=await fetch(url+'/rest/v1/team_permissions?'+new URLSearchParams({select:'role,active',user_id:'eq.'+user.id,limit:'1'}),{headers:{apikey:service,Authorization:'Bearer '+service},signal:AbortSignal.timeout(10000)});
  if(!p.ok)reject('Cannot verify administrative access.',503);
  const [role]=await p.json();
  if(role?.active!==true||String(role.role).toUpperCase()!=='ADMIN')reject('Administrator access required.',403);
  return user;
}
async function upstream(key:string,path:string,options:RequestInit={}){
  const res=await fetch(API+path,{...options,redirect:'error',headers:{'Authorization':'Apikey '+key,...options.headers},signal:AbortSignal.timeout(options.method==='POST'?90000:20000)});
  let data;try{data=await res.json()}catch{reject('Upload-Post returned an unavailable response.',502)}
  if(!res.ok||data?.success===false){
    if(res.status===401||res.status===403)reject('Upload-Post rejected the API credential or permissions. Check the connection.',502);
    if(res.status===404)reject('The scheduled post or account was not found. Refresh before retrying.',404);
    if(res.status===429)reject('Upload-Post rate limit reached. Try again later.',429);
    reject('Upload-Post could not complete the request ('+res.status+'). Check its dashboard before retrying.',502);
  }
  return data;
}
async function profile(key:string){
  const data=await upstream(key,'/api/uploadposts/users');
  const p=(data.profiles||[]).find((row:any)=>row.username===PROFILE);
  if(!p)reject('The API key does not contain the existing default profile.',409);
  const a=p.social_accounts||{};
  if(String(p.facebook_page_id)!==FB||String(a.instagram?.handle||'').replace(/^@/,'').toLowerCase()!==IG)
    reject('This key does not match Steady Hands Operations and @steadyhandsop. No data or posts were changed.',409);
  const account=(network:string,name:string)=>({network,name,connected:!!a[network]&&!a[network].reauth_required,needs_reconnect:!!a[network]?.reauth_required});
  return {raw:p,accounts:[account('facebook',p.facebook_page_name||'Steady Hands Operations'),account('instagram','@'+IG),account('google_business',p.google_business_location_name||'Steady Hands LLC')]};
}
function safeUrl(v:any){try{const u=new URL(v);return u.protocol==='https:'?u.href:null}catch{return null}}
const jobId=(v:any)=>{if(!/^[A-Za-z0-9_-]{1,100}$/.test(clean(v)))reject('Invalid job ID.');return clean(v)};
async function job(key:string,id:string){
  const j=await upstream(key,'/api/uploadposts/schedule/'+jobId(id));
  if(j.profile_username!==PROFILE)reject('This job does not belong to Steady Hands.',403);
  return j;
}
function scheduled(j:any){return {job_id:j.job_id,scheduled_date:iso(j.scheduled_date),post_type:j.post_type,title:j.title||'',caption:j.caption||'',platforms:j.platforms||[],published_platforms:j.published_platforms||[],thumbnail_url:safeUrl(j.thumbnail_url),has_preview:!!j.has_preview,source_filename:j.source_filename||'',platform_content:j.platform_content||{},external_id:j.external_id||null}}
function history(r:any){return {id:r.job_id||r.request_id||r.platform_post_id,platform:r.platform,media_type:r.media_type,upload_timestamp:iso(r.upload_timestamp),success:r.success===true,post_title:r.post_title||r.title||r.post_caption||'',error_message:clean(r.error_message),post_url:safeUrl(r.post_url)}}

async function providerCredential(){
  const fallback=Deno.env.get('UPLOAD_POST_API_KEY')?.trim()||'';
  const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  // The RPC is executable by service_role only; never return its value to clients.
  try{
    const r=await fetch(url+'/rest/v1/rpc/sh_social_provider_key',{method:'POST',headers:{apikey:service||'',Authorization:'Bearer '+service,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw new Error('vault unavailable');
    const v=await r.json();return (typeof v==='string'?v.trim():'')||fallback;
  }catch{return fallback}
}

Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:CORS});
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  if(req.headers.get('Origin')&&req.headers.get('Origin')!==ORIGIN)return json({error:'Origin not allowed.'},403);
  try{
    const user=await authenticate(req);
    const can_write=String(user.email||'').toLowerCase()===OWNER;
    const key=await providerCredential();
    if(!key)return json({configured:false,can_write,message:'Activate the Upload-Post API key from Marketing → Social Media to connect your existing queue.'});
    const multipart=req.headers.get('content-type')?.startsWith('multipart/form-data');
    if(Number(req.headers.get('content-length')||0)>21*1024*1024)reject('Maximum upload is 20 MB.',413);
    const form=multipart?await req.formData():null;
    const b:any=form?{action:form.get('action')}:await req.json();
    const action=b.action;
    if(!['overview','history','detail','reschedule','cancel','schedule'].includes(action))reject('Unsupported action.');
    if(['reschedule','cancel','schedule'].includes(action)&&!can_write)reject('Only the business owner can change the publishing queue.',403);
    const p=await profile(key);
    if(action==='overview'){
      const d=await upstream(key,'/api/uploadposts/schedule?profile_username='+PROFILE);
      return json({configured:true,can_write,accounts:p.accounts,posts:(d.scheduled_posts||[]).filter((j:any)=>j.profile_username===PROFILE).map(scheduled),synced_at:new Date().toISOString()});
    }
    if(action==='history'){
      const page=Math.max(1,Math.min(100,Number(b.page)||1));
      const d=await upstream(key,'/api/uploadposts/history?profile_username='+PROFILE+'&limit=20&page='+page);
      return json({history:(d.history||[]).filter((r:any)=>r.profile_username===PROFILE).map(history),total:Number(d.total||0),page});
    }
    if(action==='detail'){
      const j=await job(key,b.job_id);
      return json({job_id:j.job_id,editable:j.editable===true,media_urls:(j.media_urls||[]).map(safeUrl).filter(Boolean),post_type:j.post_type,form:{title:clean(j.form?.title),description:clean(j.form?.description)}});
    }
    if(action==='cancel'||action==='reschedule'){
      const id=jobId(b.job_id),j=await job(key,id);
      if(j.editable!==true)reject('This post can no longer be changed.',409);
      if((j.platforms||[]).some((v:string)=>!allowed.includes(v)))reject('Only Facebook and Instagram jobs can be managed here.',403);
      if(Date.parse(iso(j.scheduled_date))<Date.now()+5*60000)reject('This post is too close to its publishing time. Check Upload-Post.',409);
      if(action==='cancel'){
        if(b.confirm!==id)reject('Cancellation confirmation is required.');
        await upstream(key,'/api/uploadposts/schedule/'+id,{method:'DELETE'});
        return json({success:true,job_id:id});
      }
      const scheduled_date=futureTime(b.date);
      await upstream(key,'/api/uploadposts/schedule/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({scheduled_date,timezone:TZ})});
      return json({success:true,job_id:id,scheduled_date});
    }
    if(!form)reject('Select a media file.');
    const type=clean(form.get('type')),caption=clean(form.get('caption')).trim();
    if(!['photo','video'].includes(type)||caption.length>2200)reject('Choose photos or a reel and a caption up to 2,200 characters.');
    const platforms=[...new Set(form.getAll('platform').map(String))];
    if(!platforms.length||platforms.some(v=>!allowed.includes(v)||!p.accounts.find(a=>a.network===v)?.connected))reject('Select connected Facebook or Instagram accounts only.');
    const files=form.getAll('media').filter((v):v is File=>v instanceof File&&v.size>0);
    if(!files.length||files.length>(type==='photo'?10:1)||files.reduce((n,f)=>n+f.size,0)>20*1024*1024)reject('Add up to 10 photos or one reel, maximum 20 MB total.');
    if(files.some(f=>!(type==='photo'?['image/jpeg','image/png']:['video/mp4','video/quicktime']).includes(f.type)))reject('Use JPG/PNG photos or MP4/MOV videos.');
    const scheduled_date=futureTime(form.get('date'));
    const idempotency=clean(form.get('idempotency'));
    if(!/^[a-f0-9-]{36}$/.test(idempotency))reject('Missing unique request ID.');
    const media=new FormData();
    media.set('user',PROFILE);media.set('title',caption);media.set('scheduled_date',scheduled_date);media.set('timezone',TZ);
    media.set('external_id','sh-admin-'+idempotency);
    platforms.forEach(v=>media.append('platform[]',v));
    if(platforms.includes('facebook')){media.set('facebook_page_id',FB);media.set('facebook_media_type',type==='video'?'REELS':'POSTS');if(type==='video')media.set('facebook_description',caption);}
    if(type==='video'){media.set('media_type','REELS');media.set('share_to_feed','true');}
    for(const f of files)media.append(type==='photo'?'photos[]':'video',f,f.name);
    const result=await upstream(key,type==='photo'?'/api/upload_photos':'/api/upload',{method:'POST',headers:{'Idempotency-Key':idempotency,'X-Request-Id':idempotency},body:media});
    if(!result.job_id)reject('Request received, but a scheduled job ID was not confirmed. Check the queue before retrying.',502);
    return json({success:true,job_id:result.job_id,scheduled_date});
  }catch(e){return json({error:e instanceof Fault?e.message:'Unable to finish. Check the queue before retrying.'},e instanceof Fault?e.status:502)}
});

