import {createClient} from "npm:@supabase/supabase-js@2";
const ORIGIN="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Pragma":"no-cache","Vary":"Origin","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const need=(k:string)=>{const v=Deno.env.get(k);if(!v)throw Error("configuration");return v};
const columns="project_id,user_id,merchant_id,expires_at,connected_at,environment";
async function decrypt(value:string,project:string){
 const decode=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));const raw=decode(need("MERCHANT_SQUARE_TOKEN_KEY"));if(raw.length!==32)throw Error("configuration");
 const [iv,body]=value.split(".");const key=await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
 return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(iv),additionalData:new TextEncoder().encode(project)},key,decode(body))));
}
async function square(path:string,token:string){const r=await fetch("https://connect.squareup.com"+path,{headers:{Authorization:"Bearer "+token,"Square-Version":"2026-11-18"},signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error("square");return r.json()}
Deno.serve(async req=>{
 if(req.headers.get("origin")!==ORIGIN)return json({error:"Origin not allowed."},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 try{
  const auth=req.headers.get("authorization")||"";if(!/^Bearer\s+\S+$/i.test(auth))return json({error:"Sign in required."},401);
  const db=createClient(need("SUPABASE_URL"),need("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await db.auth.getUser(auth.replace(/^Bearer\s+/i,""));
  if(authError||!user)return json({error:"Sign in required."},401);
  const {data:permission,error:permissionError}=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();
  if(permissionError||permission?.active!==true||permission.role!=="ADMIN")return json({error:"Active administrator access required."},403);
  const canReveal=(Deno.env.get("MERCHANT_SQUARE_TOKEN_ADMIN_IDS")||"").split(",").map(x=>x.trim()).includes(user.id);
  const body=await req.json().catch(()=>null);if(!body)return json({error:"Invalid request."},400);
  if(body.action==="list"){
   const offset=Number(body.offset||0);if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return json({error:"Invalid page."},400);
   const {data,error}=await db.from("portal_square_merchant_connections").select(columns).eq("environment","production").order("connected_at",{ascending:false}).order("project_id").range(offset,offset+49);if(error)throw Error("database");
   const rows=data||[];let names=new Map<string,string>();
   if(rows.length){const p=await db.from("portal_website_projects").select("id,display_name").in("id",rows.map(r=>r.project_id));if(p.error)throw Error("database");names=new Map((p.data||[]).map(r=>[r.id,r.display_name]));}
   return json({rows:rows.map(r=>({...r,profile_name:names.get(r.project_id)||"Business profile"})),more:rows.length===50,canReveal});
  }
  if(!["details","reveal"].includes(body.action)||typeof body.projectId!=="string"||!uuid.test(body.projectId))return json({error:"Invalid request."},400);
  if(body.action==="reveal"&&!canReveal)return json({error:"Token access is restricted to explicitly authorized administrators."},403);
  const {data:row,error}=await db.from("portal_square_merchant_connections").select(columns+",encrypted_tokens").eq("project_id",body.projectId).eq("environment","production").maybeSingle();if(error)throw Error("database");if(!row)return json({error:"Connection not found."},404);
  const isExpired=Date.parse(row.expires_at)<=Date.now();
  if(body.action==="reveal"&&isExpired)return json({error:"Authorization expired."},409);
  const token=await decrypt(row.encrypted_tokens,row.project_id);if(typeof token.access_token!=="string")throw Error("configuration");
  if(body.action==="reveal"){
   const {error:auditError}=await db.from("portal_square_admin_token_audit").insert({actor_user_id:user.id,project_id:row.project_id,merchant_id:row.merchant_id});if(auditError)throw Error("audit");
   return json({accessToken:token.access_token,expiresAt:row.expires_at});
  }
  const applicationId=need("MERCHANT_SQUARE_PRODUCTION_APP_ID");
  if(isExpired)return json({applicationId,merchantName:null,locations:[],warning:"Authorization expired. Renew or reconnect to retrieve locations."});
  const [merchant,locations]=await Promise.allSettled([square("/v2/merchants/"+encodeURIComponent(row.merchant_id),token.access_token),square("/v2/locations",token.access_token)]);
  return json({applicationId,merchantName:merchant.status==="fulfilled"?merchant.value.merchant?.business_name||null:null,locations:locations.status==="fulfilled"?(locations.value.locations||[]).map((l:any)=>({id:l.id,name:l.name,status:l.status,currency:l.currency})):[],warning:locations.status==="rejected"?"Square location lookup unavailable. Check authorization.":null});
 }catch(e){console.error("Admin merchant request failed",e instanceof Error&&["configuration","database","audit","square"].includes(e.message)?e.message:"unexpected");return json({error:"Unable to retrieve merchant information. Check server configuration and logs."},503)}
});