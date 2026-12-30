/* Administrator website registry. Actual renewal dates are saved with provenance;
   registration lookups are user-initiated and health checks are recorded manually. */
(()=>{
'use strict';
const $=id=>document.getElementById(id),c=()=>window.steadyHandsCRMClient,e=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const i=n=>'<i data-lucide="'+n+'" aria-hidden="true"></i>';
const btn=(v,attrs='',kind='',ico='')=>'<button type="button" class="ops-btn '+kind+'" '+attrs+'>'+(ico?i(ico):'')+e(v)+'</button>';
const badge=(v,k='')=>'<span class="ops-badge '+k+'">'+e(v)+'</span>';
const options=(arr,v)=>arr.map(([k,t])=>'<option value="'+e(k)+'" '+(String(v??'')===String(k)?'selected':'')+'>'+e(t)+'</option>').join('');
const state={sites:[],trashSites:[],trashMode:false,trashAction:null,projects:[],projectLinks:[],projectClients:[],sourceLinks:[],projectReady:false,projectEdit:null,clientEdit:null,clients:[],ready:false,busy:false,edit:null,lookup:null,generation:0};
const note=(v='',error=false)=>{$('webNotice').textContent=v;$('webNotice').classList.toggle('ops-error',error);};
const clientName=cl=>cl?.contact_name||cl?.company_name||cl?.email||'Unnamed client';
const clientUrl=id=>'clients.html?client='+encodeURIComponent(id)+'#websites';
const ownerLink=s=>{const cl=state.clients.find(c=>c.id===s.client_id);return cl?'<small><a href="'+e(clientUrl(cl.id))+'">'+i('user-round')+' '+e(clientName(cl))+'</a></small>':s.client_id?'<small>Archived client</small>':'';};
const safeUrl=v=>{try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}};
// Accept a bare hostname as well as a complete HTTP(S) URL.
function websiteUrl(v){const raw=String(v||'').trim();if(!raw||/\s/.test(raw))return '';if(/^(?:javascript|data|file|mailto|ftp):/i.test(raw)||(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)&&!/^https?:/i.test(raw)))return '';return safeUrl(/^https?:/i.test(raw)?raw:'https://'+raw);}
function websiteDomain(url){try{return domainValue(new URL(url).hostname.replace(/^www\./i,''));}catch{return '';}}
const formNote=(message='',error=false)=>{const out=$('webFormNotice');if(out){out.textContent=message;out.classList.toggle('ops-error',error);}};
const fmt=v=>v?new Date(v.length===10?v+'T12:00:00':v).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'Not set';
const label=v=>String(v||'unknown').replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
const today=()=>{const n=new Date();return Date.UTC(n.getFullYear(),n.getMonth(),n.getDate());};
const days=v=>v?Math.round((Date.parse(v+'T00:00:00Z')-today())/86400000):null;
const dates=s=>[s.domain_expires_on,s.hosting_renews_on,s.ssl_expires_on].filter(Boolean);
const expired=s=>dates(s).some(v=>days(v)<0);
const soon=s=>dates(s).some(v=>days(v)>=0&&days(v)<=30);
const known=s=>!s.parent_website_id&&!s.domain_expires_on;
const health=s=>['down','maintenance'].includes(s.health_status);
const domainBadge=s=>!s.domain_expires_on?badge('Not recorded','warn'):days(s.domain_expires_on)<0?badge('Expired','bad'):days(s.domain_expires_on)<=30?badge(days(s.domain_expires_on)+' days left','warn'):badge(days(s.domain_expires_on)+' days left','good');
const healthBadge=s=>badge(s.health_status==='unknown'?'Not checked':label(s.health_status)+' · recorded',s.health_status==='down'?'bad':s.health_status==='up'?'good':s.health_status==='maintenance'?'warn':'');
const link=(u,labelText)=>safeUrl(u)?'<a href="'+e(safeUrl(u))+'" target="_blank" rel="noopener noreferrer">'+e(labelText)+' '+i('external-link')+'</a>':e(labelText);
async function rows(table,fields,order='id'){let out=[];for(let n=0;;){const r=await c().from(table).select(fields).order(order,{ascending:true}).range(n,n+499);if(r.error)throw r.error;if(!r.data?.length)break;out.push(...r.data);n+=r.data.length;}return out;}
function domainValue(v){const s=String(v||'').trim().toLowerCase().replace(/\.$/,'');if(s.length>253||!s.includes('.')||!s.split('.').every(l=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))||!/[a-z]/.test(s.split('.').pop()))throw Error('Enter the registered domain, e.g. example.com, without a path.');return s;}
// Each linked subdomain retains its own hostname, site URL, hosting, SSL and
// health details. Registration is owned only by the explicit parent record.
const hostname=v=>{try{return new URL(v).hostname.toLowerCase().replace(/\.$/,'');}catch{return '';}};
const parentFor=s=>state.sites.find(w=>w.id===s.parent_website_id);
const canParent=s=>Boolean(s&&!s.parent_website_id&&[s.domain_name,'www.'+s.domain_name].includes(hostname(s.site_url)));
const prefixFor=(s,p)=>hostname(s.site_url).slice(0,-p.domain_name.length-1);
function subdomainHost(prefix,parent){
 const part=String(prefix||'').trim().toLowerCase();
 if(!part||!part.split('.').every(l=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l)))throw Error('Enter only the subdomain prefix, such as email or portal.');
 if(part===parent.domain_name||part.endsWith('.'+parent.domain_name))throw Error('Enter only the first part. The main domain is already included.');
 return domainValue(part+'.'+parent.domain_name);
}
function createSubdomain(parent){
 if(!canParent(parent))return note('Select a tracked main domain.',true);
 edit({parent_website_id:parent.id,client_id:parent.client_id||'',company_name:'',site_url:'',domain_name:''});
}
function registrationCell(s){
 const parent=parentFor(s);
 if(s.parent_website_id)return '<strong>'+e(parent?fmt(parent.domain_expires_on):'Unavailable')+'</strong><small>'+badge('Shared domain')+'</small><small>'+e(parent?.domain_name||'Main domain unavailable')+'</small>';
 return '<strong>'+e(fmt(s.domain_expires_on))+'</strong><small>'+domainBadge(s)+'</small><small>'+e(s.expiry_source==='registry_rdap'?'Registry RDAP · confirm with registrar':'Manually recorded')+'</small>';
}
function groupSites(items){
 const output=[],shown=new Set(items.map(s=>s.id));
 for(const s of items){if(s.parent_website_id&&shown.has(s.parent_website_id))continue;output.push(s,...items.filter(w=>w.parent_website_id===s.id));}
 return output;
}
function updateMode(){
 const back=$('webBackClient');if(back){back.hidden=!returnClient;back.href=returnClient?clientUrl(returnClient):'clients.html';}
 $('webInventoryTitle').textContent=state.trashMode?'Website Trash':'Website inventory';
 $('webTrash').innerHTML=state.trashMode?i('arrow-left')+' Websites':i('trash-2')+' Trash';
 $('webAdd').hidden=state.trashMode;
 $('webMetrics').hidden=state.trashMode;
 $('webFilter').hidden=state.trashMode;
 $('webProjectsPanel').hidden=state.trashMode;
}
function renderTrash(){
 $('webClientCandidates').hidden=true;
 const q=$('webSearch').value.toLowerCase().trim(),scoped=returnClient?state.trashSites.filter(s=>s.client_id===returnClient):state.trashSites,items=scoped.filter(s=>!q||[s.company_name,s.domain_name,s.site_url,clientName(state.clients.find(c=>c.id===s.client_id))].some(v=>String(v||'').toLowerCase().includes(q)));
 $('webList').innerHTML=items.length?'<table class="ops-table"><thead><tr><th>Website / client</th><th>Moved to Trash</th><th></th></tr></thead><tbody>'+groupSites(items).map(s=>{
 const parent=state.trashSites.find(w=>w.id===s.parent_website_id);
 return '<tr><td><strong>'+e(s.company_name)+'</strong><small>'+e(s.domain_name)+'</small>'+ownerLink(s)+'</td><td>'+e(fmt(s.deleted_at))+'</td><td>'+(parent?(returnClient&&parent.client_id!==returnClient?'<a class="ops-btn" href="client-websites.html?trash=1">'+i('arrow-up-right')+' Restore main domain first</a>':badge('Restore main domain first','warn')):btn('Restore','data-restore-site="'+e(s.id)+'"','','rotate-ccw'))+'</td></tr>';
 }).join('')+'</tbody></table><div class="ops-footer">'+items.length+' of '+scoped.length+' in Trash</div>':'<p class="ops-empty">'+(scoped.length?'No websites match your search.':'Website Trash is empty.')+'</p>';
 window.lucide?.createIcons();
}
async function invokeVault(body){
 const {data,error}=await c().functions.invoke('admin-secret-vault',{body});
 if(error){let message;try{message=(await error.context?.json())?.error;}catch{}throw Error(message||error.message||'Request not confirmed.');}
 if(data?.error)throw Error(data.error);
 return data;
}
async function readTrash(){
 let out=[];
 for(let offset=0;;offset+=100){const result=await invokeVault({action:'website-trash-list',offset});if(!Array.isArray(result?.items))throw Error('Website Trash unavailable.');out.push(...result.items);if(!result.more)return out;}
}
const projectLink=p=>state.projectLinks.find(l=>String(l.project_id)===String(p.id));
const projectSite=p=>state.sites.find(w=>w.id===projectLink(p)?.website_id);
const normalized=v=>String(v||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g,'');
function clientIdsForProject(p){
 return [...new Set([...state.clients.filter(c=>p.user_id&&c.portal_user_id===p.user_id).map(c=>c.id),
  ...state.sourceLinks.filter(l=>p.user_id&&l.source==='auth_user'&&l.external_id===String(p.user_id)).map(l=>l.client_id),
  ...state.projectClients.filter(l=>l.record_id===String(p.id)).map(l=>l.client_id)])];
}
function suggestedSites(p){
 const ids=clientIdsForProject(p),name=normalized(p.display_name),projectHost=hostname(websiteUrl(p.display_name));
 return state.sites.map(site=>{
  const sameClient=ids.length===1&&site.client_id===ids[0],conflict=ids.length>1||ids.length===1&&site.client_id&&site.client_id!==ids[0];
  const exactHost=!!projectHost&&projectHost.includes('.')&&projectHost===hostname(site.site_url);
  const nameMatch=!!name&&name.length>=4&&[site.company_name,site.domain_name?.split('.')[0],state.clients.find(c=>c.id===site.client_id)?.company_name].some(v=>normalized(v)===name);
  const score=conflict?-1:(exactHost?100:0)+(sameClient?40:0)+(nameMatch?20:0)+(sameClient&&!site.parent_website_id?5:0);
  return {site,score,conflict,reason:exactHost?'Matching website address':sameClient?'Same verified client':nameMatch?'Similar project name':''};
 }).sort((a,b)=>b.score-a.score||String(a.site.domain_name).localeCompare(String(b.site.domain_name)));
}
function projectRow(p){
 const existing=projectLink(p),site=projectSite(p),suggested=suggestedSites(p).find(x=>x.score>0);
 const status=site?badge('Linked','good')+' <button type="button" class="ops-btn" data-linked-site="'+e(site.id)+'">'+e(site.domain_name||hostname(site.site_url))+'</button>':existing?badge('Website in Trash / unavailable','warn'):suggested?badge('Match available','blue')+'<small>'+e(suggested.site.domain_name)+'</small>':badge('Not linked');
 return '<tr><td><strong>'+e(p.display_name||'Website project')+'</strong></td><td>'+badge(label(p.status))+'</td><td>'+e(fmt(p.updated_at))+'</td><td>'+status+'</td><td>'+btn(existing?'Manage link':suggested?'Review match':'Link website','data-project="'+e(p.id)+'"','','link-2')+'</td></tr>';
}
async function setProjectLink(p,websiteId,expectedWebsiteId){
 const {data,error}=await c().functions.invoke('admin-client-directory',{body:{action:'website-project-link',projectId:p.id,websiteId,expectedWebsiteId}});
 if(error){let msg;try{msg=(await error.context?.json())?.error;}catch{}throw Error(msg||error.message||'Website link was not confirmed.');}
 if(data?.error||!data?.ok||String(data.link?.project_id)!==String(p.id)||data.link?.website_id!==websiteId)throw Error(data?.error||'Website link was not confirmed.');
 return data;
}
function editProject(p,message=''){
 if(!p||!state.projectReady||state.busy)return;
 state.edit=null;state.clientEdit=null;state.trashAction=null;state.lookup=null;state.projectEdit={project:p,expected:projectLink(p)?.website_id||null};
 const matches=suggestedSites(p),current=state.projectEdit.expected,editor=$('webEditor');editor.hidden=false;
 editor.innerHTML='<header class="ops-panel-head web-dialog-head"><h2 id="webEditorTitle">Link portal project</h2>'+btn('Close','data-close aria-label="Close project link"','','x')+'</header><form id="webProjectForm" class="web-dialog-form"><div class="ops-detail web-dialog-body"><p><strong>'+e(p.display_name||'Portal project')+'</strong></p>'+
 (current?'<p>'+badge('Current link','blue')+' '+e(projectSite(p)?.domain_name||'Website in Trash / unavailable')+'</p>':'')+
 '<label class="ops-form-label">Find existing website<input id="webProjectSearch" type="search" placeholder="Domain, website or client" aria-label="Search existing websites"></label><label class="ops-form-label">Website<select id="webProjectChoice" name="website_id" required></select></label>'+
 '<p id="webProjectMatch" class="ops-muted" role="status"></p><p class="ops-muted">Linking does not change the project status, payment history, or portal permissions.</p></div><footer class="web-dialog-footer"><p id="webFormNotice" role="status">'+e(message)+'</p><div class="ops-actions">'+(current?btn('Unlink','data-project-unlink','','unlink'):'')+(!current?btn('Add new website','data-project-create','','plus'):'')+btn('Cancel','data-close')+'<button type="submit" class="ops-btn primary">'+i('link-2')+' '+(current?'Save link':'Link website')+'</button></div></footer></form>';
 const choice=$('webProjectChoice'),find=$('webProjectSearch'),match=$('webProjectMatch');
 const showMatch=()=>{const item=matches.find(x=>x.site.id===choice.value);match.textContent=item?.reason?item.reason+' · confirm the website before linking.':'';};
 function fill(previous){
  const q=find.value.trim().toLowerCase();
  const visible=matches.filter(x=>!x.conflict&&(!q||[x.site.domain_name,x.site.site_url,x.site.company_name,clientName(state.clients.find(c=>c.id===x.site.client_id))].some(v=>String(v||'').toLowerCase().includes(q))));
  choice.innerHTML='<option value="">Choose an existing website…</option>'+visible.map(x=>'<option value="'+e(x.site.id)+'">'+e([x.site.domain_name||hostname(x.site.site_url),x.site.company_name,x.reason].filter(Boolean).join(' · '))+'</option>').join('');
  choice.value=visible.some(x=>x.site.id===previous)?previous:'';showMatch();
  if(!visible.length)match.textContent='No eligible websites match. Clear the search or add a new website.';
 }
 find.oninput=()=>fill(choice.value);choice.onchange=showMatch;fill(current);
 if(!editor.open&&typeof editor.showModal==='function')editor.showModal();window.lucide?.createIcons();
}
async function submitProject(form,unlink=false){
 const selected=state.projectEdit;if(!selected||state.busy)return;
 const websiteId=unlink?null:$('webProjectChoice').value;
 if(!unlink&&!state.sites.some(w=>w.id===websiteId)){formNote('Choose an existing website.',true);return;}
 if(unlink&&typeof confirm==='function'&&!confirm('Unlink this portal project? The actual website and project will remain.'))return;
 state.busy=true;const submit=form?.querySelector('[type=submit]');if(submit)submit.disabled=true;formNote(unlink?'Unlinking…':'Linking…');
 try{await setProjectLink(selected.project,websiteId,selected.expected);close();state.busy=false;await load();if(state.ready)note(unlink?'Project unlinked.':'Project linked to website.');}
 catch(err){formNote(err.message,true);if(submit)submit.disabled=false;}finally{state.busy=false;}
}
function clientChoiceLabel(cl){return [...new Set([cl.contact_name,cl.company_name,cl.email].filter(Boolean))].join(' · ')||'Unnamed client';}
function suggestedClients(site){
 const parent=parentFor(site),projectOwners=new Set(state.projects.filter(p=>projectLink(p)?.website_id===site.id).flatMap(clientIdsForProject));
 return state.clients.map(cl=>{
  const host=hostname(websiteUrl(cl.site_url)),sameHost=host&&host===hostname(site.site_url),name=normalized(site.company_name),sameName=name.length>=4&&[cl.company_name,cl.contact_name].some(v=>normalized(v)===name);
  const reason=projectOwners.has(cl.id)?'Verified portal project':sameHost?'Matching website address':parent?.client_id===cl.id?'Main domain client':sameName?'Similar name':'';
  return {cl,reason,score:projectOwners.has(cl.id)?100:sameHost?80:parent?.client_id===cl.id?60:sameName?20:0};
 }).sort((a,b)=>b.score-a.score||clientChoiceLabel(a.cl).localeCompare(clientChoiceLabel(b.cl)));
}
function editClientLink(site){
 if(!site||!state.ready||state.busy)return;
 state.edit=null;state.projectEdit=null;state.trashAction=null;state.lookup=null;state.clientEdit={site,expected:site.client_id||null};
 const editor=$('webEditor'),matches=suggestedClients(site),current=state.clientEdit.expected;editor.hidden=false;
 editor.innerHTML='<header class="ops-panel-head web-dialog-head"><h2 id="webEditorTitle">'+(current?'Manage linked client':'Link client')+'</h2>'+btn('Close','data-close','','x')+'</header><form id="webClientForm" class="web-dialog-form"><div class="ops-detail web-dialog-body"><p><strong>'+e(site.domain_name||hostname(site.site_url))+'</strong></p>'+
 (current?'<p>'+badge('Current client','blue')+' '+e(state.clients.find(c=>c.id===current)?clientChoiceLabel(state.clients.find(c=>c.id===current)):'Archived client')+'</p>':'')+
 '<label class="ops-form-label">Find client<input id="webClientSearch" type="search" placeholder="Name, business or email" aria-label="Search clients"></label><label class="ops-form-label">Client<select id="webClientChoice" name="client_id" required></select></label><p id="webClientMatch" class="ops-muted" role="status"></p></div><footer class="web-dialog-footer"><p id="webFormNotice" role="status"></p><div class="ops-actions">'+(current?btn('Unlink','data-client-unlink','','unlink'):'')+btn('Cancel','data-close')+'<button type="submit" class="ops-btn primary">'+i('link-2')+' '+(current?'Save link':'Link client')+'</button></div></footer></form>';
 const choice=$('webClientChoice'),find=$('webClientSearch'),hint=$('webClientMatch');
 const show=()=>{const m=matches.find(x=>x.cl.id===choice.value);hint.textContent=m?.reason?m.reason+' · confirm before linking.':'';};
 function fill(previous){const q=find.value.trim().toLowerCase();const visible=matches.filter(x=>!q||[clientChoiceLabel(x.cl),x.cl.site_url].some(v=>String(v||'').toLowerCase().includes(q)));choice.innerHTML='<option value="">Choose a client…</option>'+visible.map(x=>'<option value="'+e(x.cl.id)+'">'+e(clientChoiceLabel(x.cl)+(x.reason?' · '+x.reason:''))+'</option>').join('');choice.value=visible.some(x=>x.cl.id===previous)?previous:'';show();if(!visible.length)hint.textContent='No clients match. Create a client in All Clients first.';}
 find.oninput=()=>fill(choice.value);choice.onchange=show;fill(current);
 if(!editor.open&&typeof editor.showModal==='function')editor.showModal();window.lucide?.createIcons();
}
async function submitClientLink(form,unlink=false){
 const selected=state.clientEdit;if(!selected||state.busy)return;
 const clientId=unlink?null:$('webClientChoice').value;
 if(!unlink&&!state.clients.some(cl=>cl.id===clientId)){formNote('Choose a client.',true);return;}
 if(clientId===selected.expected){close();return;}
 if(selected.expected&&typeof confirm==='function'&&!confirm(unlink?'Unlink this website? The website and client records will remain.':'Change the client for this website? Other websites remain unchanged.'))return;
 state.busy=true;const submit=form?.querySelector('[type=submit]');if(submit)submit.disabled=true;formNote('Saving client link…');
 try{
  const {data,error}=await c().functions.invoke('admin-client-directory',{body:{action:'website-client-link',websiteId:selected.site.id,clientId,expectedClientId:selected.expected}});
  if(error||!data?.ok||data.link?.website_id!==selected.site.id||data.link?.client_id!==clientId){let detail;try{detail=await error?.context?.json?.()}catch{}throw Error(detail?.error||data?.error||error?.message||'Client link was not confirmed.');}
  close();state.busy=false;await load();if(state.ready)note(unlink?'Client unlinked.':'Website linked to client.');
 }catch(err){formNote(err.message,true);if(submit)submit.disabled=false;}finally{state.busy=false;}
}
function createForProject(){
 const p=state.projectEdit?.project;if(!p)return;
 const ids=clientIdsForProject(p);if(ids.length>1){formNote('Conflicting client links must be reviewed before adding a website for this project.',true);return;}
 const cl=state.clients.find(c=>ids[0]===c.id),url=cl?.site_url&&!state.sites.some(w=>hostname(w.site_url)===hostname(cl.site_url))?cl.site_url:'';
 edit({project_id:p.id,company_name:cl?.company_name||p.display_name||'',client_id:cl?.id||'',site_url:url});
}
function render(){
 if(!state.ready)return;
 updateMode();if(state.trashMode){renderTrash();return;}
 const metrics=[['Tracked websites',state.sites.length,'all','globe'],['Renewal due within 30 days',state.sites.filter(soon).length,'renewal','calendar-clock'],['Expired renewal',state.sites.filter(expired).length,'expired','alert-circle'],['Missing domain expiry',state.sites.filter(known).length,'unknown','calendar-x']];
 $('webMetrics').innerHTML=metrics.map(([t,n,f,k])=>'<button class="ops-metric" data-web-filter="'+f+'" aria-pressed="'+($('webFilter').value===f)+'"><span>'+e(t)+i(k)+'</span><strong>'+n+'</strong></button>').join('');
 const q=$('webSearch').value.toLowerCase().trim(),f=$('webFilter').value,items=state.sites.filter(s=>(!q||[s.company_name,s.domain_name,s.site_url,s.registrar,s.hosting_provider,clientName(state.clients.find(c=>c.id===s.client_id))].some(v=>String(v||'').toLowerCase().includes(q)))&&(f==='all'||f==='renewal'&&soon(s)||f==='expired'&&expired(s)||f==='unknown'&&known(s)||f==='attention'&&health(s))).sort((a,b)=>Number(expired(b))-Number(expired(a))||Number(soon(b))-Number(soon(a))||a.company_name.localeCompare(b.company_name));
 $('webList').innerHTML=items.length?'<table class="ops-table"><thead><tr><th>Website / client</th><th>Domain expiration</th><th>Hosting</th><th>SSL expiration</th><th>Site status</th><th></th></tr></thead><tbody>'+groupSites(items).map(s=>'<tr'+(s.parent_website_id?' class="web-subdomain-row"':'')+'><td><strong>'+(s.parent_website_id?i('corner-down-right')+' ':'')+e(s.company_name)+'</strong><small>'+link(s.site_url,hostname(s.site_url)||s.domain_name)+'</small><small>'+e(s.registrar||'')+'</small>'+(ownerLink(s)||'<small>'+btn('Link client','data-link-client-site="'+e(s.id)+'"','','link-2')+'</small>')+(state.projectReady?state.projects.filter(p=>projectLink(p)?.website_id===s.id).map(p=>'<small>'+i('link-2')+' '+e(p.display_name||'Portal project')+'</small>').join(''):'')+'</td><td>'+registrationCell(s)+'</td><td>'+e(s.hosting_provider||'Not set')+'<small>'+e(s.hosting_renews_on?fmt(s.hosting_renews_on):'Renewal not set')+'</small></td><td>'+e(fmt(s.ssl_expires_on))+'</td><td>'+healthBadge(s)+'<small>'+e(s.health_checked_at?'Checked '+fmt(s.health_checked_at):'No recorded check')+'</small></td><td>'+btn('','data-copy-site="'+e(s.id)+'" title="Copy website URL" aria-label="Copy website URL"','','copy')+' '+btn('Edit','data-site="'+e(s.id)+'"','','pencil')+(s.client_id?' '+btn('','data-link-client-site="'+e(s.id)+'" title="Manage linked client" aria-label="Manage linked client"','','link-2'):'')+(canParent(s)?' '+btn('Add subdomain','data-subdomain="'+e(s.id)+'"','','plus'):'')+' '+btn('','data-delete-site="'+e(s.id)+'" title="Delete website" aria-label="Delete website"','ops-red','trash-2')+'</td></tr>').join('')+'</tbody></table><div class="ops-footer">'+items.length+' of '+state.sites.length+' tracked websites</div>':'<p class="ops-empty">'+(state.sites.length?'No websites match your filters.':'No website records yet. Add a managed website to begin tracking dates and checks.')+'</p>';
 const untracked=state.trashVerified?state.clients.filter(cl=>safeUrl(cl.site_url)&&![...state.sites,...state.trashSites].some(s=>safeUrl(s.site_url)===safeUrl(cl.site_url))):[];
 $('webClientCandidates').hidden=!untracked.length;
 $('webCandidates').innerHTML=untracked.length?'<table class="ops-table"><thead><tr><th>Client</th><th>Website</th><th></th></tr></thead><tbody>'+untracked.map(cl=>'<tr><td>'+e(clientName(cl))+'</td><td>'+link(cl.site_url,cl.site_url)+'</td><td>'+btn('Track website','data-client="'+e(cl.id)+'"','','plus')+'</td></tr>').join('')+'</tbody></table>':'';
 $('webProjects').innerHTML=!state.projectReady?'<p class="ops-empty">Website project links unavailable. Refresh to try again.</p>':state.projects.length?'<table class="ops-table"><thead><tr><th>Project</th><th>Portal status</th><th>Last updated</th><th>Linked website</th><th></th></tr></thead><tbody>'+state.projects.map(projectRow).join('')+'</tbody></table>':'<p class="ops-empty">No portal projects.</p>';
 window.lucide?.createIcons();
}
const params=new URLSearchParams(typeof location==='undefined'?'':location.search);
let deepProject=params.get('project'),deepSite=params.get('record'),deepAdd=params.get('add')==='1',deepParent=params.get('parent'),deepDelete=params.get('delete')==='1',deepClientLink=params.get('linkClient')==='1';
const returnClient=params.get('client');
state.trashMode=params.get('trash')==='1';
function newSite(clientId,fromProfile=false){const cl=state.clients.find(c=>c.id===clientId);if(!cl)return {};let domain='';const url=fromProfile?cl.site_url||'':'';try{domain=new URL(url).hostname.replace(/^www\./,'')}catch{}return {client_id:cl.id,company_name:cl.company_name&&!cl.company_name.includes('@')?cl.company_name:'',site_url:url,domain_name:domain};}
async function load(){if(state.busy)return;const gen=++state.generation;state.ready=false;$('webAdd').disabled=true;$('webTrash').disabled=true;note('Loading website records…');try{
 if(state.trashMode){const [trashed,clients]=await Promise.all([readTrash(),rows('admin_client_records','id,company_name,contact_name,email,site_url')]);if(gen!==state.generation)return;state.trashSites=trashed;state.clients=clients;state.ready=true;render();note();return;}const [sites,projects,clients]=await Promise.all([rows('admin_client_websites','*'),rows('portal_website_projects','id,user_id,display_name,status,updated_at'),rows('admin_client_records','id,company_name,contact_name,email,site_url,portal_user_id,site_status')]);if(gen!==state.generation)return;state.sites=sites;state.projects=projects;state.clients=clients;
 state.projectReady=false;try{const [links,recordLinks,sourceLinks]=await Promise.all([rows('admin_website_project_links','project_id,website_id','project_id'),rows('admin_client_record_links','record_type,record_id,client_id','record_id'),rows('admin_client_links','source,external_id,client_id','external_id')]);if(gen!==state.generation)return;state.projectLinks=links;state.projectClients=recordLinks.filter(l=>l.record_type==='portal_website_projects');state.sourceLinks=sourceLinks;state.projectReady=true;}catch{}
 
 // A separately saved client profile URL must not offer to re-track a site in Trash.
 state.trashVerified=false;if(clients.some(cl=>safeUrl(cl.site_url)&&!sites.some(s=>safeUrl(s.site_url)===safeUrl(cl.site_url)))){try{state.trashSites=await readTrash();state.trashVerified=true;}catch{}}
 if(gen!==state.generation)return;state.ready=true;render();note();if(deepProject){const project=state.projects.find(p=>String(p.id)===deepProject);deepProject=null;if(project&&state.projectReady)editProject(project);else note('Portal project link unavailable.',true);}else if(deepSite){const target=sites.find(r=>String(r.id)===deepSite);deepSite=null;if(target){if(deepDelete){deepDelete=false;confirmTrash(target,false);}else if(deepClientLink){deepClientLink=false;editClientLink(target);}else edit(target);}else note('The requested website is unavailable.',true)}else if(deepParent){const parent=sites.find(r=>String(r.id)===deepParent);deepParent=null;createSubdomain(parent);}else if(deepAdd){deepAdd=false;edit(newSite(returnClient,params.get('fromProfile')==='1'));}}
catch(err){state.ready=false;note('Could not load websites: '+(err.message||String(err)),true);$('webList').textContent='Website records unavailable.';$('webProjects').textContent='Project records unavailable.';}finally{$('webAdd').disabled=!state.ready;$('webTrash').disabled=false;}}
function edit(s={}){
 state.edit=s;state.clientEdit=null;state.projectEdit=null;state.trashAction=null;state.lookup=null;const parent=parentFor(s),sub=Boolean(s.parent_website_id);
 const inputs=(labelText,key,type='text',attrs='')=>'<label>'+e(labelText)+'<input name="'+key+'" type="'+type+'" value="'+e(s[key]||'')+'" '+attrs+'></label>';
 const editor=$('webEditor');editor.hidden=false;
 editor.innerHTML='<header class="ops-panel-head web-dialog-head"><h2 id="webEditorTitle">'+e(s.id?'Manage '+s.company_name:sub?'Add subdomain':'Add website')+'</h2><div class="ops-actions">'+(returnClient?'<a class="ops-btn" href="'+e(clientUrl(returnClient))+'">'+i('arrow-left')+' Client</a>':'')+btn('Close','data-close aria-label="Close website editor"','','x')+'</div></header>'+
 '<form id="webForm" class="web-dialog-form"><div class="ops-detail web-dialog-body"><div class="ops-form">'+
 (sub?'<label class="full">Subdomain<span class="web-domain-input"><input name="subdomain_prefix" type="text" autocapitalize="none" spellcheck="false" placeholder="email" required maxlength="253" aria-label="Subdomain prefix" value="'+e(parent&&s.id?prefixFor(s,parent):'')+'"><span class="web-domain-suffix" aria-label="Main domain">.'+e(parent?.domain_name||'Unavailable')+'</span></span></label>':'<label class="full">Website URL<input name="site_url" type="text" inputmode="url" autocomplete="url" placeholder="example.com" required maxlength="500" value="'+e(s.site_url||'')+'"></label>')+
 (s.id?'<div class="full"><small>Linked client</small><div class="ops-actions">'+(ownerLink(s)||'<strong>Not linked</strong>')+btn(s.client_id?'Manage client':'Link client','data-edit-client-link','','link-2')+'</div></div>':'<label class="full">Linked client (optional)<select name="client_id">'+options([['','No client linked'],...state.clients.map(c=>[c.id,clientName(c)]),...(s.client_id&&!state.clients.some(c=>c.id===s.client_id)?[[s.client_id,'Archived client']]:[])],s.client_id)+'</select></label>')+
 inputs('Business / website name','company_name','text','maxlength="160" placeholder="Defaults to domain"')+
 (sub?'<div><small>Main domain</small><strong class="web-parent-domain">'+e(parent?.domain_name||'Unavailable')+'</strong></div>':inputs('Registered domain','domain_name','text','maxlength="253" placeholder="Auto-filled from URL"'))+
 '</div><details class="ops-section web-advanced" '+(s.id?'open':'')+'><summary>'+i('calendar-clock')+(sub?' Hosting & SSL details (optional)':' Domain & hosting details (optional)')+'</summary><div class="ops-form">'+
 (sub?'':inputs('Registrar','registrar','text','maxlength="160"')+inputs('Domain expiration','domain_expires_on','date')+
 '<div class="full ops-actions">'+btn('Look up .com / .net','data-rdap','','search')+'<a href="https://lookup.icann.org/en" target="_blank" rel="noopener noreferrer" class="ops-btn">ICANN lookup '+i('external-link')+'</a></div>'+
 '<p id="rdapStatus" class="ops-muted full" role="status">'+e(s.expiry_source==='registry_rdap'?'Last registry check '+fmt(s.domain_checked_at)+' · verify billing date with registrar.':'')+'</p>'+
 '<label>Auto-renewal<select name="auto_renew">'+options([['unknown','Unknown'],['on','Enabled'],['off','Disabled']],s.auto_renew||'unknown')+'</select></label>')+
 inputs('Hosting provider','hosting_provider','text','maxlength="160"')+inputs('Hosting renewal','hosting_renews_on','date')+inputs('SSL expiration','ssl_expires_on','date')+
 '</div></details><details class="ops-section web-advanced" '+(s.id?'open':'')+'><summary>'+i('settings')+' Website status & notes (optional)</summary><div class="ops-form">'+
 '<label>Website status (recorded)<select name="health_status">'+options([['unknown','Not checked'],['up','Up'],['down','Down'],['maintenance','Maintenance']],s.health_status||'unknown')+'</select></label><label class="ops-check"><input type="checkbox" name="record_check"> Record check now</label>'+
 inputs('Repository URL','repo_url','url','maxlength="500"')+'<label class="full">Notes<textarea name="notes" rows="3" maxlength="4000">'+e(s.notes||'')+'</textarea></label></div></details></div>'+
 '<footer class="web-dialog-footer"><p id="webFormNotice" role="status" aria-live="polite"></p><div class="ops-actions">'+(safeUrl(s.site_url)?'<a class="ops-btn" href="'+e(safeUrl(s.site_url))+'" target="_blank" rel="noopener noreferrer">Open website '+i('external-link')+'</a>':'')+(s.id?btn('Delete website','data-delete-edit','ops-red','trash-2'):'')+btn('Cancel','data-close')+'<button type="submit" class="ops-btn primary">'+i('check')+' Save website</button></div></footer></form>';
 if(!editor.open&&typeof editor.showModal==='function')editor.showModal();window.lucide?.createIcons();($('webForm')?.elements?.subdomain_prefix||$('webForm')?.elements?.site_url)?.focus();
}
function close(){state.edit=null;state.clientEdit=null;state.projectEdit=null;state.trashAction=null;state.lookup=null;const editor=$('webEditor');if(editor.open&&typeof editor.close==='function')editor.close();editor.hidden=true;editor.replaceChildren();}
function confirmTrash(s,restore=false){
 if(!s||state.busy||!state.ready)return;
 const collection=restore?state.trashSites:state.sites;
 if(restore&&s.parent_website_id&&state.trashSites.some(w=>w.id===s.parent_website_id)){note('Restore the main domain first.',true);return;}
 const group=[s,...(!s.parent_website_id?collection.filter(w=>w.parent_website_id===s.id&&(!restore||w.deletion_batch===s.deletion_batch)):[])];
 if(group.length>500){note('Too many websites in one group. Move individual subdomains first.',true);return;}
 state.edit=null;state.lookup=null;state.trashAction={record:s,restore,ids:group.map(w=>String(w.id))};
 const title=restore?'Restore website'+(group.length>1?'s':''):'Delete website'+(group.length>1?'s':'');
 const editor=$('webEditor');editor.hidden=false;
 editor.innerHTML='<header class="ops-panel-head web-dialog-head"><h2 id="webEditorTitle">'+e(title)+'</h2>'+btn('Close','data-close aria-label="Close website confirmation"','','x')+'</header>'+
 '<form id="webTrashForm" class="web-dialog-form"><div class="ops-detail web-dialog-body"><p><strong>'+e(group.length===1?s.domain_name:group.length+' websites')+'</strong></p>'+
 (group.length>1?'<ul>'+group.map(w=>'<li>'+e(w.domain_name)+'</li>').join('')+'</ul>':'')+
 '<p>'+e(restore?'Restore the selected website records with their saved client links and settings.':'Move these website records to Trash. Your live websites, DNS, hosting, and client profiles will not be deleted.')+'</p>'+
 '<label>Secret password<input type="password" name="secret" required maxlength="256" autocomplete="current-password"></label></div>'+
 '<footer class="web-dialog-footer"><p id="webFormNotice" role="status" aria-live="polite"></p><div class="ops-actions">'+(returnClient?'<a class="ops-btn" href="'+e(clientUrl(returnClient))+'">'+i('arrow-left')+' Client</a>':'')+btn('Cancel','data-close')+'<button type="submit" class="ops-btn '+(restore?'primary':'ops-red')+'">'+i(restore?'rotate-ccw':'trash-2')+' '+(restore?'Restore':'Move to Trash')+'</button></div></footer></form>';
 if(!editor.open&&typeof editor.showModal==='function')editor.showModal();window.lucide?.createIcons();$('webTrashForm')?.elements?.secret?.focus();
}
async function submitTrash(form){
 if(state.busy||!state.trashAction)return;
 const {record,restore,ids}=state.trashAction,masterPassword=String(new FormData(form).get('secret')||'');
 if(form.elements?.secret)form.elements.secret.value='';
 if(!masterPassword){formNote('Enter the secret password.',true);return;}
 const submit=form.querySelector('[type=submit]');state.busy=true;submit.disabled=true;formNote(restore?'Restoring…':'Moving to Trash…');
 try{
  const result=await invokeVault({action:restore?'website-restore':'website-trash',websiteId:record.id,expectedIds:ids,masterPassword});
  if(!result?.ok||result.count!==ids.length)throw Error('Website change not confirmed. Refresh and try again.');
  if(!restore)state.trashSites.push(...state.sites.filter(w=>ids.includes(String(w.id))));
  close();state.busy=false;$('webSearch').value='';$('webFilter').value='all';await load();
  if(state.ready)note(ids.length+' '+(ids.length===1?'website':'websites')+(restore?' restored.':' moved to Trash.'));
 }catch(err){formNote(err.message||'Website change not confirmed.',true);submit.disabled=false;}finally{state.busy=false;}
}
async function lookup(b){const form=$('webForm'),out=$('rdapStatus');if(!form||state.busy)return;let domain;try{domain=domainValue(form.elements.domain_name.value||websiteDomain(websiteUrl(form.elements.site_url.value)));form.elements.domain_name.value=domain;}catch(err){out.textContent=err.message;return;}const tld=domain.split('.').pop();if(!['com','net'].includes(tld)){out.textContent='Use ICANN lookup or your registrar for other extensions.';return;}
 b.disabled=true;out.textContent='Checking public registry…';const current=state.edit;
 try{const res=await fetch('https://rdap.verisign.com/'+tld+'/v1/domain/'+encodeURIComponent(domain),{headers:{Accept:'application/rdap+json'},credentials:'omit',signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('Registry returned '+res.status);const data=await res.json();const event=(data.events||[]).find(x=>x.eventAction==='expiration');if(!event?.eventDate||!/^\d{4}-\d{2}-\d{2}/.test(event.eventDate))throw Error('Registry did not publish an expiration date.');if(state.edit!==current||domainValue(form.elements.domain_name.value)!==domain)return;const date=event.eventDate.slice(0,10);form.elements.domain_expires_on.value=date;state.lookup={domain,date,checked:new Date().toISOString()};out.textContent='Registry expiration: '+fmt(date)+'. Verify your registrar renewal date, then save.';}
 catch(err){if(state.edit===current)out.textContent='Lookup unavailable. Use ICANN or the registrar and enter the date manually. '+(err.message||'');}finally{b.disabled=false;}}
async function save(form){if(state.busy||!state.ready)return;const original=state.edit;const f=new FormData(form),v=k=>String(f.get(k)||'').trim(),nullable=k=>v(k)||null;let record;
 try{const parent=parentFor(original||{}),sub=Boolean(original?.parent_website_id);let site,domain;if(sub){if(!canParent(parent))throw Error('The main domain is unavailable.');domain=subdomainHost(v('subdomain_prefix'),parent);const url=new URL(original?.site_url||'https://'+domain+'/');url.hostname=domain;site=url.href;if(state.sites.some(s=>s.id!==original?.id&&hostname(s.site_url)===domain))throw Error('This website is already tracked. Open its existing record to edit.');}else{site=websiteUrl(v('site_url'));}if(!site||!websiteDomain(site))throw Error('Enter a valid website URL, such as example.com.');domain=sub?domain:domainValue(v('domain_name')||websiteDomain(site));if(!sub&&original?.id&&state.sites.some(w=>w.parent_website_id===original.id)&&(domain!==original.domain_name||![domain,'www.'+domain].includes(hostname(site))))throw Error('This main domain has subdomains. Edit its settings, or move the subdomains first before changing the registered domain.');if(v('repo_url')&&!safeUrl(v('repo_url')))throw Error('Use a valid repository URL.');const name=v('company_name')||domain;if(name.length>160)throw Error('Website name must be 160 characters or fewer.');if(site.length>500)throw Error('Website URL is too long.');const expires=sub?null:nullable('domain_expires_on'),lookup=state.lookup;let source='manual',checked=null;if(lookup&&lookup.domain===domain&&lookup.date===expires){source='registry_rdap';checked=lookup.checked;}else if(original?.domain_name===domain&&original?.domain_expires_on===expires){source=original.expiry_source||'manual';checked=original.domain_checked_at||null;}
 const healthStatus=v('health_status')||'unknown';if(state.sites.some(s=>s.id!==original?.id&&websiteUrl(s.site_url)===site))throw Error('This website is already tracked. Open its existing record to edit or link it.');record={client_id:nullable('client_id'),parent_website_id:original?.parent_website_id||null,company_name:name,site_url:site,domain_name:domain,registrar:sub?null:nullable('registrar'),domain_expires_on:expires,expiry_source:sub?'manual':source,domain_checked_at:sub?null:checked,auto_renew:sub?'unknown':v('auto_renew')||'unknown',hosting_provider:nullable('hosting_provider'),hosting_renews_on:nullable('hosting_renews_on'),ssl_expires_on:nullable('ssl_expires_on'),health_status:healthStatus,health_checked_at:healthStatus==='unknown'?null:(f.has('record_check')||healthStatus!==original?.health_status?new Date().toISOString():original?.health_checked_at||null),repo_url:nullable('repo_url'),notes:nullable('notes'),updated_at:new Date().toISOString()};}
 catch(err){formNote(err.message,true);return;}
 if(original?.id)delete record.client_id;
 state.busy=true;form.querySelector('[type=submit]').disabled=true;formNote('Saving website…');
 try{const q=original?.id?c().from('admin_client_websites').update(record).eq('id',original.id):c().from('admin_client_websites').insert(record);const r=await q.select('id').single();if(r.error)throw r.error;if(!r.data?.id)throw Error('Save was not confirmed.');let linkFailed='',project=original?.project_id?state.projects.find(p=>p.id===original.project_id):null;
 if(project){try{await setProjectLink(project,r.data.id,null);}catch(err){linkFailed=err.message;}}
 close();state.busy=false;$('webSearch').value='';$('webFilter').value='all';await load();if(state.ready){note(linkFailed?'Website saved, but the project link was not confirmed.':project?'Website saved and project linked.':'Website saved.',!!linkFailed);if(linkFailed&&project&&state.projectReady)editProject(project,linkFailed); }}
 catch(err){formNote(err.code==='23505'?'This website is already tracked, including records in Trash. Edit or restore the existing record.':'Save not confirmed: '+(err.message||String(err)),true);form.querySelector('[type=submit]').disabled=false;}finally{state.busy=false;}}
$('webAdd').onclick=()=>{if(state.ready&&!state.busy&&!state.trashMode)edit(newSite(returnClient));};$('webTrash').onclick=()=>{if(state.busy)return;state.trashMode=!state.trashMode;$('webSearch').value='';$('webFilter').value='all';updateMode();$('webList').textContent='Loading…';load();};$('webRefresh').onclick=load;$('webSearch').oninput=render;$('webFilter').onchange=render;
$('webMetrics').addEventListener('click',ev=>{const b=ev.target.closest('[data-web-filter]');if(b){$('webFilter').value=b.dataset.webFilter;render();}});
$('webList').addEventListener('click',ev=>{const clientLink=ev.target.closest('[data-link-client-site]');if(clientLink?.dataset?.linkClientSite){editClientLink(state.sites.find(s=>s.id===clientLink.dataset.linkClientSite));return;}const del=ev.target.closest('[data-delete-site]');if(del?.dataset?.deleteSite){confirmTrash(state.sites.find(s=>String(s.id)===del.dataset.deleteSite));return;}const restore=ev.target.closest('[data-restore-site]');if(restore?.dataset?.restoreSite){confirmTrash(state.trashSites.find(s=>String(s.id)===restore.dataset.restoreSite),true);return;}const copy=ev.target.closest('[data-copy-site]');if(copy?.dataset?.copySite){const site=state.sites.find(s=>s.id===copy.dataset.copySite);if(site&&typeof navigator!=='undefined')navigator.clipboard.writeText(site.site_url).then(()=>note('Website URL copied.')).catch(()=>note('Could not copy.',true));return;}const add=ev.target.closest('[data-subdomain]');if(add?.dataset?.subdomain&&!state.busy){createSubdomain(state.sites.find(s=>s.id===add.dataset.subdomain));return;}const b=ev.target.closest('[data-site]');if(b&&!state.busy){const s=state.sites.find(s=>String(s.id)===b.dataset.site);if(s)edit(s);}});
$('webCandidates').addEventListener('click',ev=>{const b=ev.target.closest('[data-client]');if(!b||!state.ready||state.busy)return;const cl=state.clients.find(x=>String(x.id)===b.dataset.client);if(cl){let domain='';try{domain=new URL(cl.site_url).hostname.replace(/^www\./,'');}catch{}edit({client_id:cl.id,company_name:cl.company_name,site_url:cl.site_url,domain_name:domain});}});
$('webProjects').addEventListener('click',ev=>{const linked=ev.target.closest('[data-linked-site]');if(linked?.dataset?.linkedSite){const site=state.sites.find(w=>w.id===linked.dataset.linkedSite);if(site&&!state.busy)edit(site);return;}const b=ev.target.closest('[data-project]');if(!b?.dataset?.project||state.busy||!state.ready)return;editProject(state.projects.find(x=>String(x.id)===b.dataset.project));});
$('webEditor').addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b||state.busy)return;if(b.hasAttribute('data-close'))close();else if(b.hasAttribute('data-edit-client-link')){if(typeof confirm!=='function'||confirm('Open client linking? Unsaved website edits will be discarded.'))editClientLink(state.edit);}else if(b.hasAttribute('data-client-unlink'))submitClientLink($('webClientForm'),true);else if(b.hasAttribute('data-project-create'))createForProject();else if(b.hasAttribute('data-project-unlink'))submitProject($('webProjectForm'),true);else if(b.hasAttribute('data-delete-edit'))confirmTrash(state.edit);else if(b.hasAttribute('data-rdap'))lookup(b);});
$('webEditor').addEventListener('change',ev=>{const el=ev.target,form=$('webForm');if(!form)return;if(el.name==='client_id'){const cl=state.clients.find(x=>String(x.id)===el.value);if(cl){if(!form.elements.company_name.value)form.elements.company_name.value=cl.company_name||'';if(form.elements.site_url&&!form.elements.site_url.value)form.elements.site_url.value=cl.site_url||'';}}if(el.name==='site_url'){const u=websiteUrl(el.value);if(u){el.value=u;const previous=websiteDomain(websiteUrl(state.edit?.site_url));if(!form.elements.domain_name.value||form.elements.domain_name.value===previous||form.elements.domain_name.dataset.auto==='true'){form.elements.domain_name.value=websiteDomain(u);form.elements.domain_name.dataset.auto='true';}}}if(el.name==='domain_name')el.dataset.auto='false';});
$('webEditor').addEventListener('submit',ev=>{if(ev.target.id==='webForm'){ev.preventDefault();save(ev.target);}else if(ev.target.id==='webTrashForm'){ev.preventDefault();submitTrash(ev.target);}else if(ev.target.id==='webClientForm'){ev.preventDefault();submitClientLink(ev.target);}else if(ev.target.id==='webProjectForm'){ev.preventDefault();submitProject(ev.target);}});
$('webEditor').addEventListener('cancel',ev=>{ev.preventDefault();if(!state.busy)close();});
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',load,{once:true});
})();
