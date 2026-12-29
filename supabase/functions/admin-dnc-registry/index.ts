import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const origin="https://admin.steadyhandsop.com";
const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{headers,status});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method!=="POST")return response({error:"Method not allowed"},405);
 if(req.headers.get("origin")&&req.headers.get("origin")!==origin)return response({error:"Origin not allowed"},403);
 try{
  const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");if(!token)return response({error:"Sign in required"},401);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(token);if(error||!user)return response({error:"Sign in required"},401);
  const p=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();if(p.error||p.data?.role!=="ADMIN"||p.data.active!==true)return response({error:"Active administrator required"},403);
  const b=await req.json().catch(()=>null);if(!b)return response({error:"Invalid request"},400);
  const actor={p_actor:user.id};let result;
  if(b.action==="stats")result=await db.rpc("sh_admin_dnc_stats",actor);
  else if(b.action==="quality")result=await db.rpc("sh_admin_data_quality",actor);
  else if(b.action==="list"||b.action==="export"){
   const status=String(b.status||"all"),source=String(b.source||"all"),query=String(b.query||"").slice(0,24),after=String(b.after||"");
   if(!["all","dnc","unregistered","review"].includes(status)||!["all","crm","callcenter-leads","primary","alternate"].includes(source)||!/^\d{0,10}$/.test(after))return response({error:"Invalid filter"},400);
   const date=(v:unknown)=>typeof v==="string"&&v.length<=30&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
   result=await db.rpc("sh_admin_dnc_list",{...actor,p_status:status,p_query:query,p_source:source,p_from:date(b.from),p_to:date(b.to),p_after:after,p_limit:b.action==="export"?10000:50,p_export:b.action==="export"});
  }else if(b.action==="detail")result=await db.rpc("sh_admin_dnc_detail",{...actor,p_phone:String(b.phone||"").slice(0,30)});
  else if(b.action==="add"){
   if(!b.confirm||String(b.reason||"").trim().length<3)return response({error:"Confirm the number and enter a reason"},400);
   result=await db.rpc("sh_admin_dnc_add",{...actor,p_phone:String(b.phone||"").slice(0,30),p_reason:String(b.reason||"").slice(0,250)});
  }else return response({error:"Unknown action"},400);
  if(result.error){console.error("DNC registry operation failed",result.error.code);return response({error:"Unable to complete this operation. Check inputs or try again."},400);}
  return response({result:result.data});
 }catch(e){console.error("DNC registry request failed",e instanceof Error?e.name:"error");return response({error:"Registry temporarily unavailable"},503);}
});
