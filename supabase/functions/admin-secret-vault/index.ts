import { createClient } from "npm:@supabase/supabase-js@2.57.4";

const ORIGIN = "https://admin.steadyhandsop.com";
const OWNER_EMAIL = "kiara@steadyhandsop.com";
const headers = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private, max-age=0",
  "Pragma": "no-cache",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const need = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error("configuration");
  return value;
};
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (value: Uint8Array) => btoa(Array.from(value, b => String.fromCharCode(b)).join(""));
const unb64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const aad = (owner: string, id: string) => enc.encode("admin-vault-v1:" + owner + ":" + id);

const MASTER_TTL_MS = 5 * 60 * 1000;

async function masterKey() {
  const pepper = unb64(need("ADMIN_VAULT_PEPPER"));
  const master = need("ADMIN_VAULT_PASSWORD");
  if (pepper.length !== 32 || master.length < 12 || master.length > 256) throw new Error("configuration");
  const root = await crypto.subtle.importKey("raw", pepper, {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const material = await crypto.subtle.sign("HMAC",root,enc.encode("vault-master-key-v1:" + master));
  return crypto.subtle.importKey("raw",material,{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}

async function matchesMaster(password: string) {
  const key = await masterKey();
  const expected = await crypto.subtle.sign("HMAC",key,enc.encode("verify:" + need("ADMIN_VAULT_PASSWORD")));
  return crypto.subtle.verify("HMAC",key,expected,enc.encode("verify:" + password));
}

const tokenPayload = (uid: string, sessionId: string, expiry: number) =>
  enc.encode(JSON.stringify(["vault-unlock-v1",uid,sessionId,expiry]));

async function mintUnlock(uid: string, sessionId: string) {
  const expiresAt = Date.now() + MASTER_TTL_MS;
  const signature = await crypto.subtle.sign("HMAC",await masterKey(),tokenPayload(uid,sessionId,expiresAt));
  return {unlockToken: expiresAt + "." + b64(new Uint8Array(signature)), expiresAt};
}

async function validUnlock(token: unknown, uid: string, sessionId: string) {
  if (typeof token !== "string" || token.length > 100) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d{13}$/.test(parts[0])) return false;
  const expiry = Number(parts[0]);
  if (expiry <= Date.now() || expiry > Date.now() + MASTER_TTL_MS) return false;
  let signature;
  try { signature = unb64(parts[1]); } catch { return false; }
  if (signature.length !== 32) return false;
  return crypto.subtle.verify("HMAC",await masterKey(),signature,tokenPayload(uid,sessionId,expiry));
}

function verifiedSessionId(jwt: string) {
  // Only called after Auth getUser validates this same JWT.
  try {
    const payload = JSON.parse(atob(jwt.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
    return typeof payload.session_id === "string" && uuid.test(payload.session_id) ? payload.session_id : null;
  } catch { return null; }
}

async function derive(password: string, salt: Uint8Array) {
  // Independent random server pepper plus per-entry password and random salt.
  const pepper = unb64(need("ADMIN_VAULT_PEPPER"));
  if (pepper.length !== 32) throw new Error("configuration");
  const hmac = await crypto.subtle.importKey("raw", pepper, {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  const material = await crypto.subtle.sign("HMAC", hmac, enc.encode(password));
  const base = await crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2", salt, iterations:600000, hash:"SHA-256"},
    base, {name:"AES-GCM", length:256}, false, ["encrypt","decrypt"]);
}

Deno.serve(async (req) => {
  if (req.headers.get("origin") !== ORIGIN) return json({error:"Origin not allowed."}, 403);
  if (req.method === "OPTIONS") return new Response(null, {status:204, headers});
  if (req.method !== "POST") return json({error:"Method not allowed."}, 405);
  try {
    const auth = req.headers.get("authorization") || "";
    if (!/^Bearer\s+\S+$/i.test(auth)) return json({error:"Sign in required."}, 401);
    const db = createClient(need("SUPABASE_URL"), need("SUPABASE_SERVICE_ROLE_KEY"), {
      auth:{persistSession:false, autoRefreshToken:false},
    });
    const jwt = auth.replace(/^Bearer\s+/i, "");
    const {data:{user}, error:authError} = await db.auth.getUser(jwt);
    if (authError || !user) return json({error:"Sign in required."}, 401);
    if (user.email?.toLowerCase() !== OWNER_EMAIL || !user.email_confirmed_at)
      return json({error:"Access denied."}, 403);
    const [owner, permission] = await Promise.all([
      db.from("admin_vault_owner").select("user_id").eq("singleton",true).maybeSingle(),
      db.from("team_permissions").select("role,active").eq("user_id",user.id).maybeSingle(),
    ]);
    if (owner.error || permission.error) throw new Error("authorization");
    if (owner.data?.user_id !== user.id || permission.data?.active !== true ||
        String(permission.data?.role).toUpperCase() !== "ADMIN")
      return json({error:"Access denied."},403);

    // Bound the request before parsing, never log passwords, values, or request bodies.
    const raw = await req.text();
    if (raw.length > 40000) return json({error:"Request too large."},413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({error:"Invalid request."},400); }
    if (!body || typeof body !== "object") return json({error:"Invalid request."},400);
    const sessionId = verifiedSessionId(jwt);
    if (!sessionId) return json({error:"Sign in again."},401);

    if (body.action === "website-trash-list") {
      const offset=Math.max(0,Math.min(2147480000,Math.floor(Number(body.offset)||0)));
      if (body.clientId!=null&&(typeof body.clientId!=="string"||!uuid.test(body.clientId))) return json({error:"Invalid client."},400);
      let query=db.from("admin_client_websites")
        .select("id,client_id,company_name,site_url,domain_name,parent_website_id,deleted_at,deletion_batch")
        .not("deleted_at","is",null);
      if(body.clientId)query=query.eq("client_id",body.clientId);
      const {data,error}=await query.order("deleted_at",{ascending:false}).order("id").range(offset,offset+99);
      if(error)return json({error:"Website Trash unavailable."},503);
      return json({items:data,more:data.length===100});
    }
    if (["unlock","agreement-trash","agreement-restore","client-trash","client-restore","website-trash","website-restore","deal-purge"].includes(body.action)) {
      if (typeof body.masterPassword !== "string" || !body.masterPassword.length ||
          body.masterPassword.length > 256) return json({error:"Enter your master password."},400);
      const {data: reserved,error: attemptError} = await db.rpc("admin_vault_master_attempt",{p_owner:user.id});
      if (attemptError) throw new Error("database");
      if (reserved !== true) return json({error:"Too many unlock attempts. Wait 10 minutes."},429);
      if (!(await matchesMaster(body.masterPassword))) return json({error:"Incorrect master password."},403);
      if (body.action === "deal-purge") {
        if (typeof body.dealId !== "string" || !uuid.test(body.dealId)) return json({error:"Select a deal."},400);
        const result=await db.rpc("sh_admin_deal_purge",{p_actor:user.id,p_id:body.dealId});
        if(result.error || result.data!==1) return json({error:result.error?.code==="P0001"?result.error.message:"Deletion not confirmed."},409);
        return json({ok:true,count:result.data});
      }
      if (body.action === "client-trash" || body.action === "client-restore") {
        if (typeof body.clientId !== "string" || !uuid.test(body.clientId)) return json({error:"Select a client."},400);
        const result=await db.rpc("sh_admin_client_trash",{p_actor:user.id,p_client:body.clientId,p_restore:body.action==="client-restore"});
        if(result.error || result.data!==1) return json({error:"Client change not confirmed. Refresh and try again."},409);
        return json({ok:true,count:result.data});
      }
      if (body.action === "website-trash" || body.action === "website-restore") {
        if (typeof body.websiteId !== "string" || !uuid.test(body.websiteId)
            || !Array.isArray(body.expectedIds) || body.expectedIds.length<1 || body.expectedIds.length>500
            || body.expectedIds.some((id: unknown)=>typeof id!=="string" || !uuid.test(id)))
          return json({error:"Select valid websites to move or restore."},400);
        const result=await db.rpc("sh_admin_website_trash",{p_actor:user.id,p_website:body.websiteId,
          p_restore:body.action==="website-restore",p_expected:body.expectedIds});
        if(result.error || result.data!==body.expectedIds.length)
          return json({error:result.error?.code==="P0001"?result.error.message:"Website change not confirmed. Refresh and try again."},409);
        return json({ok:true,count:result.data});
      }
      if (body.action !== "unlock") {
        if (!Array.isArray(body.records) || body.records.length < 1 || body.records.length > 100) return json({error:"Select 1–100 agreements."},400);
        const result=await db.rpc("sh_admin_agreement_trash",{p_actor:user.id,p_records:body.records,p_restore:body.action==="agreement-restore"});
        if(result.error) return json({error:"Agreement change not confirmed. Refresh and try again."},409);
        return json({ok:true,count:result.data});
      }
      return json(await mintUnlock(user.id,sessionId));
    }

    // Every other operation requires a current, account-and-session-bound unlock token.
    if (!(await validUnlock(body.unlockToken,user.id,sessionId)))
      return json({error:"Vault locked. Enter your master password."},423);

    const table = db.from("admin_secret_vault");
    if (body.action === "list") {
      const {data,error} = await table.select("id,title,created_at")
        .eq("owner_id",user.id).order("created_at",{ascending:false});
      if (error) throw new Error("database");
      return json({rows:data});
    }
    const password = body.password;
    if (typeof password !== "string" || password.length < 12 || password.length > 256)
      return json({error:"Enter a password between 12 and 256 characters."},400);

    if (body.action === "add") {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const secret = body.secret;
      if (!title || title.length > 120 || typeof secret !== "string" || !secret.length || secret.length > 8000)
        return json({error:"Enter a name and secret (up to 8,000 characters)."},400);
      const id = crypto.randomUUID();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await derive(password,salt);
      const ciphertext = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(user.id,id)},key,enc.encode(secret));
      const {error} = await table.insert({id,owner_id:user.id,title,salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))});
      if (error) throw new Error("database");
      return json({ok:true},201);
    }

    if (!["reveal","delete"].includes(body.action) || typeof body.id !== "string" || !uuid.test(body.id))
      return json({error:"Invalid request."},400);
    const {data,error} = await db.rpc("admin_vault_attempt",{p_id:body.id,p_owner:user.id});
    if (error) throw new Error("database");
    const row = data?.[0];
    if (!row) return json({error:"Entry unavailable or attempt limit reached. Wait 10 minutes."},429);
    const key = await derive(password,unb64(row.salt));
    let plaintext: ArrayBuffer;
    try {
      plaintext = await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(row.iv),additionalData:aad(user.id,body.id)},key,unb64(row.ciphertext));
    } catch { return json({error:"Incorrect password or unable to decrypt this entry."},403); }
    if (body.action === "delete") {
      const {error} = await table.delete().eq("id",body.id).eq("owner_id",user.id);
      if (error) throw new Error("database");
      return json({ok:true});
    }
    return json({secret:dec.decode(plaintext)});
  } catch {
    return json({error:"Vault unavailable. Check the database and Edge Function configuration."},503);
  }
});
