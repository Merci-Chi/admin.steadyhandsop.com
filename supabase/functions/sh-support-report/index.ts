import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4'
const sites:Record<string,string> = {
 'https://steadyhandsop.com':'website','https://www.steadyhandsop.com':'website',
 'https://admin.steadyhandsop.com':'admin','https://email.steadyhandsop.com':'email',
 'https://portal.steadyhandsop.com':'portal','https://outreach.steadyhandsop.com':'outreach',
 'https://team.steadyhandsop.com':'team','https://onboard.steadyhandsop.com':'onboarding',
 'https://training.steadyhandsop.com':'training','https://demo.steadyhandsop.com':'demo',
 'https://checkout.steadyhandsop.com':'checkout'
}
const operations = new Set(['page','sign_in','form','payment','email','other'])
const errors = new Set(['app_reported','app_runtime','app_request'])
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||''
 const app=Object.hasOwn(sites,origin)?sites[origin]:null
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',
   ...(app?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'}:{})}
 const reply=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers})
 if(!app)return reply(403,{error:'Unsupported site'})
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers})
 if(req.method!=='POST')return reply(405,{error:'Method not allowed'})
 try{
  const declared=Number(req.headers.get('content-length')||0)
  if(declared>1024)return reply(413,{error:'Report too large'})
  // Read a bounded body without retaining arbitrary browser content.
  const reader=req.body?.getReader()
  if(!reader)return reply(400,{error:'Invalid report'})
  let length=0;const chunks:Uint8Array[]=[]
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>1024){await reader.cancel();return reply(413,{error:'Report too large'})}chunks.push(value)}
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  let body;try{body=JSON.parse(new TextDecoder().decode(bytes))}catch{return reply(400,{error:'Invalid report'})}
  if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).some(k=>!['operation','error','manual'].includes(k))||
     !operations.has(body.operation)||!errors.has(body.error)||typeof body.manual!=='boolean'||body.manual!==(body.error==='app_reported'))return reply(400,{error:'Invalid report'})
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if(!url||!key)return reply(503,{error:'Support unavailable'})
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
  const token=req.headers.get('authorization')
  let user:string|null=null
  if(token){
   if(!/^Bearer [^\s]+$/i.test(token))return reply(401,{error:'Invalid session'})
   const {data,error}=await db.auth.getUser(token.slice(7))
   if(error||!data?.user||data.user.is_anonymous)return reply(401,{error:'Invalid session'})
   user=data.user.id
  }
  if(!user&&!body.manual)return reply(401,{error:'Sign in required for automatic reporting'})
  // Even unsigned visitor reports cannot send arbitrary text or identify a user.
  const {data,error}=await db.rpc('sh_record_site_support',{p_app:app,p_operation:body.operation,p_error:body.error,p_user:user,p_manual:body.manual})
  if(error)return reply(503,{error:'Support unavailable'})
  if(!data?.ok)return reply(data?.reason==='rate_limited'?429:400,{error:data?.reason==='rate_limited'?'Too many reports. Please try later.':'Invalid report'})
  return reply(200,{support_code:data.support_code})
 }catch{return reply(503,{error:'Support unavailable'})}
})
