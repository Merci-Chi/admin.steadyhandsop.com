import {createClient} from "npm:@supabase/supabase-js@2.95.0";
import {validIds,verifySubscriptions} from "./subscription-core.mjs";
const origin="https://admin.steadyhandsop.com";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store, private","Content-Type":"application/json","Vary":"Origin"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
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
  const body=await req.json().catch(()=>null);
  if(body?.action!=="verify"||!validIds(body?.ids))return json({error:"Invalid subscription verification request"},400);
  const token=Deno.env.get("SQUARE_ACCESS_TOKEN");
  if(!token)return json({ok:false,message:"Steady Hands Square access is not configured."});
  if((Deno.env.get("SQUARE_ENVIRONMENT")||"production").toLowerCase()!=="production")return json({ok:false,message:"Square production access is not configured."});
  const known=new Map<string,string[]>();
  for(let offset=0;;offset+=500){
   const r=await db.from("square").select("id,subscriptionid,customerid").in("subscriptionid",body.ids).order("id").range(offset,offset+499);
   if(r.error||!Array.isArray(r.data))return json({ok:false,message:"Recorded subscription references unavailable."});
   for(const row of r.data){const id=String(row.subscriptionid);if(!known.has(id))known.set(id,[]);if(row.customerid&&!known.get(id)!.includes(String(row.customerid)))known.get(id)!.push(String(row.customerid))}
   if(r.data.length<500)break;
  }
  const read=async(path:string)=>{
   const response=await fetch("https://connect.squareup.com"+path,{method:"GET",headers:{Authorization:"Bearer "+token,"Square-Version":"2026-12-16"},signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw Error("Read unavailable");
   const data=await response.json();if(data.errors?.length)throw Error("Read unavailable");return data;
  };
  return json({ok:true,items:await verifySubscriptions(body.ids,known,read)});
 }catch{return json({error:"Subscription verification unavailable"},503)}
});
