import {createClient} from "npm:@supabase/supabase-js@2.95.0";
const cors={"Access-Control-Allow-Origin":"https://admin.steadyhandsop.com","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Content-Type":"application/json","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const valid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const nullable=(v:unknown)=>v==null||valid(v);
const amount=(v:unknown)=>v==null||(typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=100000000000);
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if(!token)return reply({error:"Sign in required"},401);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:ae}=await db.auth.getUser(token);
  if(ae||!user)return reply({error:"Sign in required"},401);
  const {data:p,error:pe}=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();
  if(pe||p?.role!=="ADMIN"||p.active!==true)return reply({error:"Administrator access required"},403);
  const raw=await req.text();if(raw.length>30000)return reply({error:"Request too large"},413);
  const b=JSON.parse(raw),actor={p_actor:user.id};let result;
  if(b.action==="page"&&["deal","referral"].includes(b.kind)&&nullable(b.clientId)&&nullable(b.after)){
   result=await db.rpc("sh_admin_deal_page",{...actor,p_kind:b.kind,p_client:b.clientId||null,p_after:b.after||null,p_limit:200});
  }else if(b.action==="options"&&valid(b.clientId)){
   result=await db.rpc("sh_admin_deal_options",{...actor,p_client:b.clientId});
  }else if(b.action==="save"&&nullable(b.id)&&valid(b.clientId)&&valid(b.associateId)&&nullable(b.crmId)&&nullable(b.paymentId)&&amount(b.sale)&&amount(b.commission)&&["waiting_client_payment","pending","complete"].includes(b.status)&&(!b.paymentId||["payments","portal_manual_payments"].includes(b.paymentType))&&(!b.id||typeof b.expected==="string")){
   result=await db.rpc("sh_admin_deal_save",{...actor,p_id:b.id||null,p_expected:b.expected||null,p_client:b.clientId,p_associate:b.associateId,p_crm:b.crmId||null,p_payment_type:b.paymentType||null,p_payment:b.paymentId||null,p_sale:b.sale??null,p_commission:b.commission??null,p_status:b.status});
  }else if(["link","trash","restore"].includes(b.action)&&Array.isArray(b.ids)&&b.ids.length>=1&&b.ids.length<=100&&b.ids.every(valid)&&new Set(b.ids).size===b.ids.length){
   if(b.action==="link"&&valid(b.clientId))result=await db.rpc("sh_admin_deal_link",{...actor,p_ids:b.ids,p_client:b.clientId});
   else if(["trash","restore"].includes(b.action)&&["deal","referral"].includes(b.kind))result=await db.rpc("sh_admin_deal_archive",{...actor,p_kind:b.kind,p_ids:b.ids,p_restore:b.action==="restore"});
   else return reply({error:"Invalid action"},400);
  }else if(b.action==="referral-save"&&valid(b.id)&&["pending","complete"].includes(b.status)&&[1000,5000].includes(b.amount)&&["pending","complete"].includes(b.expectedStatus)&&[1000,5000].includes(b.expectedAmount)){
   result=await db.rpc("sh_admin_referral_save",{...actor,p_id:b.id,p_status:b.status,p_amount:b.amount,p_expected_status:b.expectedStatus,p_expected_amount:b.expectedAmount});
  }else return reply({error:"Invalid request"},400);
  if(result.error)return reply({error:result.error.code==="P0001"?result.error.message:"Could not confirm change. Refresh and retry."},409);
  return reply(b.action==="page"||b.action==="options"?result.data:{result:result.data});
 }catch{return reply({error:"Deals service unavailable"},503);}
});
