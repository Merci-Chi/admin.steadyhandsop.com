import {createClient} from "npm:@supabase/supabase-js@2.95.0";
import {listInvoices} from "./invoice-core.mjs";
const origin="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Content-Type":"application/json","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
async function invoices(){
 const token=Deno.env.get("SQUARE_ACCESS_TOKEN");
 if(!token)throw Error("Steady Hands Square access token is not configured.");
 if((Deno.env.get("SQUARE_ENVIRONMENT")||"production").toLowerCase()==="sandbox")throw Error("Square is set to sandbox; production invoices were not read.");
 const get=async(path:string)=>{
  const response=await fetch("https://connect.squareup.com"+path,{method:"GET",headers:{Authorization:"Bearer "+token,"Square-Version":"2026-12-16"},signal:AbortSignal.timeout(12000)});
  if(response.status===401||response.status===403)throw Error("Square invoice access denied. The Steady Hands production token needs INVOICES_READ and location access.");
  if(!response.ok)throw Error("Square invoice retrieval is unavailable. Retry later.");
  const data=await response.json();
  if(data.errors?.length)throw Error("Square could not verify invoice records.");
  return data;
 };
 return await listInvoices(get);
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 if(req.headers.has("origin")&&req.headers.get("origin")!==origin)return json({error:"Origin not allowed"},403);
 const auth=req.headers.get("authorization")||"";
 if(!/^Bearer\s+\S+$/i.test(auth))return json({error:"Sign in required"},401);
 try{
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error}=await db.auth.getUser(auth.replace(/^Bearer\s+/i,""));
  if(error||!user)return json({error:"Sign in required"},401);
  const p=await db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle();
  if(p.error||p.data?.active!==true||String(p.data?.role).toUpperCase()!=="ADMIN")return json({error:"Active administrator access required"},403);
  const b=await req.json().catch(()=>null);
  if(b?.action==="receipts"){
   const items=[];
   for(let offset=0;;offset+=500){
    const r=await db.rpc("sh_admin_finance_receipt_states").order("payment_id").range(offset,offset+499);
    if(r.error||!Array.isArray(r.data))return json({ok:false,message:"Receipt delivery metadata unavailable."});
    items.push(...r.data);if(r.data.length<500)break;
   }
   return json({ok:true,items});
  }
  if(b?.action!=="invoices")return json({error:"Invalid request"},400);
  try{return json({ok:true,items:await invoices(),checked_at:new Date().toISOString()});}
  catch(e){return json({ok:false,message:e instanceof Error?e.message:"Square invoice access unavailable."});}
 }catch{return json({error:"Finance integration unavailable"},503);}
});
