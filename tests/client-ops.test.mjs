import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const settle=()=>new Promise(r=>setImmediate(r));
function harness(tables,script,config={}){
 const nodes=new Map(),events={},log=[];
 function node(id){if(!nodes.has(id)){const n={id,innerHTML:'',textContent:'',value:['webFilter','ciProvider','ciStatus'].includes(id)?'all':'',hidden:false,disabled:false,listeners:{},classList:{toggle(){}},addEventListener(k,f){n.listeners[k]=f},setAttribute(){},querySelector:()=>({focus(){},disabled:false}),replaceChildren(){n.innerHTML=''},scrollIntoView(){},showModal(){n.open=true},close(){n.open=false}};nodes.set(id,n);}return nodes.get(id);}
 const client={auth:{getUser:async()=>({data:{user:{id:'admin'}}})},from(table){
  let rows=(tables[table]||[]).filter(r=>table!=='admin_client_websites'||!r.deleted_at),operation='',payload=null;
  const q={select(){return q},order(){return q},or(){rows=rows.filter(r=>r.role==='SALES'||r.sales_enabled===true);return q},in(k,v){rows=rows.filter(r=>v.includes(r[k]));return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},update(v){operation='update';payload=v;return q},insert(v){operation='insert';payload=v;return q},
   async range(a,b){log.push(['read',table]);return {data:rows.slice(a,b+1)}},async maybeSingle(){return {data:rows[0]||null}},
   async single(){if(config.failSave&&['insert','update'].includes(operation))return {error:{message:config.failSave}};return {data:run()[0]||null}},then(resolve){return Promise.resolve({data:run()}).then(resolve)}};
   function run(){if(operation==='update'){log.push(['update',table,payload]);for(const r of rows)Object.assign(r,payload);return rows;}if(operation==='insert'){log.push(['insert',table,payload]);const r={id:'new',...payload};(tables[table]??=[]).push(r);return [r];}return rows;}
   return q;
 }};
 if(config.vault||config.project||config.clientLink)client.functions={invoke:async(name,{body})=>{
  log.push(['vault',name,{...body,masterPassword:body.masterPassword?'[entered]':undefined}]);
  const sites=tables.admin_client_websites||[];
  if(body.action==='website-client-link'){
   const site=sites.find(s=>s.id===body.websiteId&&!s.deleted_at);
   if(!site||(site.client_id||null)!==body.expectedClientId)return {data:{error:'Client link changed'}};
   if(config.clientLinkError)return {data:{error:config.clientLinkError}};
   site.client_id=body.clientId;
   return {data:{ok:true,link:{website_id:site.id,client_id:site.client_id}}};
  }
  if(body.action==='website-project-link'){
   const links=tables.admin_website_project_links??=[],prior=links.find(l=>l.project_id===body.projectId);
   if(config.projectError)return {data:{error:config.projectError}};
   if((prior?.website_id||null)!==body.expectedWebsiteId)return {data:{error:'Link changed'}};
   if(prior)links.splice(links.indexOf(prior),1);
   const link={project_id:body.projectId,website_id:body.websiteId};if(body.websiteId)links.push(link);
   return {data:{ok:true,link}};
  }

  if(body.action==='website-trash-list')return {data:{items:sites.filter(r=>r.deleted_at),more:false}};
  if(body.masterPassword!=='correct test password')return {data:{error:'Incorrect master password.'}};
  const restore=body.action==='website-restore';
  for(const r of sites.filter(r=>body.expectedIds.includes(r.id))){r.deleted_at=restore?null:'2026-12-29T22:00:00Z';r.deletion_batch=restore?null:'batch';}
  return {data:{ok:true,count:body.expectedIds.length}};
 }};
 const window={steadyHandsCRMClient:client,addEventListener(k,f){events[k]=f;}};
 const ctx={document:{getElementById:node},window,location:config.location?new URL(config.location):undefined,Date,URL,URLSearchParams,FormData:class{constructor(f){this.f=f.fields;}get(k){return this.f[k]??null}has(k){return k in this.f;}},AbortSignal,fetch:async()=>({ok:true,json:async()=>({events:[{eventAction:'expiration',eventDate:'2028-01-01T00:00:00Z'}]})})};
 vm.runInNewContext(read(script),ctx);
 return {node,events,log,tables,async ready(){window.steadyHandsAdminSession={};await events['steadyhands:admin-ready']();await settle();}};
}
const action=(data={},attributes=[])=>({target:{closest:()=>({dataset:data,hasAttribute:k=>attributes.includes(k)})}});
test('team status loads only listed sales staff and mutates the existing outreach_tasks queue',async()=>{
 const h=harness({team_permissions:[{user_id:'a',role:'SALES',active:true,listed:true},{user_id:'b',role:'USER',active:true,listed:true},{user_id:'c',role:'SALES',active:false,listed:true}],callcenter_profiles:[{user_id:'a',display_name:'Ada',email:'ada@example.com'},{user_id:'b',display_name:'Non Sales'},{user_id:'c',display_name:'Disabled Sales'}],outreach_tasks:[{id:'t',assigned_to:'a',title:'Old open task',status:'open',priority:'high',due_at:'2020-01-01T00:00:00Z'}],callcenter_phone_assignments:[{user_id:'a',phone_number_id:'n'}],callcenter_phone_numbers:[{id:'n',phone_number:'+17025550123',active:true}],associate_calling_policies:[],outreach_associates:[],outreach_action_assignments:[],sh_individual_agreement_actions:[]},'status.js');
 await h.ready();assert.match(h.node('statusBoard').innerHTML,/Ada/);assert.doesNotMatch(h.node('statusBoard').innerHTML,/Non Sales|Disabled Sales/);assert.match(h.node('statusBoard').innerHTML,/overdue/);assert.ok(!h.log.some(x=>x[1]==='associate_status_items'));
 h.node('statusBoard').listeners.click(action({person:'a'}));assert.match(h.node('statusBoard').innerHTML,/Old open task/);
 h.node('statusBoard').listeners.change({target:{dataset:{task:'t'},checked:true,hasAttribute:()=>false}});await settle();await settle();
 assert.equal(h.tables.outreach_tasks[0].status,'done');assert.ok(h.tables.outreach_tasks[0].completed_at);assert.match(h.node('statusNotice').textContent,/Task completed/);
 h.node('statusBoard').listeners.click(action({tab:'setup'}));await settle();assert.match(h.node('statusBoard').innerHTML,/\+17025550123/);
});
test('website inventory reflects actual expiration and client candidates, can save a new registry record',async()=>{
 const h=harness({admin_client_websites:[{id:'w',company_name:'Example',site_url:'https://example.com/',domain_name:'example.com',domain_expires_on:'2020-01-01',health_status:'unknown'}],portal_website_projects:[{id:'p',display_name:'Portal project',status:'awaiting_payment'}],admin_client_records:[{id:'cl',company_name:'Untracked',site_url:'https://other.example.com/'}]},'client-websites.js',{vault:true});
 await h.ready();assert.match(h.node('webList').innerHTML,/Example/);assert.match(h.node('webList').innerHTML,/Expired/);assert.match(h.node('webProjects').innerHTML,/Portal project/);assert.match(h.node('webCandidates').innerHTML,/Untracked/);
 h.node('webAdd').onclick();assert.match(h.node('webEditor').innerHTML,/Add website/);
 const form={id:'webForm',fields:{company_name:'Managed',site_url:'https://managed.example.com',domain_name:'example.com',domain_expires_on:'2028-01-01',auto_renew:'unknown',health_status:'up',record_check:'on'},querySelector:()=>({disabled:false})};
 h.node('webEditor').listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 assert.equal(h.tables.admin_client_websites[1].company_name,'Managed');assert.equal(h.tables.admin_client_websites[1].expiry_source,'manual');assert.ok(h.tables.admin_client_websites[1].health_checked_at);assert.match(h.node('webNotice').textContent,/Website saved/);
});
test('client integration metadata distinguishes connected, pending and disconnected events',async()=>{
 const h=harness({portal_integration_acceptances:[{id:'1',user_id:'a',project_id:'p',provider:'google',choice:'workspace',connected_at:'2026-12-01',accepted_at:'2026-11-30'},{id:'2',provider:'google',choice:'gmail',accepted_at:'2026-11-30'},{id:'3',provider:'square',choice:'square',connected_at:'2026-11-30',disconnected_at:'2026-12-02'}],portal_website_projects:[{id:'p',display_name:'Website'}],admin_client_records:[]},'client-integrations.js');await h.ready();
 assert.match(h.node('ciList').innerHTML,/Connected \(recorded\)/);assert.match(h.node('ciList').innerHTML,/Awaiting connection/);assert.match(h.node('ciList').innerHTML,/Disconnected/);assert.match(h.node('ciList').innerHTML,/Website/);
 h.node('ciStatus').value='pending';h.node('ciStatus').onchange();assert.match(h.node('ciList').innerHTML,/Gmail/);assert.doesNotMatch(h.node('ciList').innerHTML,/Google Workspace/);
});
test('legacy Other Actions link resolves to merged questionnaires, with query intact',()=>{
 const window={};vm.runInNewContext(read('workspace-routes.js'),{window,location:{href:'https://admin.steadyhandsop.com/workspace.html'},URL});
 assert.equal(window.SteadyHandsRoutes.normalize('other-actions.html?user=abc'),'agreement-actions.html?user=abc#questionnaires');
 assert.equal(window.SteadyHandsRoutes.normalize('client-websites.html'),'client-websites.html');
 assert.equal(window.SteadyHandsRoutes.normalize('client-integrations.html'),'client-integrations.html');
});

