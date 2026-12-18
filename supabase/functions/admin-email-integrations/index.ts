import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const ORIGIN="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Pragma":"no-cache","Vary":"Origin","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const env=(key:string)=>Deno.env.get(key)||"";
Deno.serve(async req=>{
 if(req.headers.get("origin")!==ORIGIN)return json({error:"Origin not allowed."},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 try{
  const auth=req.headers.get("authorization")||"";
  if(!/^Bearer\s+\S+$/i.test(auth))return json({error:"Sign in required."},401);
  const db=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await db.auth.getUser(auth.replace(/^Bearer\s+/i,""));
  if(authError||!user)return json({error:"Sign in required."},401);
  const {data:permission,error:permissionError}=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();
  if(permissionError||permission?.active!==true||permission.role!=="ADMIN")return json({error:"Active administrator access required."},403);
  const raw=await req.text();if(raw.length>2048)return json({error:"Request too large."},413);
  const body=JSON.parse(raw);const offset=Number(body?.offset??0);
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return json({error:"Invalid page."},400);
  if(body.action==="agreements"){
    const {data,error}=await db.from("portal_integration_acceptances")
      .select("id,user_id,project_id,choice,version,disclosure,accepted_at,connected_at,disconnected_at")
      .order("accepted_at",{ascending:false}).order("id").range(offset,offset+50);
    if(error)return json({error:"Unable to load agreement history. Check the consent setup."},503);
    const rows=(data||[]).slice(0,50);
    const names=new Map<string,string>();
    if(rows.length){
      const lookup=await db.from("portal_website_projects").select("id,display_name").in("id",[...new Set(rows.map(r=>r.project_id))]);
      if(lookup.error)return json({error:"Unable to load business profiles."},503);
      for(const p of lookup.data||[])names.set(p.id,p.display_name);
    }
    return json({action:"agreements",rows:rows.map(r=>({...r,profile_name:names.get(r.project_id)||"Business profile"})),more:(data||[]).length>50});
  }
  // Explicit allowlist: never select, decrypt or return encrypted_credentials.
  const {data,error}=await db.from("portal_email_connections").select("project_id,provider,email,connected_at").order("connected_at",{ascending:false}).order("project_id").order("provider").range(offset,offset+50);
  if(error)throw Error("database");
  const records=data||[],rows=records.slice(0,50);
  const names=new Map<string,string>();
  if(rows.length){
   const lookup=await db.from("portal_website_projects").select("id,display_name").in("id",[...new Set(rows.map(r=>r.project_id))]);
   if(lookup.error)throw Error("database");
   for(const p of lookup.data||[])names.set(p.id,p.display_name);
  }
  return json({rows:rows.map(r=>({project_id:r.project_id,provider:r.provider,email:r.email,connected_at:r.connected_at,profile_name:names.get(r.project_id)||"Business profile"})),more:records.length>50});
 }catch{return json({error:"Unable to retrieve email connections. Confirm the portal email tables and admin function are deployed."},503)}
});
