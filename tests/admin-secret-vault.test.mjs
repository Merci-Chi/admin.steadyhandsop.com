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
