import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function load(){const w={};const c=vm.createContext({window:w,Intl,Date,URL,URLSearchParams});for(const f of ['admin-alerts.js','admin-action-center.js','admin-ops-workspace.js','admin-category-hubs.js'])vm.runInContext(read(f),c);return w.SHCategoryHubsCore;}
test('every rail category has its owning destination and Performance is only a shortcut',()=>{
 const H=load();
 assert.equal(Object.keys(H.groups).length,9);
 assert.equal(H.panels.performance.href,'activity.html');
 assert.equal(H.panels.performance.load,null);
 for(const group of Object.values(H.groups))for(const key of group.keys){const p=H.panels[key];assert.ok(p);assert.ok(p.href.endsWith('.html')||p.href.includes('.html#'));assert.ok(p.title);}
 assert.ok(H.groups.dashboard.keys.includes('action'));assert.ok(H.groups.dashboard.keys.includes('calendar'));assert.ok(H.groups.dashboard.keys.includes('analytics'));
});
test('bounded previews require successful source and do not invent count when absent',async()=>{
 const H=load();const calls=[];const c={from(t){calls.push(t);return {select(f,o){calls.push([f,o]);return this},order(){return this},limit(n){calls.push(n);return Promise.resolve({data:[{id:'a'}],count:null,error:null})}}}};
 const r=await H.read(c,'table','id');assert.equal(r.count,null);assert.equal(r.records.length,1);assert.equal(calls.at(-1),5);
 const error={from(){return {select(){return this},order(){return this},limit(){return Promise.resolve({data:[],error:{message:'denied'}})}}}};
 await assert.rejects(H.read(error,'table','id'),/Source unavailable/);
});
test('Pacific boundaries handle winter and summer time, and deleted records are excluded',()=>{
 const H=load();assert.equal(H.midnight('2026-12-30').toISOString(),'2026-12-30T08:00:00.000Z');assert.equal(H.midnight('2026-07-01').toISOString(),'2026-07-01T07:00:00.000Z');
 assert.equal(H.complete({admin_deleted_at:'2026-12-29'}),false);assert.equal(H.complete({context:{trashed:true}}),false);assert.equal(H.complete({id:'real'}),true);
});
test('action center uses live owning sources and marks partial results unavailable',async()=>{
 const H=load();
 function client(error=false){return {from(){return {select(){return this},is(){return this},in(){return this},order(){return this},range(){return Promise.resolve(error?{error:{message:'denied'}}:{data:[{id:'1',company_name:'Verified source',status:'new',created_at:'2026-12-29T00:00:00Z'}]})}}}}}
 const ok=await H.attention({c:client(),now:new Date('2026-12-30'),actor:'admin'},['requests.html']);assert.equal(ok.count,2);assert.ok(ok.rows.some(r=>r.href.includes('website%3A1')));
 const fail=await H.attention({c:client(true),now:new Date('2026-12-30'),actor:'admin'},['requests.html']);assert.equal(fail.count,null);assert.equal(fail.partial,true);
});
