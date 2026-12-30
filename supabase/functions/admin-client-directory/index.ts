import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const origin="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Content-Type":"application/json","Vary":"Origin"};
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:cors});
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const sources=new Set(["auth_user","square_customer","square_record","crm"]);
const str=(x:unknown)=>typeof x==="string"?x.trim():"";
const norm=(x:unknown)=>str(x).toLowerCase();
const contact=(r:any)=>({company:str(r.company),name:str(r.name),email:str(r.email),phone:str(r.phone),website:str(r.website)});
const searchable=(r:any,q:string)=>!q||[r.company,r.name,r.email,r.phone,r.id,r.role,r.website,...(r.emails||[])].some(v=>norm(v).includes(q));
const staff=(p:any)=>!!p&&(["ADMIN","SALES","STAFF","MOD","DEVELOPER","TEAM"].includes(String(p.role).toUpperCase())||p.sales_enabled===true);
const textFields="id,crmid,userid,customerid,name,company,email,phone,status,subscriptionid,updated,created";
type DB=ReturnType<typeof createClient<any>>;
async function rows(db:DB,table:string,fields:string,order:string){
 const out:any[]=[];for(let offset=0;;){let read=db.from(table).select(fields).order(order);if(table==="admin_client_records")read=read.is("deleted_at",null);if(table==="admin_client_emails")read=read.order("email");if(table==="admin_client_links")read=read.order("source"); const {data,error}=await read.range(offset,offset+499);if(error)throw Error(table+" unavailable");if(!data?.length)return out;out.push(...data);offset+=data.length;}
}
async function users(db:DB){
 const [profiles,team,requests,staffProfiles]=await Promise.all([rows(db,"portal_profiles","user_id,full_name,phone","user_id"),rows(db,"team_permissions","user_id,role,active,sales_enabled,listed","user_id"),rows(db,"portal_service_requests","user_id,company_name,created_at,preferred_contact_method,preferred_contact_value","id"),rows(db,"callcenter_profiles","user_id,display_name,phone,disabled_at","user_id")]);
 const p=new Map(profiles.map(x=>[x.user_id,x])),t=new Map(team.map(x=>[x.user_id,x])),sp=new Map(staffProfiles.map(x=>[x.user_id,x]));
 const r=new Map<string,any>();for(const x of requests)if(!r.has(x.user_id)||String(x.created_at)>String(r.get(x.user_id).created_at))r.set(x.user_id,x);
 const list:any[]=[];for(let page=1;;page++){
  const result=await db.auth.admin.listUsers({page,perPage:1000});if(result.error)throw Error("Account directory unavailable");
  const a=result.data.users||[];for(const u of a){if((u as any).deleted_at)continue;const profile=p.get(u.id),permission=t.get(u.id),request=r.get(u.id),s=sp.get(u.id);list.push({source:"auth_user",id:u.id,company:request?.company_name||"",name:profile?.full_name||s?.display_name||"",email:u.email||"",phone:profile?.phone||u.phone||s?.phone||"",role:permission?.role||"Registered account",staff:!!permission,sales:permission?.active===true&&permission?.listed!==false&&(permission.role==="SALES"||permission.sales_enabled===true),disabled:!!s?.disabled_at||!!permission&&permission.active===false||!!u.banned_until&&Date.parse(u.banned_until)>Date.now(),portal:!!profile,accountCreated:u.created_at,lastSignIn:u.last_sign_in_at||null,confirmed:!!(u.email_confirmed_at||u.phone_confirmed_at)});}
  if(!a.length||!result.data.nextPage&&a.length<1000)break;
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
const addressOk=(s:string)=>s.length<=254&&/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(s);
const addresses=(input:unknown[])=>[...new Set(input.map(norm).filter(addressOk))];
const key=(r:any)=>r.source+":"+r.id;
const approvedUser=(r:any)=>r.source!=="auth_user"||(!r.disabled&&!r.deleted&&!r.suppressed);
const crmFields="id,company,name,email,phone,website,liveurl,previewurl,domain,stage,relationship";
function crmContact(r:any){
 return {source:"crm",id:r.id,...contact({...r,website:r.liveurl||r.website}),preview_url:str(r.previewurl),domain:str(r.domain),status:r.stage||r.relationship||"Lead"};
}
async function crmPage(db:DB,q:string,offset:number,limit:number,hasEmail=false,recipients=false){
 let query=db.from("crm").select(crmFields).order("id");
 if(recipients)query=query.not("admin_archived","is",true);
 if(hasEmail)query=query.not("email","is",null).neq("email","");
 if(uuid.test(q))query=query.eq("id",q);
 else if(q){const safe=q.replace(/[\\%_]/g,m=>"\\"+m).replace(/"/g,'\\"');query=query.or(["company","name","email","phone","website"].map(k=>k+'.ilike."%'+safe+'%"').join(","));}
 const {data,error}=await query.range(offset,offset+limit);if(error)throw Error("CRM search unavailable");
 return {items:(data||[]).slice(0,limit).map(crmContact),more:(data||[]).length>limit};
}
async function linkedAddresses(db:DB,actor:string,client:string|null=null){
 const out:any[]=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await db.rpc("sh_admin_link_addresses",{p_actor:actor,p_client:client}).order("client_id").order("source").order("external_id").order("email").range(offset,offset+499);
  if(error)throw Error("Linked addresses unavailable");
  out.push(...data);if(data.length<500)return out;
 }
}
async function clientContacts(db:DB,actor:string){
 const [clients,secondary,external]=await Promise.all([
   rows(db,"admin_client_records","id,company_name,contact_name,email,phone,site_url","id"),
   rows(db,"admin_client_emails","client_id,email","client_id"),
   linkedAddresses(db,actor)
 ]);
 const byId=new Map<string,string[]>();
 for(const a of [...secondary,...external]){
  if(!byId.has(a.client_id))byId.set(a.client_id,[]);byId.get(a.client_id)!.push(a.email);
 }
 return clients.map(c=>({source:"client",id:c.id,client_id:c.id,company:addressOk(norm(c.company_name))||norm(c.company_name)===norm(c.contact_name)?"":str(c.company_name),name:addressOk(norm(c.contact_name))?"":str(c.contact_name),phone:str(c.phone),website:str(c.site_url),email:str(c.email),emails:byId.get(c.id)||[]}));
}
async function dispositions(db:DB){
 return rows(db,"admin_directory_reviews","user_id,disposition,email","user_id");
}
const scoreAccount=(r:any,guard:any,review?:any)=>{
 const reasons:string[]=[];let risk=0;
 const disposition=review?.disposition||"";
 const protectedReason=!guard?"Protection status unavailable":guard.reason||r.client_id&&"Linked client"||r.staff&&"Team account"||r.confirmed&&"Verified"||r.lastSignIn&&"Signed in"||r.disabled&&"Access restricted"||!addressOk(norm(r.email))&&"Email unavailable"||r.portal&&"Portal profile"||"";
 if(!protectedReason){
  if(!r.confirmed&&Date.parse(r.accountCreated)<Date.now()-604800000){risk+=25;reasons.push("Unverified for 7+ days");}
  if(!r.lastSignIn){risk+=15;reasons.push("Never signed in");}
  if(/@(mailinator\.com|guerrillamail\.com|yopmail\.com|10minutemail\.com|tempmail\.com|sharklasers\.com)$/.test(norm(r.email))){risk+=55;reasons.push("Disposable email domain");}
  if(/\d{7,}|[bcdfghjklmnpqrstvwxyz]{9,}/i.test(norm(r.email).split("@")[0])){risk+=25;reasons.push("Unusual email pattern");}
 }
 if(disposition==="legitimate"||protectedReason)risk=0;else if(disposition==="spam")risk=100;
 return {...r,risk,reasons,protectedReason,disposition,eligible:!protectedReason&&risk>=40};
};
async function checkedUsers(db:DB,actor:string,ids?:string[]){
 const args={p_actor:actor,p_ids:ids||null};
 const [accounts,reviews,guards]=await Promise.all([users(db),dispositions(db),db.rpc("sh_admin_directory_guard",args)]);
 if(guards.error||!guards.data)throw Error("Account protections unavailable");
 const byId=new Map<string,any>(guards.data.map((r:any)=>[r.user_id,r]));
 const flags=new Map(reviews.map(r=>[r.user_id,r]));
 const items=accounts.filter(r=>!r.deleted&&(!ids||ids.includes(r.id))&&flags.get(r.id)?.disposition!=="deleted")
   .map(r=>scoreAccount(r,byId.get(r.id),flags.get(r.id)));
 return {items,owner:guards.data.length>0&&guards.data.every((r:any)=>r.owner_access===true)};
}
const riskOrder=(a:any,b:any)=>b.risk-a.risk||String(a.accountCreated).localeCompare(String(b.accountCreated))||a.id.localeCompare(b.id);
function pageUsers(list:any[],filter:string,sort:string){
 const result=list.filter(r=>filter==="review"?r.eligible:filter==="spam"?r.disposition==="spam":filter==="legitimate"?r.disposition==="legitimate":filter==="protected"?!!r.protectedReason:filter==="team"?r.staff:true);
 if(sort==="risk")result.sort(riskOrder);
 if(sort==="recent")result.sort((a,b)=>String(b.accountCreated).localeCompare(String(a.accountCreated)));
 if(sort==="email")result.sort((a,b)=>a.email.localeCompare(b.email));
 return result;
}
function mapRecipient(r:any,blocked:Set<string>){
 const emails=addresses([r.email,...(r.emails||[])]).filter(e=>!blocked.has(e));
 return {source:r.source,id:r.id,company:str(r.company),name:str(r.name),email:emails[0]||"",emails,phone:str(r.phone),website:str(r.website),domain:str(r.domain),preview_url:str(r.preview_url),client_id:r.client_id||null,role:r.role||r.status||""};
}
function resolveRecipients(requested:any[],candidates:any[]){
 const records=new Map(candidates.map(r=>[key(r),r]));
 const items:any[]=[],missing:any[]=[];
 for(const q of requested){
  const r=records.get(key(q)),email=norm(q.email);
  if(!r||!r.emails.includes(email)){missing.push({source:q.source,id:q.id});continue;}
  items.push({...r,email});
 }
 return {items,missing};
}
async function recipients(db:DB,actor:string,b:any,annotate:(r:any)=>any){
 const resolving=b.action==="resolve-recipients",requested:any[]=resolving?b.recipients:[];
 if(!Array.isArray(requested)||requested.length>100||requested.some(q=>!q||![...sources,"client"].includes(q.source)||!str(q.id)||str(q.id).length>200))return response({error:"Select up to 100 valid records."},400);
 const source=resolving?"":str(b.source)||"all",q=norm(b.query).slice(0,120),limit=100,offset=Math.max(0,Math.floor(Number(b.offset)||0));
 if(!resolving&&!["all","users","clients","sales","unlinked","leads"].includes(source))return response({error:"Invalid audience."},400);
 const want=(kind:string,...groups:string[])=>resolving?requested.some(r=>r.source===kind):source==="all"||groups.includes(source);
 const crmIds=requested.filter(r=>r.source==="crm"&&uuid.test(r.id)).map(r=>r.id);
 const [reviews,accounts,clients,square,leads]=await Promise.all([
  dispositions(db),
  want("auth_user","users","sales")?users(db):[],
  want("client","clients")?clientContacts(db,actor):[],
  want("square_customer","unlinked")||want("square_record","unlinked")?squares(db):null,
  crmIds.length?db.from("crm").select(crmFields).in("id",crmIds).not("admin_archived","is",true):{data:[],error:null}
 ]);
 if(leads.error)throw Error("Lead lookup failed");
 const barred=reviews.filter(r=>["spam","deleted","disabled"].includes(r.disposition));
 const suppressed=new Set(barred.map(r=>r.user_id)),blocked=new Set(barred.map(r=>norm(r.email)));
 const shape=(r:any)=>mapRecipient(r.source==="client"?r:annotate(r),blocked);
 const records=[
  ...clients,
  ...accounts.filter(r=>approvedUser(r)&&!suppressed.has(r.id)&&(source!=="sales"||r.sales)),
  ...(square?.items||[]).filter(r=>resolving||!annotate(r).client_id),
  ...(leads.data||[]).map(crmContact)
 ].map(shape);
 if(resolving)return response(resolveRecipients(requested,records));
 const match=records.filter(r=>searchable(r,q)&&(!b.hasEmail||!!r.email));
 const items=match.slice(offset,offset+limit),includeCrm=want("crm","leads");
 let more=offset+limit<match.length;
 if(includeCrm&&items.length<limit){
  const page=await crmPage(db,q,Math.max(0,offset-match.length),limit-items.length,!!b.hasEmail,true);
  items.push(...page.items.map(shape).filter(r=>!b.hasEmail||!!r.email));more=page.more;
 }else if(includeCrm&&offset+limit===match.length){
  more=(await crmPage(db,q,0,1,!!b.hasEmail,true)).items.length>0;
 }
 return response({items,more,total:includeCrm?null:match.length,offset,limit});
}
async function audit(db:DB,actor:string,action:string,ids:string[]){
 if(!ids.length)return;
 const {error}=await db.from("admin_directory_audit").insert({actor_id:actor,action,subject_ids:ids});
 if(error)throw Error("Review log unavailable");
}
async function setReview(db:DB,actor:string,items:any[],disposition:string){
 const {error}=await db.from("admin_directory_reviews").upsert(items.map(r=>({user_id:r.id,email:norm(r.email),actor_id:actor,disposition,updated_at:new Date().toISOString()})),{onConflict:"user_id"});
 if(error)throw Error("Review status unavailable");
}
async function moderate(db:DB,user:any,b:any){
 if(norm(user.email)!=="kiara@steadyhandsop.com"||!user.email_confirmed_at)return response({error:"Owner access required."},403);
 const deleting=b.action==="delete-users";
 let subjects:any[]=[];
 if(deleting){
  if(!uuid.test(str(b.preview)))return response({error:"Review the selection first."},400);
  // Single-use and owner-bound. Two concurrent submits cannot both consume it.
  const {data,error}=await db.from("admin_directory_previews").delete().eq("id",b.preview).eq("actor_id",user.id).gt("expires_at",new Date().toISOString()).select("subjects").maybeSingle();
  if(error||!data?.subjects?.length||b.confirm!=="DELETE "+data.subjects.length)return response({error:"Review expired or confirmation did not match. Review again."},409);
  subjects=data.subjects;
 }
 const ids:string[]=deleting?subjects.map(r=>r.id):b.ids;
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>!uuid.test(str(id)))||new Set(ids).size!==ids.length)return response({error:"Select 1–100 accounts."},400);
 const {items,owner}=await checkedUsers(db,user.id,ids);
 if(!owner)return response({error:"Unable to confirm owner access."},403);
 const allowed=items.filter(r=>r.eligible),blocked=items.filter(r=>!r.eligible);
 if(b.action==="review-users"){
  if(!["spam","legitimate"].includes(b.disposition))return response({error:"Invalid review."},400);
  const targets=b.disposition==="legitimate"?items.filter(r=>!r.protectedReason||r.disposition==="spam"):allowed;
  if(targets.length){await audit(db,user.id,b.disposition,targets.map(r=>r.id));await setReview(db,user.id,targets,b.disposition);}
  return response({updated:targets.length,skipped:ids.length-targets.length});
 }
 if(b.action==="preview-delete"){
  let preview=null;
  if(allowed.length){
   await db.from("admin_directory_previews").delete().lt("expires_at",new Date().toISOString());
   const {data,error}=await db.from("admin_directory_previews").insert({actor_id:user.id,subjects:allowed.map(r=>({id:r.id,email:norm(r.email)}))}).select("id").single();
   if(error)throw Error("Review unavailable");preview=data.id;
  }
  return response({preview,allowed,blocked,missing:ids.length-items.length});
 }
 if(!deleting)return response({error:"Unknown review action."},400);
 const candidates=allowed.filter(r=>subjects.some(s=>s.id===r.id&&s.email===norm(r.email)));
 await audit(db,user.id,"delete-request",candidates.map(r=>r.id));
 const deleted:string[]=[],failed:string[]=[];
 // Small concurrent batches. Recheck protections, login, identity and review
 // status after preview. Soft deletion leaves all non-Auth records intact.
 for(let i=0;i<candidates.length;i+=10){
  const batch=candidates.slice(i,i+10);
  const {data,error}=await db.rpc("sh_admin_directory_guard",{p_actor:user.id,p_ids:batch.map(r=>r.id)});
  const flags=await dispositions(db);
  if(error||!data)break;
  await Promise.all(batch.map(async r=>{
   if(!data.some((g:any)=>g.user_id===r.id&&g.owner_access===true&&g.reason===null)||flags.some(f=>f.user_id===r.id&&["legitimate","deleted","disabled"].includes(f.disposition)))return;
   try{
    const {data:{user:u},error}=await db.auth.admin.getUserById(r.id);
    if(error||!u||u.id===user.id||u.email_confirmed_at||u.phone_confirmed_at||u.last_sign_in_at||norm(u.email)!==norm(r.email))return;
    const result=await db.auth.admin.deleteUser(r.id,true);
    if(result.error){failed.push(r.id);return;}
    deleted.push(r.id);
   }catch{failed.push(r.id);}
  }));
  const completed=batch.filter(r=>deleted.includes(r.id));
  if(completed.length){await setReview(db,user.id,completed,"deleted");await audit(db,user.id,"deleted",completed.map(r=>r.id));}
 }
 return response({deleted:deleted.length,failed:failed.length,skipped:ids.length-deleted.length-failed.length});
}
async function contactAction(db:DB,actor:string,b:any){
 const value=b.action==="primary-square"?str(b.value):norm(b.email);
 if(b.action!=="primary-square"&&!addressOk(value))return response({error:"Enter a valid email address."},400);
 if(!uuid.test(str(b.id)))return response({error:"Invalid profile."},400);
 if(b.action==="add-email"&&b.source==="crm"){
  // Never overwrite an existing address, even if a second admin just saved one.
  const {data,error}=await db.from("crm").update({email:value}).eq("id",b.id).or("email.is.null,email.eq.\"\"").select("id").maybeSingle();
  if(error||!data)return response({error:"No update made. This lead may already have an email. Refresh and review."},409);
 }else if(b.source==="client"){
  const {error}=b.action==="edit-email"?await db.rpc("sh_admin_client_edit_email",{p_actor:actor,p_client:b.id,p_old:norm(b.oldEmail),p_new:value}):await db.rpc("sh_admin_client_contact",{p_actor:actor,p_client:b.id,p_action:b.action,p_value:value});
  if(error)return response({error:"Contact changed or no longer linked. Refresh and review the profile."},409);
 }else return response({error:"Use an existing client or lead."},400);
 return response({ok:true,email:value});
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
 if(req.headers.has("origin")&&req.headers.get("origin")!==origin)return response({error:"Origin not allowed"},403);
 try{
  const token=req.headers.get("authorization")?.replace(/^Bearer\s+/i,"");if(!token)return response({error:"Sign in required"},401);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(token);if(error||!user)return response({error:"Sign in required"},401);
  const p=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();if(p.error||p.data?.role!=="ADMIN"||p.data.active!==true)return response({error:"Active administrator access required"},403);
  const b=await req.json().catch(()=>null);if(!b)return response({error:"Invalid request"},400);
  if(!req.headers.has("origin")&&b.action!=="resolve-recipients")return response({error:"Origin required"},403);
  if(["review-users","preview-delete","delete-users"].includes(b.action))return await moderate(db,user,b);
  if(["add-email","edit-email","remove-email","primary-email","primary-square"].includes(b.action))return await contactAction(db,user.id,b);
  if(b.action==="client-trash-list"){
   const offset=Math.max(0,Math.floor(Number(b.offset)||0));
   const {data,error}=await db.from("admin_client_records").select("id,company_name,contact_name,email,deleted_at").not("deleted_at","is",null).order("deleted_at",{ascending:false}).order("id").range(offset,offset+99);
   if(error)return response({error:"Client Trash unavailable."},503);
   return response({items:data,more:data.length===100});
  }
  if(b.action==="website-client-link"){
   if(!uuid.test(str(b.websiteId))||(b.clientId!==null&&!uuid.test(str(b.clientId)))||(b.expectedClientId!==null&&!uuid.test(str(b.expectedClientId))))return response({error:"Select a valid website and client."},400);
   const result=await db.rpc("sh_admin_set_website_client",{p_actor:user.id,p_website:b.websiteId,p_client:b.clientId,p_expected:b.expectedClientId});
   if(result.error)return response({error:result.error.code==="P0001"?result.error.message:"Website client link could not be confirmed."},409);
   return response({ok:true,link:result.data});
  }
  if(b.action==="website-project-link"){
   if(!uuid.test(str(b.projectId))||(b.websiteId!==null&&!uuid.test(str(b.websiteId)))||(b.expectedWebsiteId!==null&&!uuid.test(str(b.expectedWebsiteId))))return response({error:"Select a valid project and website."},400);
   const result=await db.rpc("sh_admin_set_website_project",{p_actor:user.id,p_project:b.projectId,p_website:b.websiteId,p_expected:b.expectedWebsiteId});
   if(result.error)return response({error:result.error.code==="P0001"?result.error.message:"Website project link could not be confirmed."},409);
   return response({ok:true,link:result.data});
  }
  if(["record-context","record-link","record-unlink"].includes(b.action)){
   const params={p_actor:user.id,p_type:str(b.type),p_id:str(b.id)};
   if(!params.p_type||!params.p_id)return response({error:"Select a source record."},400);
   const result=b.action==="record-context"?await db.rpc("sh_admin_record_context",params):await db.rpc("sh_admin_set_record_link",{...params,p_client:b.clientId,p_unlink:b.action==="record-unlink"});
   if(result.error)return response({error:result.error.code==="P0001"?result.error.message:"Record relationship could not be verified."},409);
   return response({ok:true,context:result.data});
  }
  if(b.action==="profile-addresses"&&uuid.test(str(b.id)))return response({items:await linkedAddresses(db,user.id,b.id)});
  if(b.action==="sync-square")return response(await syncSquare(db));
  const links=await rows(db,"admin_client_links","client_id,source,external_id","external_id"),byKey=new Map(links.map(l=>[l.source+":"+l.external_id,l.client_id]));
  const annotate=(r:any)=>({...r,client_id:byKey.get(r.source+":"+r.id)||null});
  if(["recipients","resolve-recipients"].includes(b.action))return await recipients(db,user.id,b,annotate);
  if(b.action==="list"){
   const q=norm(b.query).slice(0,120),source=str(b.source)||"all",offset=Math.max(0,Math.min(2147480000,Math.floor(Number(b.offset)||0))),limit=source==="all"?10:100;let owner=false;
   let items:any[]=[],more=false,syncedAt="",total:number|null=null;const warnings:string[]=[];
   if(source==="all"||source==="users")try{
    const result=source==="users"?await checkedUsers(db,user.id):{items:await users(db),owner:false};
    owner=result.owner&&norm(user.email)==="kiara@steadyhandsop.com"&&!!user.email_confirmed_at;
    const list=pageUsers(result.items.map(annotate).filter(r=>searchable(r,q)&&(b.staff==="all"||!r.staff)),b.filter,b.sort);
    total=source==="users"?list.length:null;items.push(...list.slice(source==="all"?0:offset,(source==="all"?0:offset)+limit));if(source==="users")more=offset+limit<list.length;
   }catch(e){warnings.push((e as Error).message);}
   if(source==="all"||source==="square"||source==="unlinked")try{const s=await squares(db);syncedAt=s.syncedAt;const list=s.items.map(annotate).filter(r=>searchable(r,q)&&(source!=="unlinked"||!r.client_id));items.push(...list.slice(source==="all"?0:offset,(source==="all"?0:offset)+limit));if(source!=="all"){total=list.length;more=offset+limit<list.length;}}catch(e){warnings.push((e as Error).message);}
   if(source==="all"||source==="crm")try{const r=await crmPage(db,q,source==="all"?0:offset,limit);items.push(...r.items.map(annotate));if(source==="crm")more=r.more;}catch(e){warnings.push((e as Error).message);}
   return response({items,more,total,offset,limit,syncedAt,warnings,owner});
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
   const fields={company_name:typeof b.company==="string"?str(b.company):candidate.company||"",contact_name:candidate.name,email:candidate.email,phone:candidate.phone,site_url:candidate.website};
   const {data,error}=await db.rpc("sh_admin_attach_client",{p_actor:user.id,p_client:target,p_source:b.source,p_external:b.id,p_fields:fields,p_related:related});
   if(error)return response({error:"The record could not be attached. It may already be linked, archived, or missing contact information."},409);
   return response({clientId:data});
  }
  return response({error:"Unknown action"},400);
 }catch(e){console.error("Client directory error",e instanceof Error?e.message.slice(0,100):"unexpected");return response({error:"Client directory unavailable. Try again or check the function logs."},503);}
});
