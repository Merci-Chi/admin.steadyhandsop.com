import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const ORIGIN="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Pragma":"no-cache","Vary":"Origin","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const env=(key:string)=>Deno.env.get(key)||"";

const configNames:Record<string,string[]>={
 google:["EMAIL_GOOGLE_CLIENT_ID","EMAIL_GOOGLE_CLIENT_SECRET","EMAIL_CONNECTION_KEY"],
 microsoft:["EMAIL_MICROSOFT_CLIENT_ID","EMAIL_MICROSOFT_CLIENT_SECRET","EMAIL_CONNECTION_KEY"],
 custom:["EMAIL_RELAY_URL","EMAIL_RELAY_SECRET","EMAIL_ALLOWED_MAIL_HOSTS","EMAIL_CONNECTION_KEY"]
};
const requiredScopes:Record<string,{label:string,scope:string,aliases:string[]}[]>={
 google:[
  {label:"Identify Google account",scope:"openid",aliases:["openid"]},
  {label:"Verify email address",scope:"email",aliases:["email","https://www.googleapis.com/auth/userinfo.email"]},
  {label:"Send email on behalf of mailbox",scope:"https://www.googleapis.com/auth/gmail.send",aliases:["https://www.googleapis.com/auth/gmail.send"]}
 ],
 microsoft:[
  {label:"Read basic Microsoft profile",scope:"User.Read",aliases:["user.read","https://graph.microsoft.com/user.read"]},
  {label:"Send email on behalf of mailbox",scope:"Mail.Send",aliases:["mail.send","https://graph.microsoft.com/mail.send"]},
  {label:"Renew authorization",scope:"offline_access",aliases:["offline_access"]}
 ]
};
function decode64(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
async function readMetadata(project:string,provider:string,sealed:string){
 const [iv,ciphertext,...extra]=sealed.split(".");
 if(!iv||!ciphertext||extra.length)throw Error("Invalid credential envelope");
 const key=decode64(env("EMAIL_CONNECTION_KEY"));
 if(key.length!==32)throw Error("Invalid encryption key");
 const cryptoKey=await crypto.subtle.importKey("raw",key,"AES-GCM",false,["decrypt"]);
 const data=await crypto.subtle.decrypt({name:"AES-GCM",iv:decode64(iv),additionalData:new TextEncoder().encode(project+":"+provider)},cryptoKey,decode64(ciphertext));
 return JSON.parse(new TextDecoder().decode(data));
}
function safeHost(value:unknown){return typeof value==="string"&&/^[a-z0-9.-]{1,253}$/i.test(value)?value:null}
function validPort(value:unknown){return typeof value==="number"&&[465,587,993].includes(value)?value:null}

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
  if(permissionError||permission?.active!==true||String(permission.role||"").toUpperCase()!=="ADMIN")return json({error:"Active administrator access required."},403);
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
  if(body.action==="details"){
   const project=String(body.projectId||""),provider=String(body.provider||"");
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project)||!Object.hasOwn(configNames,provider))return json({error:"Invalid business profile or provider."},400);
   const {data:record,error:connectionError}=await db.from("portal_email_connections").select("project_id,provider,email,connected_at,encrypted_credentials").eq("project_id",project).eq("provider",provider).maybeSingle();
   if(connectionError)return json({error:"Unable to load the mailbox connection."},503);
   if(!record)return json({error:"Mailbox is no longer connected. Refresh the list."},404);
   const {data:profile,error:profileError}=await db.from("portal_website_projects").select("id,display_name,user_id").eq("id",project).maybeSingle();
   if(profileError)return json({error:"Unable to load the business profile."},503);
   const keys=configNames[provider].map(name=>({name,configured:!!env(name)}));
   const idName=provider==="google"?"EMAIL_GOOGLE_CLIENT_ID":provider==="microsoft"?"EMAIL_MICROSOFT_CLIENT_ID":null;
   let metadataReadable=false,tokenExpiry:string|null=null,refreshTokenSaved:boolean|null=null,mailSettings:null|Record<string,unknown>=null;
   let scopes:string[]|null=null;
   try{
    const saved=await readMetadata(project,provider,record.encrypted_credentials);
    metadataReadable=true;
    if(provider==="custom"){
     mailSettings={smtpHost:safeHost(saved.smtpHost),smtpPort:validPort(saved.smtpPort),imapHost:safeHost(saved.imapHost),imapPort:validPort(saved.imapPort)};
    }else{
     scopes=typeof saved.scope==="string"?saved.scope.toLowerCase().split(/\s+/):null;
     refreshTokenSaved=typeof saved.refresh_token==="string"&&saved.refresh_token.length>0;
     if(typeof saved.expires_at==="number"&&Number.isFinite(saved.expires_at)&&Math.abs(saved.expires_at)<=8.64e15)tokenExpiry=new Date(saved.expires_at).toISOString();
    }
   }catch{/* legacy/unreadable credentials must not prevent showing non-sensitive connection details */}
   const permissions=(requiredScopes[provider]||[]).map(p=>({label:p.label,scope:p.scope,status:scopes===null?"unknown":p.aliases.some(a=>scopes!.includes(a))?"saved":"not-recorded"}));
   // Only allowlisted metadata is returned. Never return encrypted credentials, plaintext tokens or passwords.
   return json({action:"details",connection:{project_id:record.project_id,provider:record.provider,email:record.email,connected_at:record.connected_at,profile_name:profile?.display_name||"Business profile",user_id:profile?.user_id||null},keys,clientId:idName?env(idName)||null:null,callback:idName?env("SUPABASE_URL")+"/functions/v1/email-account-connect":null,metadataReadable,permissions,tokenExpiry,refreshTokenSaved,mailSettings});
  }
  if(body.action!==undefined&&body.action!=="list")return json({error:"Unknown action."},400);
  // Explicit allowlist: list never selects, decrypts or returns encrypted_credentials.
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
