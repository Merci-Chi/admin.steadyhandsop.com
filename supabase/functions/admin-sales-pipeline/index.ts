import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const cors={"Access-Control-Allow-Origin":"https://admin.steadyhandsop.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Content-Type":"application/json","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const valid=(v:unknown)=>typeof v==="string"&&uuid.test(v);
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return reply({error:"Sign in required"},401);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await db.auth.getUser(token);
  if(authError||!user)return reply({error:"Sign in required"},401);
  const {data:permission,error:permError}=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();
  if(permError||permission?.role!=="ADMIN"||permission.active!==true)return reply({error:"Administrator access required"},403);
  const b=await req.json();
  const args={p_actor:user.id};
  let result;
  if(b.action==="page"){
   if(b.clientId!=null&&!valid(b.clientId)||b.after!=null&&!valid(b.after))return reply({error:"Invalid record scope"},400);
   result=await db.rpc("sh_admin_pipeline_page",{...args,p_client:b.clientId||null,p_after:b.after||null,p_limit:200});
  }else if(b.action==="link"||b.action==="trash"||b.action==="restore"){
   if(!Array.isArray(b.ids)||b.ids.length<1||b.ids.length>100||!b.ids.every(valid)||new Set(b.ids).size!==b.ids.length)return reply({error:"Select 1–100 distinct records"},400);
   if(b.action==="link"){
    if(b.clientId!=null&&!valid(b.clientId))return reply({error:"Invalid client"},400);
    result=await db.rpc("sh_admin_pipeline_link",{...args,p_ids:b.ids,p_client:b.clientId||null});
   }else result=await db.rpc("sh_admin_pipeline_archive",{...args,p_ids:b.ids,p_restore:b.action==="restore"});
  }else return reply({error:"Unknown action"},400);
  if(result.error)return reply({error:result.error.code==="P0001"?result.error.message:"Pipeline operation could not be confirmed. Refresh and retry."},409);
  return reply(b.action==="page"?result.data:b.action==="link"?{clientId:result.data}:{count:result.data});
 }catch{return reply({error:"Pipeline service unavailable"},503);}
});
