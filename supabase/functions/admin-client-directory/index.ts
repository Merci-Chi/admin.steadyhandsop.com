import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const origin="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Content-Type":"application/json","Vary":"Origin"};
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:cors});
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const sources=new Set(["auth_user","square_customer","square_record","crm"]);
const str=(x:unknown)=>typeof x==="string"?x.trim():"";
const norm=(x:unknown)=>str(x).toLowerCase();
const contact=(r:any)=>({company:str(r.company),name:str(r.name),email:str(r.email),phone:str(r.phone),website:str(r.website)});
const searchable=(r:any,q:string)=>!q||[r.company,r.name,r.email,r.phone,r.id,r.role].some(v=>norm(v).includes(q));
const staff=(p:any)=>!!p&&(["ADMIN","SALES","STAFF","DEVELOPER","TEAM"].includes(String(p.role).toUpperCase())||p.sales_enabled===true);
const textFields="id,crmid,userid,customerid,name,company,email,phone,status,subscriptionid,updated,created";
type DB=ReturnType<typeof createClient<any>>;
async function rows(db:DB,table:string,fields:string,order:string){
 const out:any[]=[];for(let offset=0;;){const {data,error}=await db.from(table).select(fields).order(order).range(offset,offset+499);if(error)throw Error(table+" unavailable");if(!data?.length)return out;out.push(...data);offset+=data.length;}
}
async function users(db:DB){
 const [profiles,team,requests,staffProfiles]=await Promise.all([rows(db,"portal_profiles","user_id,full_name,phone","user_id"),rows(db,"team_permissions","user_id,role,active,sales_enabled","user_id"),rows(db,"portal_service_requests","user_id,company_name,created_at,preferred_contact_method,preferred_contact_value","id"),rows(db,"callcenter_profiles","user_id,display_name,phone","user_id")]);
 const p=new Map(profiles.map(x=>[x.user_id,x])),t=new Map(team.map(x=>[x.user_id,x])),sp=new Map(staffProfiles.map(x=>[x.user_id,x]));
 const r=new Map<string,any>();for(const x of requests)if(!r.has(x.user_id)||String(x.created_at)>String(r.get(x.user_id).created_at))r.set(x.user_id,x);
 const list:any[]=[];for(let page=1;;page++){
  const result=await db.auth.admin.listUsers({page,perPage:1000});if(result.error)throw Error("Account directory unavailable");
  const a=result.data.users||[];for(const u of a){const profile=p.get(u.id),permission=t.get(u.id),request=r.get(u.id),s=sp.get(u.id);list.push({source:"auth_user",id:u.id,company:request?.company_name||"",name:profile?.full_name||s?.display_name||"",email:u.email||"",phone:profile?.phone||u.phone||s?.phone||"",role:permission?.role||"Registered account",staff:staff(permission),portal:!!profile,accountCreated:u.created_at,lastSignIn:u.last_sign_in_at||null,confirmed:!!(u.email_confirmed_at||u.phone_confirmed_at)});}
  if(a.length<1000)break;
 }return list.sort((a,b)=>(a.company||a.name||a.email||a.id).localeCompare(b.company||b.name||b.email||b.id)||a.id.localeCompare(b.id));
}
async function squares(db:DB){
 const [cached,local,payments]=await Promise.all([rows(db,"admin_square_customers","customer_id,name,company,email,phone,synced_at","customer_id"),rows(db,"square",textFields,"id"),rows(db,"payments","id,customerid,status,squareid","id")]);
 const items=new Map<string,any>();const put=(id:string,r:any,source:string)=>{const key=source+":"+id,old=items.get(key);items.set(key,{source,id,...contact(r),...Object.fromEntries(Object.entries(old||{}).filter(([,v])=>v!=null&&v!=="")),synced:!!(r.synced_at||old?.synced),status:old?.status||r.status||"Customer record"});};
 for(const x of cached)put(x.customer_id,x,"square_customer");
 for(const x of local){if(str(x.customerid))put(x.customerid,x,"square_customer");else if(x.userid||x.crmid||x.email||x.name||x.company||x.phone)put(x.id,x,"square_record");}
 for(const x of payments)if(str(x.customerid))put(x.customerid,{status:"Recorded payment"},"square_customer");
 return {items:[...items.values()].sort((a,b)=>(a.company||a.name||a.email||a.id).localeCompare(b.company||b.name||b.email||b.id)),local,syncedAt:cached.reduce((last,x)=>String(x.synced_at)>last?String(x.synced_at):last,"")};
}
async function crmPage(db:DB,q:string,offset:number,limit:number){
 let query=db.from("crm").select("id,company,name,email,phone,website,liveurl,stage,relationship").order("id");
 if(q){const safe=q.replace(/[\\%_]/g,m=>"\\"+m).replace(/"/g,'\\"');query=query.or(["company","name","email","phone","website"].map(k=>k+'.ilike."%'+safe+'%"').join(","));}
 const {data,error}=await query.range(offset,offset+limit);if(error)throw Error("CRM search unavailable");
 return {items:(data||[]).slice(0,limit).map(r=>({source:"crm",id:r.id,...contact({...r,website:r.liveurl||r.website}),status:r.stage||r.relationship||"Lead"})),more:(data||[]).length>limit};
}
async function getCandidate(db:DB,source:string,id:string){
 if(source==="auth_user"){if(!uuid.test(id))return null;return (await users(db)).find(r=>r.id===id)||null;}
 if(source==="crm"){
  if(!uuid.test(id))return null;
  const {data,error}=await db.from("crm").select("id,company,name,email,phone,website,liveurl").eq("id",id).maybeSingle();if(error)throw Error("CRM record unavailable");return data?{source,id,...contact({...data,website:data.liveurl||data.website})}:null;
 }
 return (await squares(db)).items.find(r=>r.source===source&&r.id===id)||null;
}
// Derive only explicit single-valued foreign IDs, not names or an unverified email match.
async function relatedIds(db:DB,candidate:any){
 const data=(await squares(db)).local;
 const matching=data.filter(r=>candidate.source==="square_customer"?r.customerid===candidate.id:candidate.source==="square_record"?r.id===candidate.id:candidate.source==="auth_user"?r.userid===candidate.id:candidate.source==="crm"?r.crmid===candidate.id:false);
 const result:{source:string,external_id:string}[]=[];
 for(const [source,key] of [["auth_user","userid"],["crm","crmid"],["square_customer","customerid"]]){
  if(source===candidate.source)continue;
  const ids=[...new Set<string>(matching.map(r=>str(r[key])).filter(Boolean))];
  if(ids.length!==1)continue;const id=ids[0];
  if(source==="auth_user"){
   if(!uuid.test(id))continue;const {data:u,error}=await db.auth.admin.getUserById(id);if(error||!u.user)continue;
   const p=await db.from("team_permissions").select("role,sales_enabled").eq("user_id",id).maybeSingle();if(p.error||staff(p.data))continue;
  }
  if(source==="crm"){if(!uuid.test(id))continue;const {data:r,error}=await db.from("crm").select("id").eq("id",id).maybeSingle();if(error||!r)continue;}
  result.push({source,external_id:id});
 }
 return result;
}
async function syncSquare(db:DB){
 // This is Steady Hands' own token, not any client's separate merchant connection.
 const token=Deno.env.get("SQUARE_ACCESS_TOKEN");if(!token)return {ok:false,message:"Steady Hands Square access token is not configured."};
 const host=(Deno.env.get("SQUARE_ENVIRONMENT")||"production").toLowerCase()==="sandbox"?"https://connect.squareupsandbox.com":"https://connect.squareup.com";
 if(host.includes("sandbox"))return {ok:false,message:"Square is configured for sandbox. Production directory was not modified."};
 let cursor="",n=0,pages=0;
 do{
  const url=new URL(host+"/v2/customers");url.searchParams.set("limit","100");if(cursor)url.searchParams.set("cursor",cursor);
  const r=await fetch(url,{headers:{Authorization:"Bearer "+token,"Square-Version":"2026-11-18"},signal:AbortSignal.timeout(10000)});
  if(!r.ok)return {ok:false,message:r.status===401||r.status===403?"Square customer access was denied. Verify the production token has CUSTOMERS_READ.":"Square customer lookup failed; existing cached records were preserved."};
  const d=await r.json(),batch=(d.customers||[]).filter((x:any)=>str(x.id)).map((x:any)=>({customer_id:x.id,name:[x.given_name,x.family_name].filter(Boolean).join(" "),company:str(x.company_name),email:str(x.email_address),phone:str(x.phone_number),provider_updated_at:x.updated_at||null,synced_at:new Date().toISOString()}));
  if(batch.length){const {error}=await db.from("admin_square_customers").upsert(batch,{onConflict:"customer_id"});if(error)throw Error("Square directory cache unavailable");n+=batch.length;}
  cursor=str(d.cursor);pages++;
  if(pages>=100&&cursor)return {ok:false,message:"Square returned more than 100 pages; partial cache preserved. Contact admin for a continuation sync.",count:n};
 }while(cursor);
 return {ok:true,count:n,message:n+" Square customer profiles refreshed."};
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return response({error:"Method not allowed"},405);
 if(req.headers.get("origin")!==origin)return response({error:"Origin not allowed"},403);
 try{
  const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");if(!token)return response({error:"Sign in required"},401);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(token);if(error||!user)return response({error:"Sign in required"},401);
  const p=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();if(p.error||p.data?.role!=="ADMIN"||p.data.active!==true)return response({error:"Active administrator access required"},403);
  const b=await req.json().catch(()=>null);if(!b)return response({error:"Invalid request"},400);
  if(b.action==="sync-square")return response(await syncSquare(db));
  const links=await rows(db,"admin_client_links","client_id,source,external_id","external_id"),byKey=new Map(links.map(l=>[l.source+":"+l.external_id,l.client_id]));
  const annotate=(r:any)=>({...r,client_id:byKey.get(r.source+":"+r.id)||null});
  if(b.action==="list"){
   const q=norm(b.query).slice(0,120),source=str(b.source)||"all",offset=Math.max(0,Math.min(250000,Math.floor(Number(b.offset)||0))),limit=source==="all"?10:30;
   let items:any[]=[],more=false,syncedAt="",total:number|null=null;const warnings:string[]=[];
   if(source==="all"||source==="users")try{const list=(await users(db)).map(annotate).filter(r=>searchable(r,q)&&(b.staff==="all"||!r.staff));total=source==="users"?list.length:null;items.push(...list.slice(source==="all"?0:offset,(source==="all"?0:offset)+limit));if(source==="users")more=offset+limit<list.length;}catch(e){warnings.push((e as Error).message);}
   if(source==="all"||source==="square"||source==="unlinked")try{const s=await squares(db);syncedAt=s.syncedAt;const list=s.items.map(annotate).filter(r=>searchable(r,q)&&(source!=="unlinked"||!r.client_id));items.push(...list.slice(source==="all"?0:offset,(source==="all"?0:offset)+limit));if(source!=="all"){total=list.length;more=offset+limit<list.length;}}catch(e){warnings.push((e as Error).message);}
   if(source==="all"||source==="crm")try{const r=await crmPage(db,q,source==="all"?0:offset,limit);items.push(...r.items.map(annotate));if(source==="crm")more=r.more;}catch(e){warnings.push((e as Error).message);}
   return response({items,more,total,offset,limit,syncedAt,warnings});
  }
  if(b.action==="unlink"){
   if(!uuid.test(str(b.clientId))||!sources.has(b.source)||!str(b.id))return response({error:"Invalid link"},400);
   const result=await db.rpc("sh_admin_unlink_client",{p_actor:user.id,p_client:b.clientId,p_source:b.source,p_external:b.id});if(result.error)return response({error:"Unable to unlink record."},409);return response({ok:true});
  }
  if(!sources.has(b.source)||!str(b.id)||str(b.id).length>200)return response({error:"Invalid source record"},400);
  const candidate=await getCandidate(db,b.source,b.id);if(!candidate)return response({error:"Record no longer available"},404);
  const related=await relatedIds(db,candidate);
  if(b.action==="review"){
   // Also show existing links and potential matches; no name-only merges.
   const matched=related.map(r=>({...r,client_id:byKey.get(r.source+":"+r.external_id)||null}));
   const matches=(await squares(db)).items.filter(r=>r.id!==candidate.id&&((norm(candidate.email)&&norm(r.email)===norm(candidate.email))||(str(candidate.phone)&&str(r.phone)===str(candidate.phone)))).slice(0,15).map(annotate);
   return response({candidate:annotate(candidate),related:matched,suggestions:matches});
  }
  if(b.action==="attach"){
   const clientId=str(b.clientId)||null;if(clientId&&!uuid.test(clientId))return response({error:"Invalid client"},400);
   if(candidate.staff&&!b.confirmStaff)return response({error:"This is a team account. Explicit confirmation is required."},400);
   const conflict=related.map(r=>byKey.get(r.source+":"+r.external_id)).filter(Boolean);
   if(new Set(conflict).size>1||clientId&&conflict.some(x=>x!==clientId))return response({error:"The related records point to different clients. Review the existing links first."},409);
   const target=clientId||conflict[0]||null;
   const fields={company_name:str(b.company)||candidate.company||candidate.name||candidate.email,contact_name:candidate.name,email:candidate.email,phone:candidate.phone,site_url:candidate.website};
   const {data,error}=await db.rpc("sh_admin_attach_client",{p_actor:user.id,p_client:target,p_source:b.source,p_external:b.id,p_fields:fields,p_related:related});
   if(error)return response({error:"The record could not be attached. It may already be linked or the business name may be missing."},409);
   return response({clientId:data});
  }
  return response({error:"Unknown action"},400);
 }catch(e){console.error("Client directory error",e instanceof Error?e.message.slice(0,100):"unexpected");return response({error:"Client directory unavailable. Try again or check the function logs."},503);}
});
