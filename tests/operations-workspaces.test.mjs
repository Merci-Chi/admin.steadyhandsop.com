import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ctx={window:{},Date,Intl,URL};vm.createContext(ctx);vm.runInContext(read('admin-ops-workspace.js'),ctx);
const core=ctx.window.SHOperationsCore,now='2026-12-29T18:00:00Z';
const js=x=>JSON.parse(JSON.stringify(x));
test('Pacific date boundaries, date-only values, and calendar periods are deterministic',()=>{
 assert.equal(core.keyDate('2026-12-30T01:30:00Z'),'2026-12-29');
 assert.equal(core.keyDate('2026-12-30'),'2026-12-30');
 assert.deepEqual(js(core.period('last-week','2026-12-29')),['2026-12-20','2026-12-26']);
 assert.deepEqual(js(core.period('last-month','2026-12-29')),['2026-11-01','2026-11-30']);
 assert.equal(core.period('custom','2026-12-29','2026-12-20','2026-12-19'),null);
 assert.equal(core.due('2026-12-29',now),true);
 assert.equal(core.due('2026-12-29T23:00:00Z',now),false);
});
test('follow-ups distinguish undated callbacks, past schedules and pipeline entries without inventing dates',()=>{
 const rows=core.build('follow-ups',{callbacks:[{id:'a',company:'Example',stage:'callback'},{id:'blocked',stage:'callback',outcome:'Do Not Call'},{id:'archived',stage:'callback',admin_archived:true}],scheduled:[{id:'b',crm_id:'a',starts_at:'2026-12-20T21:00:00Z',user_id:'u'}],pipeline:[{id:'p',crm_id:'other',company_name:'Pipeline'}]},now);
 assert.equal(rows.length,3);assert.equal(rows[0].status,'Needs scheduling');assert.equal(rows[0].when,'');
 assert.equal(rows[1].status,'Past scheduled');assert.equal(rows[1].path,'leads.html?record=a');assert.equal(rows[2].source,'Pipeline follow-up');assert.equal(rows[2].schedulable,false);
});
test('only exact dated lead + owner duplicates collapse and their source IDs remain accessible',()=>{
 const when='2026-12-29T22:00:00Z',raw={callbacks:[{id:'a',stage:'callback',callback_owner_id:'u',callbackat:when}],scheduled:[{id:'b',crm_id:'a',user_id:'u',starts_at:when},{id:'c',crm_id:'a',user_id:'other',starts_at:when}]};
 const r=core.build('follow-ups',raw,now);assert.equal(r.length,2);assert.equal(r[0].related[0].id,'b');
 raw.callbacks[0].callback_owner_id=null;raw.callbacks[0].assigned_user_id='u';assert.equal(core.build('follow-ups',raw,now).length,3);
});
test('calendar uses only actual dates and latest active subscription charged-through date',()=>{
 const r=core.build('company-calendar',{callbacks:[{id:'undated',stage:'callback'}],tasks:[{id:'t',due_at:'2026-12-30',status:'open'},{id:'done',due_at:'2026-12-30',status:'done'}],bookings:[{id:'booking',start_at:'2026-12-31T18:00:00Z',status:'confirmed'},{id:'cancelled',start_at:'2026-12-31T18:00:00Z',status:'cancelled'}],square:[{id:'old',subscriptionid:'s',status:'ACTIVE',chargedthrough:'2026-12-01',updated:'2026-12-01'},{id:'new',subscriptionid:'s',status:'ACTIVE',chargedthrough:'2027-01-01',updated:'2026-12-29'}]},now);
 assert.deepEqual(js(r.map(x=>x.id)),['t','booking','new']);assert.equal(r[2].status,'Charged through');assert.equal(r[2].path,'finance-subscriptions.html?record=s');
});
test('documents link only exact identities or associated Square IDs and reject conflicts',()=>{
 const raw={agreements:[{id:'a',name:'Same name',userid:'u',signed:now},{id:'b',name:'Same name',signed:now}],clients:[{id:'c1',portal_user_id:'u',company_name:'Verified'},{id:'c2',company_name:'Same name'}],links:[{client_id:'c2',source:'square_customer',external_id:'sq'}],squareDocs:[{id:'sqrow',agreementid:'b',customerid:'sq'}]};
 let r=core.build('client-documents',raw,now);assert.equal(r[0].clientId,'c1');assert.equal(r[1].clientId,'c2');assert.equal(r[0].path,'clients.html?client=c1#agreements');
 raw.squareDocs.push({id:'other',agreementid:'a',customerid:'sq'});r=core.build('client-documents',raw,now);assert.equal(r[0].clientId,'');assert.equal(r[0].relation,'Conflicting client links');assert.equal(r[0].path,'');
 raw.squareDocs=[];assert.equal(core.build('client-documents',raw,now)[1].clientId,'');
});
test('document previews accept safe PNG, https links and escaped text, not arbitrary signature content',()=>{
 assert.equal(core.safeDocument('data:image/png;base64,YWJj',true).type,'image');
 assert.equal(core.safeDocument('javascript:alert(1)',true).type,'invalid');
 assert.equal(core.safeDocument('https://example.com/doc',false).type,'link');
 assert.equal(core.safeDocument('https://user:pass@example.com/doc',false).type,'text');
 assert.equal(core.safeDocument('<script>x</script>',false).type,'text');
});
test('three workspaces use shared CSS, shared selection, compact markup, and selected-only content',()=>{
 for(const p of ['company-calendar','follow-ups','client-documents']){
 const h=read(p+'.html');assert.match(h,/admin-ops-workspace\.js\?v=/);assert.match(h,/bulk-selection\.js/);assert.match(h,/id="owDetail" hidden/);assert.match(h,/<option>25<\/option><option>50<\/option><option>100<\/option>/);assert.match(h,/id="owSelectPage"/);
 }
 assert.match(read('admin-ops-workspace.js'),/select\(field\)\.eq\('id',x.id\)/);assert.match(read('admin-ops-workspace.js'),/g!==s.detailGen/);
});
test('linked scheduling verifies suppression, current sales eligibility and an existing future schedule before writing',()=>{
 const s=read('admin-call-management.js');assert.match(s,/requestedLead=new URLSearchParams\(location.search\).get\('lead'\)/);assert.match(s,/await verifiedLead\(c,id\)/);assert.match(s,/existing.data\?\.length/);assert.match(s,/!eligible\(p.data\)/);assert.match(s,/admin_assign_outreach_followup/);
});
