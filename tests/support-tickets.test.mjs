import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const ctx={};vm.createContext(ctx);vm.runInContext(readFileSync('ops-period.js','utf8'),ctx);vm.runInContext(readFileSync('support-tickets.js','utf8'),ctx);
const s=ctx.SHSupportTicketsCore,p=ctx.SHOpsPeriod;
const ticket={id:'abc',reference:'e45aa815-0000-0000-0000-000000000000',support_code:'E45AA815',source:'reported',error_code:'message_missing',operation:'get',mailbox_email:'test@steadyhandsop.com',app_key:'email',status:'resolved',priority:'low',created_at:'2026-12-29T10:00:00Z',updated_at:'2026-12-29T10:00:00Z'};
const open={...ticket,id:'def',reference:'01234567-0000-0000-0000-000000000000',support_code:'01234567',app_key:'portal',source:'reported',status:'open',priority:'high',error_code:'app_runtime'};
const trash={...open,id:'ghi',support_code:'89ABCDEF',deleted_at:'2026-12-29T11:00:00Z'};
const rows=[ticket,open,trash];
const plain=x=>JSON.parse(JSON.stringify(x));
test('support workspace filters by code, reference, site, source, priority, status, date and excludes Trash',()=>{
 assert.deepEqual(plain(s.counts(rows)),{all:2,open:1,in_progress:0,resolved:1,trash:1});
 assert.deepEqual(plain(s.filterRows(rows,{...s.defaults,search:'Support code: E45AA815.'},p).map(r=>r.id)),['abc']);
 assert.equal(s.filterRows(rows,{...s.defaults,search:ticket.reference},p).length,1);
 assert.equal(s.filterRows(rows,{...s.defaults,app:'portal',source:'automatic',priority:'high'},p).length,1);
 assert.equal(s.filterRows(rows,{...s.defaults,tab:'trash'},p).length,1);
 assert.equal(s.filterRows(rows,{...s.defaults,period:'custom',from:'2026-01-01',to:'2026-01-31'},p).length,0);
});
test('edits and Trash never alter original diagnostic fields',()=>{
 assert.deepEqual(plain(s.patchFor('edit',{status:'resolved',priority:'high',admin_note:'note',support_code:'bad'})),{status:'resolved',priority:'high',admin_note:'note'});
 assert.deepEqual(plain(s.patchFor('trash',{},'date')),{deleted_at:'date'});
 assert.deepEqual(plain(s.patchFor('restore')),{deleted_at:null});
 assert.throws(()=>s.patchFor('edit',{admin_note:'x'.repeat(4001)}));
});
test('each edit compares current version and refuses overwriting changed tickets',async()=>{
 const calls=[];const db={from(table){assert.equal(table,'sh_email_support_tickets');let id;const q={update(v){calls.push(['update',plain(v)]);return q},eq(k,v){if(k==='id')id=v;calls.push([k,v]);return q},is(k,v){calls.push([k,v]);return q},select(){return q},maybeSingle(){return {data:id==='abc'?{id}:null,error:null}}};return q}};
 const result=await s.writeBatch(db,[ticket,open],'edit',{status:'open'});
 assert.deepEqual(plain(result),{changed:1,failed:['01234567']});assert(calls.some(([k,v])=>k==='updated_at'&&v===ticket.updated_at));
});
test('sidebar alerts only open non-trashed tickets; high priorities route to Action Center',()=>{
 const a=readFileSync('admin-alerts.js','utf8'),o=readFileSync('admin-operations.js','utf8');
 assert.match(a,/sh_email_support_tickets',q=>q\.is\('deleted_at',null\)\.or\('status.eq.open,and\(status.eq.in_progress,priority.eq.high\)'\)/);
 assert.match(readFileSync('admin-action-center.js','utf8'),/case 'sh_email_support_tickets'/);
});
test('reporter uses explicit bounded diagnostic fields, no raw error data',()=>{
 const script=readFileSync('support-reporter.js','utf8'),edge=readFileSync('supabase/functions/sh-support-report/index.ts','utf8');
 assert(script.includes('JSON.stringify({operation,error,manual})'));assert(!script.includes('localStorage'));assert(!script.includes('e.message,'));
 assert(edge.includes("Object.keys(body).some"));assert(edge.includes("db.auth.getUser"));assert(edge.includes('!user&&!body.manual'));
});
