import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const origin = 'https://admin.steadyhandsop.com';
const cors = {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Vary':'Origin'};
const reply = (body:unknown,status=200) => new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const safeLink = (value:unknown) => {
  try { const url=new URL(String(value));return url.protocol==='https:'&&!url.username&&!url.password&&['square.link','squareup.com','square.site'].some(host=>url.hostname===host||url.hostname.endsWith('.'+host))?url.href:''; } catch { return ''; }
};
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(req.headers.get('origin')!==origin)return reply({error:'Origin not allowed'},403);
  try {
    const token=req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if(!token)return reply({error:'Sign in required'},401);
    const base=Deno.env.get('SUPABASE_URL')!;
    const db=createClient(base,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:{user},error:authError}=await db.auth.getUser(token);
    if(authError||!user)return reply({error:'Sign in required'},401);
    const perm=await db.from('team_permissions').select('role,active').eq('user_id',user.id).maybeSingle();
    if(perm.error||perm.data?.role!=='ADMIN'||perm.data.active!==true)return reply({error:'Active administrator access required'},403);
    const b=await req.json().catch(()=>null);
    const requestId=String(b?.request_id||''),clientId=String(b?.client_id||''),email=String(b?.email||'').trim().toLowerCase(),purpose=String(b?.purpose||'').trim(),amount=b?.amount_cents;
    if(b?.action!=='create'||!uuid.test(requestId)||!uuid.test(clientId)||!Number.isSafeInteger(amount)||amount<1||amount>1000000||!purpose||purpose.length>120||/[\x00-\x1f\x7f]/.test(purpose)||email.length>254||!/^\S+@\S+\.\S+$/.test(email))return reply({error:'Choose a linked client, a payment description, and $0.01–$10,000.00.'},400);
    const profile=await db.from('admin_client_records').select('id,contact_name,company_name,phone').eq('id',clientId).is('deleted_at',null).maybeSingle();
    if(profile.error||!profile.data)return reply({error:'Client profile unavailable.'},409);
    // The directory resolves only exact, active, unsuppressed client addresses.
    const verified=await fetch(base+'/functions/v1/admin-client-directory',{method:'POST',headers:{Authorization:'Bearer '+token,apikey:Deno.env.get('SUPABASE_ANON_KEY')!,'Content-Type':'application/json'},body:JSON.stringify({action:'resolve-recipients',recipients:[{source:'client',id:clientId,email}]})});
    const contacts=await verified.json();
    if(!verified.ok||!contacts.items?.some((r:any)=>r.source==='client'&&r.id===clientId&&r.email===email))return reply({error:'Recipient is no longer verified for this client.'},409);
    const access=Deno.env.get('SQUARE_ACCESS_TOKEN'),location=Deno.env.get('SQUARE_LOCATION_ID');
    if(!access||!location||Deno.env.get('SQUARE_ENVIRONMENT')==='sandbox')return reply({error:'Live Square checkout is not configured.'},503);
    const meta={admin_payment_link:true,client_id:clientId,recipient:email,purpose,created_by:user.id};
    const reserve=await db.from('square').upsert({id:requestId,source:'admin_payment_link',sourceid:requestId,name:profile.data.contact_name||'',company:profile.data.company_name||'',email,phone:profile.data.phone||'',plan:purpose,amount,currency:'USD',cadence:'ONE_TIME',status:'CREATING',original:meta},{onConflict:'id',ignoreDuplicates:true});
    if(reserve.error)return reply({error:'Could not reserve the payment request. Retry the same request.'},503);
    const existing=await db.from('square').select('id,source,sourceid,status,amount,currency,original').eq('id',requestId).single();
    const row=existing.data;
    if(existing.error||!row||row.source!=='admin_payment_link'||row.sourceid!==requestId||row.original?.client_id!==clientId||row.original?.recipient!==email||row.original?.purpose!==purpose||row.original?.created_by!==user.id||Number(row.amount)!==amount||row.currency!=='USD')return reply({error:'Payment request conflicts with another record.'},409);
    // Explicit relationship, never match by name or payment amount.
    const linked=await db.from('admin_client_links').upsert({source:'square_record',external_id:requestId,client_id:clientId,linked_by:user.id,is_primary:false},{onConflict:'source,external_id',ignoreDuplicates:true});
    const confirmed=await db.from('admin_client_links').select('client_id').eq('source','square_record').eq('external_id',requestId).maybeSingle();
    if(linked.error||confirmed.error||confirmed.data?.client_id!==clientId)return reply({error:'Could not verify the client relationship. Retry the same request.'},409);
    const cached=safeLink(row.original?.checkout_url);
    if(row.status==='PENDING'&&cached)return reply({request_id:requestId,url:cached,amount_cents:amount});
    if(row.status!=='CREATING')return reply({error:'This payment request is no longer pending.'},409);
    const response=await fetch('https://connect.squareup.com/v2/online-checkout/payment-links',{method:'POST',headers:{Authorization:'Bearer '+access,'Square-Version':Deno.env.get('SQUARE_VERSION')||'2026-08-19','Content-Type':'application/json'},body:JSON.stringify({idempotency_key:requestId,description:purpose,quick_pay:{name:purpose,price_money:{amount,currency:'USD'},location_id:location},checkout_options:{ask_for_shipping_address:false},pre_populated_data:{buyer_email:email}})});
    const result=await response.json();
    const link=result.payment_link,url=safeLink(link?.url);
    if(!response.ok||!url||!link?.order_id||!link?.id)return reply({error:'Square could not generate a checkout link. Retry this same request; no payment was recorded.'},502);
    const saved=await db.from('square').update({status:'PENDING',checkoutid:link.id,original:{...meta,orderid:link.order_id,paymentlinkid:link.id,checkout_url:url},updated:new Date().toISOString()}).eq('id',requestId).eq('status','CREATING').select('status').maybeSingle();
    if(saved.error)return reply({error:'Square created the link but recording failed. Retry this same request.'},503);
    if(!saved.data){
      const current=await db.from('square').select('status,original').eq('id',requestId).single();
      if(current.error||current.data?.status!=='PENDING'||safeLink(current.data.original?.checkout_url)!==url)return reply({error:'Payment request changed. Check Payments.'},409);
    }
    return reply({request_id:requestId,url,amount_cents:amount});
  } catch(e) {
    console.error('admin-client-payment-link:',e instanceof Error?e.name:'unknown');
    return reply({error:'Payment-link service unavailable. Retry the same request.'},503);
  }
});
