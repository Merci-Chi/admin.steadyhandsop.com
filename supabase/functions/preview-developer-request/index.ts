import {createClient} from "npm:@supabase/supabase-js@2";
const origins=new Set(["https://steadyhandsop.com","https://www.steadyhandsop.com"]);
const names:Record<string,string>={"ankajewelry":"Anka Jewelry","24hrtireservice":"24 HR Mobile Tire Service","debbyscrew":"Debby's Crew LLC","greenhousewaterheaters":"Green House Water Heaters","llantera-yeyass":"Llantera Yeyass","kssambap":"K-Ssambap","eljefedejalisco":"El Jefe de Jalisco","vividtees":"Vivid Apparel N Custom Engraving"};
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://steadyhandsop.com","Access-Control-Allow-Headers":"apikey,content-type,authorization,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
 const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(!origins.has(origin))return json({error:"Origin not allowed."},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 try{
 const raw=await req.text();if(raw.length>16000)return json({error:"Message is too long."},413);
 const b=JSON.parse(raw);if(!b||typeof b!=="object"||b.website)return json({error:"Unable to send request."},400);
 const trim=(v:unknown)=>typeof v==="string"?v.trim():"";
 const site=trim(b.site),name=trim(b.fullName),method=trim(b.method),contact=trim(b.contact),message=trim(b.message);
 if(!uuid.test(trim(b.requestId))||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(site)||!name||name.length>120||!message||message.length>3000||!["email","text"].includes(method)||!contact||contact.length>254)return json({error:"Please complete all required fields."},400);
 if(method==="email"&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))return json({error:"Enter a valid email address."},400);
 if(method==="text"&&!/^\+?\d{7,15}$/.test(contact.replace(/[\s().-]/g,"")))return json({error:"Enter a valid phone number."},400);
 const check=await fetch("https://steadyhandsop.com/sites/"+encodeURIComponent(site)+"/index.html",{method:"HEAD",signal:AbortSignal.timeout(7000)});if(!check.ok)return json({error:"Website preview not found."},400);
 const business=trim(b.businessName);if(!business||business.length>160)return json({error:"Enter a valid business name."},400);
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,url=Deno.env.get("SUPABASE_URL")!;
 const ip=req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
 const hmac=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",hmac,new TextEncoder().encode(ip))),x=>x.toString(16).padStart(2,"0")).join("");
 const db=createClient(url,key,{auth:{persistSession:false}});
 const {data,error}=await db.rpc("submit_preview_developer_request",{p_id:b.requestId,p_site:site,p_business:business,p_name:name,p_method:method,p_contact:contact,p_message:message,p_fingerprint:fingerprint});
 if(error)return json({error:"Unable to save your message. Please try again."},500);
 if(data==="rate_limited")return json({error:"Too many requests. Please try again later."},429);
 return json({ok:data==="ok"});
 }catch{return json({error:"Unable to send your message. Please try again."},500)}
});
