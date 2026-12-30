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
test('each landing page renders each owning section exactly once and leaves Performance as a shortcut',()=>{
 const H=load();
 for(const g of Object.values(H.groups)){
  assert.equal(new Set(g.keys).size,g.keys.length);
  assert.equal(g.layout.flat().some(k=>k==='performance'||k==='secrets'),false);
  for(const k of g.layout.flat())assert.equal(typeof H.panels[k].load,'function');
 }
 assert.deepEqual([...H.groups.dashboard.layout.flat()],['analytics','action','calendar','finance']);
 assert.ok(!read('index.html').includes('adminCallingForm'));
 assert.ok(read('phones.html').includes('adminCallingForm'));
 assert.ok(!read('index.html').includes('shHubMetrics'));
 assert.ok(!read('category.html').includes('shHubMetrics'));
});
test('visual previews escape source fields, show exact counts once and avoid empty client columns or duplicate links',()=>{
 const H=load(),r={count:91,rows:[{cells:['<record>','contact@example.test','Active'],href:'clients.html?client=123',clientId:'123'}]};
 const html=H.panelMarkup('clients',r);
 assert.equal((html.match(/>91</g)||[]).length,1);
 assert.ok(html.includes('&lt;record&gt;'));
 assert.ok(html.includes('tone-good'));
 assert.ok(!html.includes('Open linked client'));
 assert.ok(!html.includes('<th scope="col"><span class="sr-only">Client'));
 assert.ok(!H.panelMarkup('clients',{...r,partial:true}).includes('>91<'));
 assert.ok(H.panelMarkup('clients',{error:true}).includes('Retry'));
 assert.equal(H.identity({email:'example@example.test'}).secondary,'');
 assert.equal(H.identity({contact_name:'Example',company_name:'Example LLC'}).secondary,'Example LLC');
});
test('analytics counts unknown sources accurately, and trends cover date range without gaps',async()=>{
 const H=load(),calls=[];
 const c={from(table){return {select(){return this},eq(){return this},or(){return this},is(){return this},gte(k,v){calls.push([table,k,v]);return this},lt(){return this},order(){return this},limit(){return Promise.resolve(table==='payments'?{data:[],count:null}:{data:[],count:table==='callcenter_call_activity'?0:2})}}}};
 const result=await H.analytics({period:'week',now:new Date('2026-12-30T00:00:00Z'),c});
 assert.equal(result.rows[1].cells[1],0);
 assert.equal(result.rows[2].cells[1],null);
 assert.equal(result.partial,true);
 assert.equal(result.trend.length,7);
 assert.ok(result.trend.every(x=>x.count===0));
 const html=H.analyticsMarkup(result);
 assert.ok(html.includes('Unavailable'));
 assert.ok(html.includes('height:0%'));
 assert.equal(H.trendBins('','').length,0);
 const bins=H.trendBins('2026-01-01','2026-12-31');
 assert.equal(bins[0].start,'2026-01-01');assert.equal(bins.at(-1).end,'2026-12-31');assert.ok(bins.length<=7);
});
test('compact queue retains every active source item and paginates after filtering',async()=>{
 const H=load(),records=Array.from({length:62},(_,i)=>({id:String(i+1),company_name:'Verified '+(i+1),status:'new',created_at:'2026-12-29T00:00:00Z'}));
 const c={from(){return {select(){return this},is(){return this},in(){return this},order(){return this},range(){return Promise.resolve({data:records})}}}};
 const a=await H.attention({c,now:new Date('2026-12-30'),actor:'admin'},['requests.html']);
 assert.equal(a.count,124);assert.equal(a.rows.length,124);assert.equal(new Set(a.rows.map(r=>r.key)).size,124);
 const opts={search:'Verified 62',source:'all',status:'all',sort:'priority',period:'all'};
 assert.equal(H.filteredQueue(a.rows,opts,new Date('2026-12-30')).length,2);
 assert.equal(H.filteredQueue(a.rows,{...opts,period:'today'},new Date('2026-12-30T18:00:00Z')).length,0);
});
test('recorded payment totals do not mix currencies or invent unknown amounts',()=>{
 const H=load();assert.equal(H.amountTotal([],'amount'),'No records');
 assert.ok(H.amountTotal([{currency:'USD',amount:123},{currency:'USD',amount:77},{currency:'EUR',amount:100}],'amount').includes('$2.00'));
 assert.throws(()=>H.amountTotal([{currency:'USD',amount:null}],'amount'),/Invalid amount/);
 for(const id of Object.keys(H.groups))assert.ok(H.overviewMetrics[id].length>=2);
});
test('compact workspaces expose one queue and persistent tabs while excluding Performance from shell changes',()=>{
 const h=read('index.html'),c=read('category.html'),shell=read('admin-shell.js'),workspace=read('workspace.html');
 for(const html of [h,c]){assert.ok(html.includes('id="shHubQueue"'));assert.ok(html.includes('id="shHubSummary"'));assert.ok(!html.includes('id="shHubPanels"'));assert.ok(html.includes('id="shHubSearch"'))}
 assert.ok(workspace.includes('id="workspaceCategoryTabs"'));
 assert.match(shell,/page==='activity.html'.*session\?\.permission/);
 assert.match(read('workspace-router.js'),/a\.workspace-category-tab\[href\]/);
});
