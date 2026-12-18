import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../supabase/functions/admin-secret-vault/index.ts',import.meta.url),'utf8');
const sql=readFileSync(new URL('../sql/admin-secret-vault.sql',import.meta.url),'utf8');
const browser=readFileSync(new URL('../admin-secrets.js',import.meta.url),'utf8');
test('vault verifies identity and restricts database access',()=>{
  assert.match(src,/auth\.getUser\(/);
  assert.match(src,/owner\.data\?\.user_id !== user\.id/);
  assert.match(src,/permission\.data\?\.active !== true/);
  assert.match(sql,/enable row level security/g);
  assert.match(sql,/from public, anon, authenticated/);
  assert.match(sql,/v\.attempt_count < 10/);
  assert.match(src,/select\("id,title,created_at"\)/);
  assert.match(src,/admin_vault_attempt/);
});
test('vault clears displayed values and never writes local storage',()=>{
  assert.match(browser,/vaultResult'\)\.value = ''/);
  assert.match(browser,/setTimeout\(close,30000\)/);
  assert.match(browser,/visibilitychange/);
  assert.doesNotMatch(browser,/localStorage|sessionStorage/);
});
test('actual derivation and authenticated encryption reject wrong password or entry ID',async()=>{
  // Exercise the same Web Crypto code the Edge Function uses.
  const deriveSource=src.slice(src.indexOf('async function derive('),src.indexOf('Deno.serve'))
    .replace('password: string, salt: Uint8Array','password, salt');
  const enc=new TextEncoder(), unb64=s=>Uint8Array.from(atob(s), c=>c.charCodeAt(0));
  const pepper=crypto.getRandomValues(new Uint8Array(32));
  const need=()=>btoa(String.fromCharCode(...pepper));
  const derive=new Function('enc','unb64','need',deriveSource+'; return derive;')(enc,unb64,need);
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await derive('a unique long password',salt);
  const params={name:'AES-GCM',iv,additionalData:enc.encode('entry1')};
  const encrypted=await crypto.subtle.encrypt(params,key,enc.encode('test secret'));
  assert.equal(new TextDecoder().decode(await crypto.subtle.decrypt(params,key,encrypted)),'test secret');
  const wrong=await derive('another long password',salt);
  await assert.rejects(crypto.subtle.decrypt(params,wrong,encrypted));
  await assert.rejects(crypto.subtle.decrypt({...params,additionalData:enc.encode('entry2')},key,encrypted));
});

test('master gate runs before listing or decrypting',()=>{
  assert.match(src,/admin_vault_master_attempt/);
  assert.match(src,/matchesMaster\(body.masterPassword\)/);
  assert.ok(src.indexOf('validUnlock(body.unlockToken') < src.indexOf('const table = db.from("admin_secret_vault")'));
  assert.match(browser,/unlockToken = ''/);
  assert.match(browser,/visibilitychange.*lockVault/);
  const migration=readFileSync(new URL('../sql/admin-secret-vault-master.sql',import.meta.url),'utf8');
  assert.match(migration,/master_attempt_count < 10/);
  assert.match(migration,/from public, anon, authenticated/);
});
test('master password and token checks enforce validity, expiration, account, session and rotation',async()=>{
  const helpers=src.slice(src.indexOf('const MASTER_TTL_MS'),src.indexOf('function verifiedSessionId'))
    .replace(/: (string|number|unknown)(?=[,)])/g,'');
  const enc=new TextEncoder(), unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const b64=v=>btoa(String.fromCharCode(...v));
  const pepper=b64(crypto.getRandomValues(new Uint8Array(32)));
  let master='a distinct master password';
  const need=k=>k==='ADMIN_VAULT_PEPPER'?pepper:master;
  const {matchesMaster,mintUnlock,validUnlock}=new Function('enc','unb64','b64','need',helpers+'; return {matchesMaster,mintUnlock,validUnlock};')(enc,unb64,b64,need);
  assert.equal(await matchesMaster(master),true);
  assert.equal(await matchesMaster('incorrect password'),false);
  const {unlockToken}=await mintUnlock('owner','session');
  assert.equal(await validUnlock(unlockToken,'owner','session'),true);
  assert.equal(await validUnlock(unlockToken,'other','session'),false);
  assert.equal(await validUnlock(unlockToken,'owner','different'),false);
  assert.equal(await validUnlock('0.'+unlockToken.split('.')[1],'owner','session'),false);
  assert.equal(await validUnlock(unlockToken+'x','owner','session'),false);
  master='rotated master password';
  assert.equal(await validUnlock(unlockToken,'owner','session'),false);
});
