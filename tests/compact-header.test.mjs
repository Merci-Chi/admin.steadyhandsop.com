import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
test('unified admin title and actions use the compact shared header, without page subtitles',()=>{
 const pages=readdirSync(new URL('../',import.meta.url)).filter(x=>x.endsWith('.html')&&x!=='workspace.html');
 let checked=0;
 for(const page of pages){
  const html=read(page);
  if(!/styles\.css\?v=20261229-(?:subscriptions|expenses|operations|payment-identity)-v1/.test(html))continue;
  const header=html.match(/<header\b[^>]*class="[^"]*\btopbar\b[^"]*"[^>]*>[\s\S]*?<\/header>/)?.[0];
  if(!header)continue;
  assert.doesNotMatch(header,/<\/h1>\s*<p(?:\s|>)/,page);
  assert.match(header,/class="[^"]*topbar-row/,page);checked++;
 }
 assert.ok(checked>=35);
 const css=read('styles.css');
 assert.match(css,/body\.sh-unified-design:not\(\.page-admin-workspace\)>\.app>\.topbar>\.topbar-row\{\s*display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap/);
 assert.match(css,/body\.sh-unified-design\.admin-app-shell:not\(\.page-admin-workspace\)>\.app>\.content\{padding:6px 16px 24px!important/);
 assert.match(css,/\.workspace-mobile-header\{display:flex!important;flex:none;min-height:40px/);
 assert.match(read('admin-shell.js'),/const modern=page!=='activity\.html' && page!=='terms\.html'/);
});
test('header controls stay present and routine notices leave no space, while errors and real confirmations remain',()=>{
 const css=read('styles.css');
 assert.match(css,/:is\(\.task-notice,\.ops-notice,\.ops-footer\[role=status\]\):empty\{display:none!important\}/);
 for(const [page,ids] of [['admin.html',['adminBackToDirectory','salespersonCreateToggle']],['bookings.html',['bkNotify','bkRefresh']],['terms-policies.html',['policyAdd']],['tasks.html',['taskRefresh','taskNew']]]){
  const header=read(page).match(/<header class="topbar">[\s\S]*?<\/header>/)[0];
  for(const id of ids)assert.equal((header.match(new RegExp('id="'+id+'"','g'))||[]).length,1,page+' '+id);
 }
 const policy=read('admin-terms-policies.js');
 assert.match(policy,/list\(\);notice\(message\)/);
 assert.match(policy,/notice\(e\.message\|\|'Unable to complete the request\.',true\)/);
 assert.match(policy,/refresh\('Policy version published\.'\)/);
 for(const [file,notice] of [['support-tickets.js','st-status'],['developer-requests.js','dr-status'],['admin-requests.js','requestNotice']]){
  assert.match(read(file),new RegExp("\\$\\('"+notice+"'\\)\\.textContent=error\\|\\|message"));
  assert.doesNotMatch(read(file),/Counts reflect (?:current|the current|the search)/);
 }
 assert.match(read('admin-onboarding.js'),/associate records unavailable/);
 assert.match(read('admin-finance-payments.js'),/failed attempts are not unpaid invoices/i);
});
