((root)=>{
'use strict';
const labels={new:'New',contacted:'Contacted',in_progress:'In progress',resolved:'Resolved'};
const tabNames=['all',...Object.keys(labels),'trash'];
const defaults={tab:'all',search:'',method:'all',period:'all',from:'',to:'',sort:'newest',size:'50'};
const bucket=r=>r.deleted_at?'trash':r.status;
const validSlug=s=>/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(String(s||''));
const validEmail=s=>/^[^\s@,;<>?&#]+@[^\s@,;<>?&#]+\.[^\s@,;<>?&#]+$/.test(String(s||'').trim());
const previewLink=slug=>validSlug(slug)?'https://steadyhandsop.com/sites/preview.html?site='+encodeURIComponent(slug):'';
// Read the public site's data-only registry; never execute remote JavaScript.
function parseRegistry(source){
 const block=String(source||'').match(/(?:^|\n)\s*previews\s*:\s*\{([^}]{0,100000})\}/);
 const out=new Map();if(!block)return out;
 for(const match of block[1].matchAll(/['"]([a-zA-Z0-9_-]{1,101})['"]\s*:\s*['"]([^'"]+)['"]/g)){
  let url;try{url=new URL(match[2])}catch{continue}
  if(url.origin!=='https://steadyhandsop.com'||url.search||url.hash||url.username||url.password)continue;
  const slug=url.pathname.match(/^\/sites\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,100})\/?$/)?.[1];if(!slug)continue;
  const codes=out.get(slug)||[];codes.push(match[1]);out.set(slug,codes);
 }
 return out;
}
function parseSnapshot(data){
 const result=new Map();if(data?.source!=='https://steadyhandsop.com/config.js'||!Array.isArray(data.entries))return result;
 for(const entry of data.entries){if(!validSlug(entry?.slug)||!validSlug(entry?.code))continue;const codes=result.get(entry.slug)||[];codes.push(entry.code);result.set(entry.slug,codes)}
 return result;
}
function previewCode(slug,registry){
 if(!validSlug(slug)||!registry?.has(slug))return {code:null,reason:'Preview code not listed in the public registry'};
 const aliases=[...new Set(registry.get(slug))],custom=aliases.filter(v=>v.toUpperCase()!==slug.toUpperCase());
 if(custom.length>1)return {code:null,reason:'Multiple preview codes are registered; verify in Preview Access'};
 return {code:custom[0]||(aliases.length?slug.toUpperCase():null),reason:''};
}
function filterRows(rows,f,periods,registry,includeStatus=true){
 const range=periods.range(f.period,new Date(),f.from,f.to),term=f.search.trim().toLowerCase();
 return rows.filter(r=>(!includeStatus||(f.tab==='all'?!r.deleted_at:bucket(r)===f.tab))&&(f.method==='all'||r.contact_method===f.method)&&periods.includes(r.created_at,range)&&(!term||[r.business_name,r.full_name,r.contact_value,r.message,r.developer_name,r.site_slug,previewCode(r.site_slug,registry).code].some(v=>String(v||'').toLowerCase().includes(term)))).sort((a,b)=>(f.sort==='name'?String(a.business_name||'').localeCompare(String(b.business_name||'')):f.sort==='oldest'?Date.parse(a.created_at)-Date.parse(b.created_at):Date.parse(b.created_at)-Date.parse(a.created_at))||String(a.id).localeCompare(String(b.id)));
}
function counts(rows){const result={all:0,new:0,contacted:0,in_progress:0,resolved:0,trash:0};for(const r of rows){if(!r.deleted_at)result.all++;const key=bucket(r);if(Object.hasOwn(result,key)&&key!=='all')result[key]++}return result}
function patchFor(action,status,now=new Date().toISOString()){
 if(action==='trash')return {deleted_at:now,updated_at:now};
 if(action==='restore')return {deleted_at:null,updated_at:now};
 if(action==='status'&&Object.hasOwn(labels,status))return {status,updated_at:now};
 throw Error('Invalid request action');
}
async function fetchRows(db){
 const all=[];for(let offset=0;;offset+=500){const {data,error}=await db.from('preview_developer_requests').select('id,site_slug,business_name,developer_name,full_name,contact_method,contact_value,message,status,created_at,updated_at,deleted_at').order('created_at',{ascending:false}).order('id',{ascending:true}).range(offset,offset+499);if(error)throw Error(error.message||'Unable to load requests');if(!Array.isArray(data))throw Error('Unexpected request response');all.push(...data);if(data.length<500)return all}
}
async function writeBatch(db,targets,action,status){
 let changed=0;const patch=patchFor(action,status);const ids=[...new Set(targets.map(r=>r.id))];
 try{for(let i=0;i<ids.length;i+=100){const part=ids.slice(i,i+100);let q=db.from('preview_developer_requests').update(patch).in('id',part);q=action==='restore'?q.not('deleted_at','is',null):q.is('deleted_at',null);const {data,error}=await q.select('id');if(error)throw Error(error.message||'Update failed');const returned=new Set((data||[]).map(r=>r.id));const n=part.filter(x=>returned.has(x)).length;changed+=n;if(n!==part.length)throw Error('Some requests were changed by another administrator or could not be updated.')}}catch(e){return {changed,error:e.message}}
 return {changed,error:''};
}
if(!root.document){root.SHDeveloperRequestsCore={labels,defaults,bucket,validSlug,validEmail,previewLink,parseRegistry,parseSnapshot,previewCode,filterRows,counts,patchFor,fetchRows,writeBatch};return}
const doc=root.document,$=id=>doc.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>'<i data-lucide="'+n+'"></i>',icons=()=>root.lucide?.createIcons?.(),fmt=v=>v?new Date(v).toLocaleString([], {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Not recorded';
const selection=root.SHSelection.create(),dialog=$('dr-dialog');
const fields={search:'dr-search',method:'dr-method',period:'dr-period',from:'dr-from',to:'dr-to',sort:'dr-sort',size:'dr-size'};
let f={...defaults},rows=[],registry=new Map(),registryState='loading',actor='',client=null,page=0,busy=false,ready=false,error='',message='',detailId=null;
const prefsKey=()=> 'sh.developer-requests.filters.'+actor;
function save(){try{const {search,...p}=f;localStorage.setItem(prefsKey(),JSON.stringify(p))}catch{}}
function loadPrefs(){try{const p=JSON.parse(localStorage.getItem(prefsKey())||'{}');for(const k of Object.keys(defaults))if(k!=='search'&&typeof p[k]==='string')f[k]=p[k]}catch{}}
function sync(){if(!tabNames.includes(f.tab))f.tab='all';for(const [k,id] of Object.entries(fields)){const el=$(id);el.value=f[k];if(el.tagName==='SELECT'&&!el.value){f[k]=defaults[k];el.value=f[k]}}$('dr-custom').hidden=f.period!=='custom'}
const matched=()=>filterRows(rows,f,root.SHOpsPeriod,registry),visible=()=>matched().slice(page*Number(f.size),(page+1)*Number(f.size));
function badge(r){return '<span class="task-badge '+(r.deleted_at?'':r.status==='resolved'?'good':r.status==='new'?'warn':'')+'">'+esc(r.deleted_at?'In Trash':labels[r.status]||r.status)+'</span>'}
function metric(k,n,label,ico){return '<button type="button" class="task-metric request-metric" data-dr-metric="'+k+'"><span>'+icon(ico)+' '+esc(label)+'</span><strong>'+n+'</strong></button>'}
function action(id,key,ico,label,cls=''){return '<button type="button" class="task-icon '+cls+'" data-dr-'+key+'="'+esc(id)+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" '+(busy||!ready?'disabled':'')+'>'+icon(ico)+'</button>'}
function renderSelection(){
 const ids=visible().map(r=>r.id),check=$('dr-page-check'),trash=f.tab==='trash';
 check.disabled=!ready||busy||!ids.length;check.checked=!!ids.length&&ids.every(id=>selection.selected.has(id));check.indeterminate=!check.checked&&ids.some(id=>selection.selected.has(id));
 $('dr-bulk').hidden=!selection.selected.size;$('dr-selected').textContent=selection.selected.size+' selected';$('dr-bulk-status-label').hidden=trash;$('dr-apply').hidden=trash;$('dr-trash').hidden=trash;$('dr-restore').hidden=!trash;
 for(const id of ['dr-apply','dr-trash','dr-restore'])$(id).disabled=busy||!ready;
 for(const row of $('dr-list').querySelectorAll('tr[data-id]')){const checked=selection.selected.has(row.dataset.id);row.classList.toggle('is-selected',checked);const cb=row.querySelector('[data-dr-pick]');cb.checked=checked;cb.disabled=busy||!ready}
}
function render(){
 const scoped=filterRows(rows,f,root.SHOpsPeriod,registry,false),c=counts(scoped);
 $('dr-summary').innerHTML=ready?metric('new',c.new,'New requests','inbox')+metric('contacted',c.contacted,'Contacted','mail-check')+metric('in_progress',c.in_progress,'In progress','clock')+metric('resolved',c.resolved,'Resolved','check-circle-2'):'';
 doc.querySelectorAll('[data-dr-tab]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.drTab===f.tab));b.querySelector('span').textContent=ready?c[b.dataset.drTab]:'—'});
 const all=matched(),size=Number(f.size)||50,pages=Math.max(1,Math.ceil(all.length/size));page=Math.max(0,Math.min(page,pages-1));
 $('dr-list').innerHTML=visible().map(r=>{const code=previewCode(r.site_slug,registry).code;const name=r.business_name||'Unnamed business';
 return '<tr data-id="'+esc(r.id)+'"><td><input type="checkbox" data-dr-pick aria-label="Select '+esc(name)+'"></td><td><button class="task-title" type="button" data-dr-view="'+esc(r.id)+'">'+esc(name)+'</button><small class="task-notes">'+esc(r.message)+'</small></td><td data-label="Contact"><strong>'+esc(r.full_name||'No name')+'</strong><small>'+icon(r.contact_method==='email'?'mail':'message-square')+' '+esc(r.contact_value||'Not provided')+'</small></td><td data-label="Preview"><strong>'+esc(r.site_slug||'Not linked')+'</strong>'+(code?'<small>'+esc(code)+(registryState==='snapshot'?' · cached registry':'')+'</small>':'')+'</td><td data-label="Received">'+esc(fmt(r.created_at))+'</td><td data-label="Status">'+badge(r)+(r.deleted_at?'<small>Was '+esc(labels[r.status]||r.status)+'</small>':'')+'</td><td><div class="task-row-actions">'+action(r.id,'view','eye','View request')+action(r.id,'copy','copy','Copy contact')+(r.deleted_at?action(r.id,'restore','undo-2','Restore'):action(r.id,'trash','trash-2','Move to Trash','task-danger'))+'</div></td></tr>'
 }).join('')||'<tr><td colspan="7" class="task-empty"><div class="dr-empty">'+icon(ready?'inbox':'loader-circle')+'<strong>'+esc(error?'Requests unavailable':ready?'No matching requests':'Loading requests…')+'</strong>'+(ready&&!error?'<small>'+(f.tab==='trash'?'Deleted requests will appear here.':rows.length?'Try changing your filters.':'Messages from website previews will appear here.')+'</small>':'')+'</div></td></tr>';
 $('dr-page').textContent=all.length?(page*size+1)+'–'+Math.min((page+1)*size,all.length)+' of '+all.length+' requests':'0 requests';
 $('dr-prev').disabled=busy||!ready||!page;$('dr-next').disabled=busy||!ready||page>=pages-1;$('dr-refresh').disabled=busy;
 $('dr-status').textContent=error||message||(ready?(!root.SHOpsPeriod.range(f.period,new Date(),f.from,f.to)?'Choose a valid date range.':''):'Loading requests…');
 $('dr-status').classList.toggle('task-error',!!error);renderSelection();icons();
}
function changed(){page=0;selection.clear();message='';sync();save();render()}
function switchTab(tab){if(tabNames.includes(tab)){f.tab=tab;changed()}}
async function loadRegistry(){
 try{const response=await fetch('https://steadyhandsop.com/config.js',{credentials:'omit',cache:'no-cache',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Registry unavailable');registry=parseRegistry(await response.text());registryState=registry.size?'ready':'unavailable'}catch{registryState='unavailable'}
 if(registryState==='unavailable'){
  try{const response=await fetch('preview-registry.json?v=20261229-support-workspace-v8',{credentials:'same-origin',cache:'no-cache'});if(!response.ok)throw Error('Snapshot unavailable');registry=parseSnapshot(await response.json());if(registry.size)registryState='snapshot'}catch{}
 }
 // Don't replace the detail form on a late response: refresh only the preview field.
 render();if(detailId){const row=rows.find(r=>r.id===detailId);if(row&&dialog.open)renderPreview(row)}
}
async function refresh(keepMessage=''){
 if(busy)return;busy=true;error='';message='Loading requests…';render();
 try{rows=await fetchRows(client);ready=true;const known=new Set(rows.map(r=>r.id));for(const id of selection.selected)if(!known.has(id))selection.selected.delete(id);message=keepMessage}
 catch(e){rows=[];ready=false;selection.clear();error=e.message}
 finally{busy=false;render()}
}
function field(label,value,key,r){return '<div class="dr-detail-field"><div><small>'+esc(label)+'</small><strong>'+esc(value||'Not recorded')+'</strong></div>'+(value?action(r.id,'field-copy','copy','Copy '+label).replace('data-dr-field-copy="'+esc(r.id)+'"','data-dr-field-copy="'+esc(key)+'"'):'')+'</div>'}
function renderPreview(r){
 const el=$('dr-preview-field');if(!el)return;const resolved=previewCode(r.site_slug,registry);
 el.innerHTML=resolved.code?field('Preview code',resolved.code,'code',r)+(registryState==='snapshot'?'<small class="dr-detail-muted">From the last synced public registry. Verify in the website preview if it changed.</small>':''):'<div class="task-detail-info">'+esc(registryState==='loading'?'Looking up preview code…':registryState==='unavailable'?'Preview registry unavailable. Open the linked preview to verify its code.':resolved.reason)+'</div>';
 icons()
}
function openDetail(id,focusMessage=false){
 const r=rows.find(x=>x.id===id);if(!r||!ready||busy)return;detailId=id;const url=previewLink(r.site_slug),email=r.contact_method==='email'&&validEmail(r.contact_value),phone=r.contact_method==='text'?String(r.contact_value||'').trim().replace(/[\s().-]/g,''):'';
 $('dr-detail').innerHTML='<header><div><h2>'+esc(r.business_name||'Developer request')+'</h2><small class="dr-detail-muted">Received '+esc(fmt(r.created_at))+'</small></div><button class="task-icon" type="button" data-dr-close aria-label="Close details">'+icon('x')+'</button></header><div class="dr-detail-top">'+badge(r)+(r.deleted_at?'<small>Moved to Trash '+esc(fmt(r.deleted_at))+' · Previous status: '+esc(labels[r.status]||r.status)+'</small>':'')+'</div><section class="dr-detail-section"><h3>Customer message</h3><p class="dr-detail-message">'+esc(r.message||'No message')+'</p></section><section class="dr-detail-section"><h3>Contact</h3>'+field('Name',r.full_name,'name',r)+field(r.contact_method==='email'?'Email':'Phone',r.contact_value,'contact',r)+(r.deleted_at?'':email?'<div id="dr-email-actions"></div>':phone&&/^\+?\d{7,15}$/.test(phone)?'<a class="task-btn" href="sms:'+esc(phone)+'">'+icon('message-square')+' Open Messages</a>':'<small class="dr-detail-muted">No valid email or phone is recorded for this contact method.</small>')+'</section><section class="dr-detail-section"><h3>Website preview</h3>'+field('Preview identifier',r.site_slug,'slug',r)+'<div id="dr-preview-field"></div>'+field('Developer',r.developer_name,'developer',r)+(url?'<a class="task-btn" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+icon('external-link')+' Open website preview</a>':'<small class="dr-detail-muted">Preview link unavailable.</small>')+'</section>'+(r.deleted_at?'<footer><button type="button" class="task-btn" data-dr-restore="'+esc(r.id)+'">'+icon('undo-2')+' Restore request</button></footer>':'<form id="dr-detail-form"><label>Request status<select id="dr-detail-status">'+Object.entries(labels).map(([v,l])=>'<option value="'+v+'" '+(r.status===v?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label><footer><button type="button" class="task-btn task-danger" data-dr-trash="'+esc(r.id)+'">'+icon('trash-2')+' Move to Trash</button><button type="submit" class="task-btn task-primary">'+icon('save')+' Save status</button></footer></form>')+'<p id="dr-detail-notice" role="status" class="dr-detail-muted"></p>';
 renderPreview(r);if(!r.deleted_at)root.SHClientLinks?.mount($('dr-detail'),{type:'preview_developer_requests',id:r.id});
 if(email&&!r.deleted_at)root.SHContextEmail?.mount($('dr-email-actions'),{source:'manual',id:r.contact_value.trim(),email:r.contact_value.trim(),name:r.full_name,company:r.business_name,preview_url:url},'developer-requests.html');
 if(!dialog.open)dialog.showModal();icons();if(focusMessage)$('dr-email-actions')?.querySelector('select')?.focus()
}
function closeDetail(){if(dialog.open)dialog.close();detailId=null}
async function mutate(ids,act,status){
 if(busy||!ready)return;const wanted=new Set(ids),targets=rows.filter(r=>wanted.has(r.id)&&(act==='restore'?!!r.deleted_at:!r.deleted_at));if(!targets.length)return;
 if(act==='trash'&&!root.confirm('Move '+targets.length+' request'+(targets.length===1?'':'s')+' to Trash? You can restore them later.'))return;
 if(act==='restore'&&!root.confirm('Restore '+targets.length+' request'+(targets.length===1?'':'s')+' to their previous status?'))return;
 busy=true;error='';message='Updating requests…';closeDetail();render();const result=await writeBatch(client,targets,act,status);let problem=result.error;selection.clear();
 try{rows=await fetchRows(client);ready=true}catch(e){rows=[];ready=false;problem+=(problem?' · ':'')+'Unable to refresh: '+e.message}
 busy=false;if(result.changed)root.SHNotifyAlerts?.();
 error=problem?result.changed+' of '+targets.length+' updated. '+problem:'';message=problem?'':result.changed+' request'+(result.changed===1?'':'s')+(act==='trash'?' moved to Trash.':act==='restore'?' restored.':' updated.');render()
}
async function copy(value){if(!value)return;let text;try{await navigator.clipboard.writeText(String(value));text='Copied.'}catch{const input=doc.createElement('textarea');input.value=String(value);(dialog.open?dialog:doc.body).append(input);input.select();try{text=doc.execCommand('copy')?'Copied.':'Copy unavailable.'}catch{text='Copy unavailable.'}input.remove()}const notice=$('dr-detail-notice');if(dialog.open&&notice)notice.textContent=text;else{message=text;render()}}
$('dr-period').innerHTML=root.SHOpsPeriod.options();sync();render();
for(const [k,id] of Object.entries(fields))$(id).addEventListener(k==='search'?'input':'change',()=>{f[k]=$(id).value;changed()});
doc.querySelectorAll('[data-dr-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.drTab));
$('dr-summary').onclick=e=>{const b=e.target.closest('[data-dr-metric]');if(b)switchTab(b.dataset.drMetric)};
$('dr-reset').onclick=()=>{f={...defaults};changed()};$('dr-refresh').onclick=()=>{refresh();loadRegistry()};
$('dr-prev').onclick=()=>{page--;render()};$('dr-next').onclick=()=>{page++;render()};
$('dr-page-check').onchange=e=>{selection.setPage(visible().map(r=>r.id),e.target.checked);renderSelection()};$('dr-select-all').onclick=()=>{selection.setPage(matched().map(r=>r.id));renderSelection()};$('dr-clear').onclick=()=>{selection.clear();renderSelection()};
$('dr-apply').onclick=()=>mutate([...selection.selected],'status',$('dr-bulk-status').value);$('dr-trash').onclick=()=>mutate([...selection.selected],'trash');$('dr-restore').onclick=()=>mutate([...selection.selected],'restore');
$('dr-list').addEventListener('click',e=>{if(busy||!ready)return;const tr=e.target.closest('tr[data-id]');if(!tr)return;const button=e.target.closest('button');if(e.shiftKey||e.ctrlKey||e.metaKey||e.target.matches('[data-dr-pick]')){selection.click(tr.dataset.id,matched().map(r=>r.id),e);renderSelection();return}
 if(button){if(button.dataset.drView)openDetail(button.dataset.drView);else if(button.dataset.drCopy)copy(rows.find(r=>r.id===button.dataset.drCopy)?.contact_value);else if(button.dataset.drTrash)mutate([button.dataset.drTrash],'trash');else if(button.dataset.drRestore)mutate([button.dataset.drRestore],'restore');return}openDetail(tr.dataset.id)
});
$('dr-detail').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-dr-close'))closeDetail();else if(b.dataset.drTrash)mutate([b.dataset.drTrash],'trash');else if(b.dataset.drRestore)mutate([b.dataset.drRestore],'restore');else if(b.dataset.drFieldCopy){const r=rows.find(x=>x.id===detailId);if(r)copy(({name:r.full_name,contact:r.contact_value,slug:r.site_slug,developer:r.developer_name,code:previewCode(r.site_slug,registry).code})[b.dataset.drFieldCopy])}});
$('dr-detail').addEventListener('submit',e=>{if(e.target.id!=='dr-detail-form')return;e.preventDefault();if(detailId)mutate([detailId],'status',$('dr-detail-status').value)});
dialog.addEventListener('close',()=>{detailId=null});doc.addEventListener('keydown',e=>{if(ready&&!busy&&!dialog.open&&selection.key(e,visible().map(r=>r.id)))renderSelection()});
async function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;client=root.steadyHandsCRMClient;if(!actor||!client)return;loadPrefs();const target=new URLSearchParams(location.search).get('record');if(target)f={...defaults};sync();loadRegistry();await refresh();if(target&&ready){const r=rows.find(x=>String(x.id)===target);if(r){f.tab=r.deleted_at?'trash':'all';sync();render();openDetail(r.id)}else{message='The requested record no longer exists or is not accessible.';render()}}}
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
