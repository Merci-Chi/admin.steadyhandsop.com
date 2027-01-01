// Social community integration. The provider credential is stored only in Edge Function secrets.
const PROFILE = 'default';
const FB = '1439095632612436';
const IG = 'steadyhandsop';
const OWNER = 'kiara@steadyhandsop.com';
const ORIGIN = 'https://admin.steadyhandsop.com';
const API = 'https://api.upload-post.com';
const CORS = {'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin','Cache-Control':'no-store'};
const json=(data:any,status=200)=>new Response(JSON.stringify(data),{status,headers:{...CORS,'Content-Type':'application/json'}});
class Fault extends Error {status:number;constructor(message:string,status=400){super(message);this.status=status;}}
const reject=(message:string,status=400):never=>{throw new Fault(message,status)};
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
const platforms=['instagram','facebook'];
const str=(v:any)=>typeof v==='string'?v:'';
const items=(v:any)=>Array.isArray(v)?v:[];
const id=(v:any)=>{const s=str(v);if(!/^[a-zA-Z0-9_\-:.]{1,200}$/.test(s))reject('Invalid identifier.');return s};
const cursor=(v:any)=>{const s=str(v);if(s.length>2000)reject('Invalid cursor.');return s};
function params(platform:string,extra:Record<string,string>={}){
  return '?'+new URLSearchParams({platform,user:PROFILE,...extra}).toString();
}
function socialAccount(p:any,platform:string){
  const a=p?.social_accounts?.[platform];
  const matches=platform==='instagram'?str(a?.handle).replace(/^@/,'').toLowerCase()===IG:String(p?.facebook_page_id)===FB;
  return {platform,name:platform==='instagram'?'@'+IG:'Steady Hands Operations',linked:matches&&!!a&&typeof a==='object',reauth:!!a?.reauth_required,capabilities:items(a?.capabilities).filter(x=>typeof x==='string'),listed:items(p?.platforms).includes(platform)};
}
async function getProfile(key:string){
  const d=await upstream(key,'/api/uploadposts/users');
  const p=items(d.profiles).find((v:any)=>v.username===PROFILE);
  if(!p)reject('The configured API key does not include the existing Steady Hands profile.',409);
  if(p.blocked)reject('The Upload-Post profile is blocked. Check the provider dashboard.',409);
  return p;
}
async function media(key:string,platform:string,after=''){
  const d=await upstream(key,'/api/uploadposts/media'+params(platform,{limit:'25',...(after?{cursor:after}:{})}));
  if(!Array.isArray(d.media))reject('The provider did not return a media list.',502);
  // Facebook posts must belong to the exact pinned Page, not another managed Page.
  const rows=d.media.filter((m:any)=>platform!=='facebook'||String(m.id||'').startsWith(FB+'_'));
  return {rows,pagination:d.pagination||{},filtered:rows.length!==d.media.length};
}
async function verifyPost(key:string,platform:string,postId:string,after=''){
  const list=await media(key,platform,after);
  if(!list.rows.some((m:any)=>String(m.id)===postId))reject('Post not found in the selected account. Refresh its post list.',403);
}
async function comments(key:string,platform:string,postId:string,after=''){
  const d=await upstream(key,'/api/uploadposts/comments'+params(platform,{post_id:postId,limit:'50',...(after?{cursor:after}:{})}));
  if(!Array.isArray(d.comments))reject('The provider did not return comments.',502);
  return {rows:d.comments,pagination:d.pagination||{}};
}
async function inbox(key:string,platform:string,after=''){
  const d=await upstream(key,'/api/uploadposts/dms/conversations'+params(platform,{limit:'20',messages_limit:'25',...(platform==='facebook'?{page_id:FB}:{}),...(after?{cursor:after}:{})}));
  if(!Array.isArray(d.conversations))reject('The provider did not return conversations.',502);
  if(platform==='facebook'&&String(d.page?.id||'')!==FB)reject('Messenger did not return the selected business Page.',409);
  return {rows:d.conversations,pagination:d.pagination||{},skipped:items(d.skipped).length};
}
function recipient(c:any,platform:string){
  const participants=items(c.participants?.data);
  const self=participants.find((p:any)=>p.is_me===true||(platform==='facebook'?String(p.id)===FB:str(p.username).replace(/^@/,'').toLowerCase()===IG));
  if(!self)return null;
  const others=participants.filter((p:any)=>String(p.id)!==String(self.id));
  if(others.length!==1)return null;
  const other=others[0];
  const incoming=items(c.messages?.data).some((m:any)=>String(m.from?.id)===String(other.id)&&Date.parse(m.created_time)>=Date.now()-24*60*60*1000);
  return incoming?String(other.id):null;
}
function message(v:any,max:number){
  const s=str(v).trim();if(!s||s.length>max)reject('Enter a message of 1–'+max+' characters.');return s;
}
Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:CORS});
  if(req.method!=='POST')return json({error:'Method not allowed.'},405);
  if(req.headers.get('Origin')&&req.headers.get('Origin')!==ORIGIN)return json({error:'Origin not allowed.'},403);
  try{
    const user=await authenticate(req);
    const can_write=String(user.email||'').toLowerCase()===OWNER;
    const b=await req.json(), action=str(b?.action);
    if(!['status','media','comments','reply','inbox','send','analytics'].includes(action))reject('Unsupported action.');
    if(['reply','send'].includes(action)&&!can_write)reject('Only the business owner can send replies.',403);
    const key=Deno.env.get('UPLOAD_POST_API_KEY')?.trim();
    if(!key){
      if(action==='status')return json({configured:false,can_write,accounts:[],message:'Add UPLOAD_POST_API_KEY in Supabase Edge Function Secrets.'});
      reject('Connect Upload-Post using the server API key first.',409);
    }
    const p=await getProfile(key);
    if(action==='status'){
      const accounts=await Promise.all(platforms.map(async platform=>{
        const account=socialAccount(p,platform);
        if(!account.linked||account.reauth)return {...account,readable:false};
        try{
          // Confirm the accounts actually respond, not merely that a Page ID is saved.
          const d=await upstream(key,'/api/uploadposts/media'+params(platform,{limit:'1'}));
          const readable=Array.isArray(d.media)&&(platform!=='facebook'||d.media.length===0||d.media.some((m:any)=>String(m.id||'').startsWith(FB+'_')));
          return {...account,readable};
        }catch{return {...account,readable:false}}
      }));
      return json({configured:true,can_write,accounts});
    }
    const platform=str(b.platform);if(!platforms.includes(platform))reject('Choose Instagram or Facebook.');
    const account=socialAccount(p,platform);
    if(!account.linked||account.reauth)reject('Connect or reconnect the selected Steady Hands account in Upload-Post.',409);
    const after=cursor(b.cursor);
    if(action==='media')return json(await media(key,platform,after));
    if(action==='analytics'){
      const d=await upstream(key,'/api/analytics/'+PROFILE+'?platforms='+platform);
      const data=d?.[platform];
      if(!data||typeof data!=='object'||data.error)reject('Insights are unavailable. Check account permissions and the provider dashboard.',502);
      const metrics:Record<string,number>={};
      for(const k of ['followers','reach','views','impressions','profileViews','likes','comments','shares','saves'])if(typeof data[k]==='number'&&Number.isFinite(data[k]))metrics[k]=data[k];
      return json({metrics,days:typeof data.period_days==='number'?data.period_days:null,synced_at:new Date().toISOString()});
    }
    if(action==='inbox'){
      const d=await inbox(key,platform,after);
      return json({...d,rows:d.rows.map((c:any)=>({...c,reply_allowed:can_write&&!!recipient(c,platform)}))});
    }
    if(action==='send'){
      const conversationId=id(b.conversation_id);
      const d=await inbox(key,platform,after);
      const conv=d.rows.find((c:any)=>String(c.id)===conversationId);
      const to=conv&&recipient(conv,platform);
      if(!to)reject('This conversation has no verified incoming message within the last 24 hours. Reply in Meta Business Suite if appropriate.',409);
      if(b.confirm!==conversationId)reject('Confirm the reply.');
      await upstream(key,'/api/uploadposts/dms/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({platform,user:PROFILE,...(platform==='facebook'?{page_id:FB}:{}),recipient_id:to,message:message(b.message,2000)})});
      return json({success:true});
    }
    const postId=id(b.post_id);
    await verifyPost(key,platform,postId,cursor(b.media_cursor));
    if(action==='comments')return json(await comments(key,platform,postId,after));
    const commentId=id(b.comment_id);
    const c=await comments(key,platform,postId,after);
    if(!c.rows.some((r:any)=>String(r.id)===commentId))reject('Comment not found on the selected post. Refresh first.',403);
    if(b.confirm!==commentId)reject('Confirm the reply.');
    await upstream(key,'/api/uploadposts/comments/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({platform,user:PROFILE,comment_id:commentId,message:message(b.message,1000)})});
    return json({success:true});
  }catch(e){return json({error:e instanceof Fault?e.message:'Social service unavailable. Refresh or check Upload-Post.'},e instanceof Fault?e.status:502)}
});