test('website editor opens as a modal, accepts a bare domain, links a preselected client and clears filters after saving',async()=>{
 const h=harness({admin_client_websites:[],portal_website_projects:[],admin_client_records:[{id:'cl',company_name:'Example Company',contact_name:'Example Person'}]},'client-websites.js',{location:'https://admin.steadyhandsop.com/client-websites.html?client=cl&add=1'});
 await h.ready();const editor=h.node('webEditor');assert.equal(editor.open,true);assert.equal(editor.hidden,false);assert.match(editor.innerHTML,/value="cl" selected/);assert.match(editor.innerHTML,/name="site_url" type="text"/);assert.match(editor.innerHTML,/web-dialog-footer/);
 h.node('webSearch').value='old search';h.node('webFilter').value='expired';
 const form={id:'webForm',fields:{site_url:'example.com',client_id:'cl'},querySelector:()=>({disabled:false})};
 editor.listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 const record=h.tables.admin_client_websites[0];assert.equal(record.site_url,'https://example.com/');assert.equal(record.domain_name,'example.com');assert.equal(record.company_name,'example.com');assert.equal(record.client_id,'cl');assert.equal(record.health_status,'unknown');assert.equal(record.auto_renew,'unknown');
 assert.equal(editor.open,false);assert.equal(editor.hidden,true);assert.equal(h.node('webSearch').value,'');assert.equal(h.node('webFilter').value,'all');assert.match(h.node('webList').innerHTML,/example.com/);assert.match(h.node('webNotice').textContent,/Website saved/);
});
test('website errors remain inside the open dialog without claiming success',async()=>{
 const h=harness({admin_client_websites:[],portal_website_projects:[],admin_client_records:[]},'client-websites.js',{failSave:'Database save rejected'});
 await h.ready();h.node('webAdd').onclick();const editor=h.node('webEditor');const submit={disabled:false};
 const form={id:'webForm',fields:{site_url:'not a URL'},querySelector:()=>submit};
 editor.listeners.submit({target:form,preventDefault(){}});await settle();assert.match(h.node('webFormNotice').textContent,/valid website URL/);assert.equal(editor.open,true);
 form.fields.site_url='example.com';editor.listeners.submit({target:form,preventDefault(){}});await settle();assert.match(h.node('webFormNotice').textContent,/Database save rejected/);assert.equal(submit.disabled,false);assert.equal(editor.open,true);assert.equal(h.tables.admin_client_websites.length,0);
});
test('website page contains an accessible dialog and prevents inventory panel clipping',()=>{
 assert.match(read('client-websites.html'),/<dialog id="webEditor"[^>]*aria-labelledby="webEditorTitle"/);
 const css=read('styles.css');assert.match(css,/page-admin-websites \.content\.ops-content>\*\{flex:0 0 auto/);assert.match(css,/web-dialog-body\{overflow-y:auto/);
});

test('Add subdomain locks the registered suffix, inherits the client, and stores independent site details',async()=>{
 const root={id:'root',client_id:'cl',company_name:'Example',site_url:'https://example.com/',domain_name:'example.com',domain_expires_on:'2027-12-19',health_status:'up'};
 const child={id:'admin',parent_website_id:'root',client_id:'cl',company_name:'Admin',site_url:'https://admin.example.com/',domain_name:'admin.example.com',health_status:'unknown'};
 const h=harness({admin_client_websites:[child,root],portal_website_projects:[],admin_client_records:[{id:'cl',company_name:'Example Company',contact_name:'Example Person'}]},'client-websites.js');await h.ready();
 const list=h.node('webList').innerHTML;
 assert.ok(list.indexOf('data-site="root"')<list.indexOf('data-site="admin"'));
 assert.match(list,/Shared domain/);assert.match(list,/data-subdomain="root"/);assert.doesNotMatch(list,/data-subdomain="admin"/);
 h.node('webFilter').value='unknown';h.node('webFilter').onchange();assert.match(h.node('webList').innerHTML,/No websites match/);
 h.node('webList').listeners.click(action({subdomain:'root'}));
 const editor=h.node('webEditor');assert.match(editor.innerHTML,/Add subdomain/);
 assert.match(editor.innerHTML,/name="subdomain_prefix"/);assert.match(editor.innerHTML,/web-domain-suffix[^>]*>\.example.com<\/span>/);
 assert.match(editor.innerHTML,/value="cl" selected/);assert.doesNotMatch(editor.innerHTML,/name="domain_name"|name="domain_expires_on"|name="site_url"/);
 const form={id:'webForm',fields:{subdomain_prefix:'admin',client_id:'cl',company_name:'Email site',hosting_provider:'Independent host',ssl_expires_on:'2027-06-01'},querySelector:()=>({disabled:false})};
 editor.listeners.submit({target:form,preventDefault(){}});await settle();assert.match(h.node('webFormNotice').textContent,/already tracked/);
 form.fields.subdomain_prefix='https://email.evil.test/';editor.listeners.submit({target:form,preventDefault(){}});await settle();assert.match(h.node('webFormNotice').textContent,/only the subdomain prefix/);
 form.fields.subdomain_prefix='email.example.com';editor.listeners.submit({target:form,preventDefault(){}});await settle();assert.match(h.node('webFormNotice').textContent,/only the first part/);
 form.fields.subdomain_prefix='Email';editor.listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 const saved=h.tables.admin_client_websites.find(w=>w.id==='new');
 assert.equal(saved.parent_website_id,'root');assert.equal(saved.client_id,'cl');assert.equal(saved.site_url,'https://email.example.com/');
 assert.equal(saved.domain_name,'email.example.com');assert.equal(saved.domain_expires_on,null);assert.equal(saved.hosting_provider,'Independent host');assert.equal(saved.ssl_expires_on,'2027-06-01');assert.equal(root.domain_expires_on,'2027-12-19');
 assert.match(h.node('webList').innerHTML,/email.example.com/);assert.equal(editor.open,false);
});
test('A linked subdomain can be opened from a client deep link and its saved prefix is editable',async()=>{
 const root={id:'root',client_id:'cl',company_name:'Root',site_url:'https://example.com/',domain_name:'example.com'};
 const child={id:'child',parent_website_id:'root',client_id:'cl',company_name:'Portal',site_url:'https://portal.example.com/',domain_name:'portal.example.com'};
 const tables={admin_client_websites:[root,child],portal_website_projects:[],admin_client_records:[{id:'cl',company_name:'Company'}]};
 const h=harness(tables,'client-websites.js',{location:'https://admin.steadyhandsop.com/client-websites.html?parent=root&client=cl'});
 await h.ready();assert.match(h.node('webEditor').innerHTML,/Add subdomain/);assert.match(h.node('webEditor').innerHTML,/value="cl" selected/);
 h.node('webList').listeners.click(action({site:'child'}));assert.match(h.node('webEditor').innerHTML,/name="subdomain_prefix"[^>]*value="portal"/);
});

test('Delete actions require password, confirm main domain group and restore it from Trash',async()=>{
 const root={id:'root',client_id:'cl',company_name:'Root',site_url:'https://example.com/',domain_name:'example.com'};
 const child={id:'email',parent_website_id:'root',client_id:'cl',company_name:'Email',site_url:'https://email.example.com/',domain_name:'email.example.com'};
 const h=harness({admin_client_websites:[root,child],portal_website_projects:[],admin_client_records:[{id:'cl',company_name:'Example Company'}]},'client-websites.js',{vault:true});
 await h.ready();assert.match(h.node('webList').innerHTML,/data-delete-site="root"/);assert.match(h.node('webList').innerHTML,/data-delete-site="email"/);
 const editor=h.node('webEditor');
 h.node('webList').listeners.click(action({site:'root'}));
 assert.match(editor.innerHTML,/data-delete-edit/);
 editor.listeners.click(action({},['data-delete-edit']));assert.match(editor.innerHTML,/2 websites/);assert.match(editor.innerHTML,/email.example.com/);assert.match(editor.innerHTML,/type="password"/);
 const form={id:'webTrashForm',fields:{secret:'bad'},elements:{secret:{value:'bad'}},querySelector:()=>({disabled:false})};
 editor.listeners.submit({target:form,preventDefault(){}});await settle();assert.match(h.node('webFormNotice').textContent,/Incorrect master password/);assert.equal(root.deleted_at,undefined);assert.equal(form.elements.secret.value,'');
 form.fields.secret='correct test password';editor.listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 assert.ok(root.deleted_at&&child.deleted_at);assert.equal(editor.open,false);
 assert.doesNotMatch(h.node('webList').innerHTML,/data-site="root"/);assert.match(h.node('webNotice').textContent,/2 websites moved to Trash/);
 h.node('webTrash').onclick();await settle();await settle();assert.match(h.node('webList').innerHTML,/data-restore-site="root"/);assert.match(h.node('webList').innerHTML,/Restore main domain first/);
 h.node('webList').listeners.click(action({restoreSite:'root'}));assert.match(editor.innerHTML,/Restore websites/);
 editor.listeners.submit({target:form,preventDefault(){}});await settle();await settle();assert.equal(root.deleted_at,null);assert.equal(child.deleted_at,null);assert.match(h.node('webList').innerHTML,/Trash is empty/);
 assert.ok(!h.log.some(x=>x[0]==='update'&&x[1]==='admin_client_websites'));
});
test('Delete a single subdomain from its client profile route leaves the main domain active',async()=>{
 const root={id:'root',company_name:'Root',site_url:'https://example.com/',domain_name:'example.com'};
 const child={id:'sub',parent_website_id:'root',company_name:'Email',site_url:'https://email.example.com/',domain_name:'email.example.com'};
 const h=harness({admin_client_websites:[root,child],portal_website_projects:[],admin_client_records:[]},'client-websites.js',{vault:true,location:'https://admin.steadyhandsop.com/client-websites.html?record=sub&delete=1'});
 await h.ready();assert.match(h.node('webEditor').innerHTML,/Delete website/);assert.doesNotMatch(h.node('webEditor').innerHTML,/2 websites/);
 h.node('webEditor').listeners.submit({target:{id:'webTrashForm',fields:{secret:'correct test password'},querySelector:()=>({disabled:false})},preventDefault(){}});await settle();await settle();
 assert.ok(child.deleted_at);assert.equal(root.deleted_at,undefined);assert.match(h.node('webList').innerHTML,/data-site="root"/);
});

test('portal projects offer verified matching websites, link without adding a duplicate, and can switch or unlink',async()=>{
 const sites=[{id:'main',client_id:'c1',company_name:'Vacation',domain_name:'example.test',site_url:'https://example.test/'},{id:'sub',client_id:'c1',parent_website_id:'main',company_name:'Admin',domain_name:'admin.example.test',site_url:'https://admin.example.test/'},{id:'wrong',client_id:'c2',company_name:'Other',domain_name:'other.test',site_url:'https://other.test/'}];
 const tables={admin_client_websites:sites,portal_website_projects:[{id:'p',user_id:'u',display_name:'Vacation',status:'awaiting_payment'}],admin_client_records:[{id:'c1',company_name:'Vacation',portal_user_id:'u'},{id:'c2',company_name:'Other'}],admin_website_project_links:[]};
 const h=harness(tables,'client-websites.js',{project:true});await h.ready();
 assert.match(h.node('webProjects').innerHTML,/Match available/);
 h.node('webProjects').listeners.click(action({project:'p'}));
 assert.match(h.node('webEditor').innerHTML,/Link portal project/);
 const choices=h.node('webProjectChoice');assert.match(choices.innerHTML,/Same verified client/);
 assert.ok(choices.innerHTML.indexOf('value="main"')<choices.innerHTML.indexOf('value="sub"'));
 assert.doesNotMatch(choices.innerHTML,/value="wrong"/);
 assert.equal(choices.value,'');
 const form={id:'webProjectForm',querySelector:()=>({disabled:false})};choices.value='main';
 h.node('webEditor').listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 assert.equal(tables.admin_website_project_links[0].website_id,'main');assert.equal(sites.length,3);assert.match(h.node('webProjects').innerHTML,/Linked/);assert.match(h.node('webProjects').innerHTML,/data-linked-site="main"/);
 h.node('webProjects').listeners.click(action({project:'p'}));choices.value='sub';
 h.node('webEditor').listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 assert.equal(tables.admin_website_project_links[0].website_id,'sub');assert.match(h.node('webProjects').innerHTML,/data-linked-site="sub"/);
 h.node('webProjects').listeners.click(action({project:'p'}));h.node('webEditor').listeners.click(action({},['data-project-unlink']));await settle();await settle();
 assert.equal(tables.admin_website_project_links.length,0);assert.equal(sites.length,3);
});
test('new project website creation automatically links the exact saved record, without using an already-tracked URL',async()=>{
 const sites=[{id:'main',client_id:'c',company_name:'Existing',domain_name:'example.test',site_url:'https://example.test/'}];
 const tables={admin_client_websites:sites,portal_website_projects:[{id:'p',user_id:'u',display_name:'New project'}],admin_client_records:[{id:'c',company_name:'Example',site_url:'https://example.test/',portal_user_id:'u'}],admin_website_project_links:[]};
 const h=harness(tables,'client-websites.js',{project:true,location:'https://admin.steadyhandsop.com/client-websites.html?project=p&client=c'});await h.ready();
 assert.match(h.node('webEditor').innerHTML,/Link portal project/);
 h.node('webEditor').listeners.click(action({},['data-project-create']));
 assert.match(h.node('webEditor').innerHTML,/name="site_url"[^>]+value=""/);
 const form={id:'webForm',fields:{site_url:'new.example.test',client_id:'c'},querySelector:()=>({disabled:false})};
 h.node('webEditor').listeners.submit({target:form,preventDefault(){}});await settle();await settle();
 assert.equal(sites.length,2);assert.equal(tables.admin_website_project_links[0].website_id,'new');assert.match(h.node('webNotice').textContent,/Website saved and project linked/);
});

test('inventory links and changes a client without editing or creating website records',async()=>{
 const site={id:'root',company_name:'Example',site_url:'https://example.test/',domain_name:'example.test',registrar:'Registrar'},child={id:'sub',parent_website_id:'root',company_name:'Portal',site_url:'https://portal.example.test/',domain_name:'portal.example.test'};
 const h=harness({admin_client_websites:[site,child],admin_client_records:[{id:'c',contact_name:'Jane Doe',company_name:'Example',email:'jane@example.test',site_url:'https://example.test/'},{id:'d',company_name:'Second',email:'d@example.test'}]},'client-websites.js',{clientLink:true,vault:true});
 await h.ready();assert.match(h.node('webList').innerHTML,/Link client/);
 h.node('webList').listeners.click(action({linkClientSite:'root'}));assert.match(h.node('webEditor').innerHTML,/Link client/);assert.match(h.node('webClientChoice').innerHTML,/Jane Doe · Example · jane@example.test · Matching website address/);
 const form={id:'webClientForm',querySelector:()=>({disabled:false})};
 const submit=async()=>{h.node('webEditor').listeners.submit({target:form,preventDefault(){}});await settle();await settle();};
 h.node('webClientChoice').value='c';await submit();
 assert.equal(site.client_id,'c');assert.equal(site.registrar,'Registrar');assert.equal(child.client_id,undefined);assert.equal(h.tables.admin_client_websites.length,2);assert.match(h.node('webList').innerHTML,/Manage linked client/);
 h.node('webList').listeners.click(action({linkClientSite:'root'}));assert.equal(h.node('webClientChoice').value,'c');
 h.node('webClientChoice').value='d';await submit();assert.equal(site.client_id,'d');
 h.node('webList').listeners.click(action({linkClientSite:'root'}));h.node('webEditor').listeners.click(action({},['data-client-unlink']));await settle();await settle();
 assert.equal(site.client_id,null);assert.equal(h.tables.admin_client_websites.length,2);assert.equal(h.log.filter(x=>x[0]==='insert').length,0);
});
