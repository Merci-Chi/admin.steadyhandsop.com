import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const ORIGIN="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Pragma":"no-cache","Vary":"Origin","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const env=(key:string)=>Deno.env.get(key)||"";

const supportedProviders=new Set(["google","microsoft","custom"]);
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

const googleAllowedScopes=new Set(["openid","email","https://www.googleapis.com/auth/userinfo.email","https://www.googleapis.com/auth/gmail.send"]);
function acceptableGoogleScopes(raw:unknown){
 const scopes=typeof raw==="string"?raw.toLowerCase().split(/\s+/).filter(Boolean):[];
 return scopes.includes("https://www.googleapis.com/auth/gmail.send")&&scopes.every(s=>googleAllowedScopes.has(s));
}
function usableAccess(saved:any,buffer=0){
 return typeof saved.access_token==="string"&&!!saved.access_token&&typeof saved.expires_at==="number"&&Number.isFinite(saved.expires_at)&&saved.expires_at>Date.now()+buffer&&saved.expires_at<=8.64e15;
}
async function sealMetadata(project:string,provider:string,value:unknown){
 const key=decode64(env("EMAIL_CONNECTION_KEY"));
 if(key.length!==32)throw Error("Invalid encryption key");
 const k=await crypto.subtle.importKey("raw",key,"AES-GCM",false,["encrypt"]);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const enc=new TextEncoder();
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(project+":"+provider)},k,enc.encode(JSON.stringify(value)));
 const base64=(b:Uint8Array)=>btoa(String.fromCharCode(...b));
 return base64(iv)+"."+base64(new Uint8Array(cipher));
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
  if(body.action==="details"||body.action==="reveal"){
   const project=String(body.projectId||""),provider=String(body.provider||"");
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(project)||!supportedProviders.has(provider))return json({error:"Invalid business profile or provider."},400);
   // Google token export is an explicit, separate opt-in for named active administrators.
   const canReveal=provider==="google"&&env("EMAIL_GOOGLE_TOKEN_ADMIN_IDS").split(",").map(v=>v.trim()).includes(user.id);
   if(body.action==="reveal"&&(!canReveal||body.confirmed!==true))return json({error:"Token access is restricted to explicitly authorized administrators."},403);
   const {data:record,error:connectionError}=await db.from("portal_email_connections").select("project_id,provider,email,connected_at,encrypted_credentials").eq("project_id",project).eq("provider",provider).maybeSingle();
   if(connectionError)return json({error:"Unable to load the mailbox connection."},503);
   if(!record)return json({error:"Mailbox is no longer connected. Refresh the list."},404);
   if(body.action==="reveal"){
    let saved;
    try{saved=await readMetadata(project,provider,record.encrypted_credentials);}catch{return json({error:"Stored authorization cannot be read."},409);}
    if(!acceptableGoogleScopes(saved.scope))return json({error:"This authorization has different or unverified scopes. Use the connection server-side."},409);
    let renewed=false;
    // Renew only within the existing authorized and explicitly confirmed reveal action.
    if(body.forceRefresh===true||!usableAccess(saved,60000)){
     if(typeof saved.refresh_token!=="string"||!saved.refresh_token)return json({error:"No refresh token is saved. The client must reauthorize Google in the portal."},409);
     const clientId=env("EMAIL_GOOGLE_CLIENT_ID"),clientSecret=env("EMAIL_GOOGLE_CLIENT_SECRET");
     if(!clientId||!clientSecret)return json({error:"Google OAuth provider configuration is missing on the server."},503);
     const form=new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:saved.refresh_token,grant_type:"refresh_token"});
     let response:Response;
     try{
      response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form,redirect:"error",signal:AbortSignal.timeout(15000)});
     }catch{return json({error:"Google token renewal is temporarily unavailable. Try again."},502);}
     const fresh=await response.json().catch(()=>null);
     if(!response.ok){
      if(fresh?.error==="invalid_grant")return json({error:"Google rejected the saved refresh token. The client must reauthorize in the portal."},409);
      if(fresh?.error==="invalid_client")return json({error:"Google rejected the OAuth app credentials. Check the existing Google configuration."},503);
      return json({error:"Google could not renew the access token. Try again."},502);
     }
     const expires=Number(fresh?.expires_in);
     const scope=typeof fresh?.scope==="string"?fresh.scope:saved.scope;
     if(typeof fresh?.access_token!=="string"||!fresh.access_token||!Number.isFinite(expires)||expires<=60||expires>86400||(fresh.token_type&&String(fresh.token_type).toLowerCase()!=="bearer"))return json({error:"Google returned an invalid token response."},502);
     if(!acceptableGoogleScopes(scope))return json({error:"Renewed authorization has different or unverified scopes. No token was revealed."},409);
     saved={...saved,access_token:fresh.access_token,refresh_token:typeof fresh.refresh_token==="string"&&fresh.refresh_token?fresh.refresh_token:saved.refresh_token,scope,expires_at:Date.now()+expires*1000};
     const encrypted=await sealMetadata(project,provider,saved);
     // Compare-and-swap to avoid overwriting a concurrent reauthorization/disconnect.
     const {data:updated,error:updateError}=await db.from("portal_email_connections").update({encrypted_credentials:encrypted}).eq("project_id",project).eq("provider",provider).eq("encrypted_credentials",record.encrypted_credentials).select("project_id").maybeSingle();
     if(updateError||!updated)return json({error:"The mailbox connection changed while refreshing. Refresh details and retry."},409);
     renewed=true;
    }
    if(!usableAccess(saved))return json({error:"The access token has expired."},409);
    // Audit must succeed before releasing any short-lived access token. Never export a refresh token.
    const {error:auditError}=await db.from("portal_email_admin_token_audit").insert({actor_user_id:user.id,project_id:project,provider});
    if(auditError)return json({error:"Token reveal is unavailable because the audit log is not configured."},503);
    return json({action:"reveal",accessToken:saved.access_token,expiresAt:new Date(saved.expires_at).toISOString(),renewed});
   }
   const {data:profile,error:profileError}=await db.from("portal_website_projects").select("id,display_name,user_id").eq("id",project).maybeSingle();
   if(profileError)return json({error:"Unable to load the business profile."},503);
   let metadataReadable=false,tokenExpiry:string|null=null,refreshTokenSaved:boolean|null=null,accessTokenSaved:boolean|null=null,mailSettings:null|Record<string,unknown>=null;
   let scopes:string[]|null=null,grantedScopes:string[]|null=null;
   try{
    const saved=await readMetadata(project,provider,record.encrypted_credentials);
    metadataReadable=true;
    if(provider==="custom"){
     mailSettings={smtpHost:safeHost(saved.smtpHost),smtpPort:validPort(saved.smtpPort),imapHost:safeHost(saved.imapHost),imapPort:validPort(saved.imapPort)};
    }else{
     grantedScopes=typeof saved.scope==="string"?[...new Set<string>(saved.scope.trim().split(/\s+/).filter((v:string)=>/^[A-Za-z][A-Za-z0-9:/._-]{0,199}$/.test(v)))].slice(0,50):null;
     scopes=grantedScopes?.map(v=>v.toLowerCase())??null;
     accessTokenSaved=typeof saved.access_token==="string"&&saved.access_token.length>0;
     refreshTokenSaved=typeof saved.refresh_token==="string"&&saved.refresh_token.length>0;
     if(typeof saved.expires_at==="number"&&Number.isFinite(saved.expires_at)&&Math.abs(saved.expires_at)<=8.64e15)tokenExpiry=new Date(saved.expires_at).toISOString();
    }
   }catch{/* legacy/unreadable credentials must not prevent showing non-sensitive connection details */}
   const permissions=(requiredScopes[provider]||[]).map(p=>({label:p.label,scope:p.scope,status:scopes===null?"unknown":p.aliases.some(a=>scopes!.includes(a))?"saved":"not-recorded"}));
   // Details returns only allowlisted metadata. Raw credentials are never returned here.
   return json({action:"details",connection:{project_id:record.project_id,provider:record.provider,email:record.email,connected_at:record.connected_at,profile_name:profile?.display_name||"Business profile",user_id:profile?.user_id||null},metadataReadable,permissions,grantedScopes,tokenExpiry,refreshTokenSaved,accessTokenSaved,canReveal,mailSettings});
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
