((root)=>{
'use strict';
const labels={open:'Open',in_progress:'In progress',resolved:'Resolved'}, priorities=['high','normal','low'];
const apps={email:'Email',admin:'Admin',website:'Main website',portal:'Client portal',outreach:'Outreach',team:'Team',onboarding:'Onboarding',training:'Training',demo:'Demo',checkout:'Checkout'};
const defaults={tab:'all',search:'',app:'all',source:'all',priority:'all',period:'all',from:'',to:'',sort:'newest',size:'25'};
const problems={
    mailbox_auth:['Mailbox sign-in failed','The provider could not authenticate the mailbox. Check its server credentials and provisioning.'],
    mailbox_setup:['Mailbox not configured','Verify the mailbox is provisioned and the server-only settings are configured.'],
    mail_timeout:['Mail server timed out','Retry after checking the provider connection.'],
    mail_connection:['Mail server connection failed','Check connectivity and TLS configuration.'],
    mail_busy:['Mail server temporarily busy','Wait before retrying the provider operation.'],
    invalid_recipient:['Invalid recipient','The outgoing address was invalid. Check it before retrying.'],
    recipient_rejected:['Recipient rejected','The provider refused a recipient. Verify the address with the user.'],
    sender_rejected:['Sender rejected','Verify the sending mailbox configuration.'],
    message_rejected:['Message rejected','The provider refused the email. Review the provider status before retrying.'],
    attachment_too_large:['Attachment size limit','Check the attachment size and mailbox storage.'],
    attachment_missing:['Attachment missing','The attachment was not found or could not be restored.'],
    message_missing:['Email unavailable from provider','A saved copy may still be visible. Refresh the mailbox and confirm the message still exists in its server folder.'],
    backup_unavailable:['Backup not confirmed','Check the saved draft or send receipt before making another attempt.'],
    invalid_request:['Invalid mail request','Refresh the application and try the action again.'],
    delivery_unknown:['Delivery not confirmed','Check Sent on the provider before retrying. Do not send a duplicate.'],
    mail_unknown:['Mail service error','Investigate the affected operation using the support code.']
  };
const operationNames={get:'Open email',get_attachment:'Open attachment',list:'List mail',send:'Send email',send_status:'Check delivery',all_inboxes:'All inboxes',all_counts:'Unread counts',connection_test:'Test connection',sync_draft:'Sync draft',sync_sent:'Sync sent copy'};
Object.assign(problems,{
 app_runtime:['Browser application error','A signed-in browser encountered an unhandled error. Reproduce the issue in the affected site; no raw error or page content was retained.'],
 app_request:['Application request failed','A connected application reported a failed operation. Verify the underlying record or service before retrying.'],
 app_reported:['User reported an issue','A visitor or signed-in user requested help and selected the affected area. Only the issue category was recorded.']
});
Object.assign(operationNames,{page:'Page / display',sign_in:'Sign-in',form:'Form / request',payment:'Payments / checkout',email:'Email',other:'Other'});
const problem=r=>problems[r.error_code]||problems.mail_unknown;
const source=r=>['app_runtime','app_request'].includes(r.error_code)?'automatic':r.source;
const sourceLabel=r=>({automatic:'Automatic browser',server:'Server diagnostic',reported:'Reported issue'})[source(r)]||'Unknown';
const bucket=r=>r.deleted_at?'trash':r.status;
const title=r=>problem(r)[0];
const pretty=v=>String(v||'').replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
const parseSearch=v=>String(v||'').trim().replace(/^support code\s*:\s*/i,'').replace(/\.$/,'').toLowerCase();
function filterRows(rows,f,periods,includeStatus=true){
 const range=periods.range(f.period,new Date(),f.from,f.to),term=parseSearch(f.search);
 return rows.filter(r=>(!includeStatus||(f.tab==='all'?!r.deleted_at:bucket(r)===f.tab))&&(f.app==='all'||r.app_key===f.app)&&(f.source==='all'||source(r)===f.source)&&(f.priority==='all'||r.priority===f.priority)&&periods.includes(r.created_at,range)&&(!term||[r.support_code,r.reference,r.mailbox_email,r.reporter_user_id,r.error_code,title(r),r.operation,operationNames[r.operation],apps[r.app_key],sourceLabel(r)].some(v=>String(v||'').toLowerCase().includes(term)))).sort((a,b)=>(f.sort==='priority'?priorities.indexOf(a.priority)-priorities.indexOf(b.priority):f.sort==='repeated'?(b.occurrence_count||1)-(a.occurrence_count||1):0)||(f.sort==='oldest'?Date.parse(a.created_at)-Date.parse(b.created_at):Date.parse(b.created_at)-Date.parse(a.created_at))||String(a.id).localeCompare(String(b.id)));
}
function counts(rows){const c={all:0,open:0,in_progress:0,resolved:0,trash:0};for(const r of rows){if(!r.deleted_at)c.all++;if(Object.hasOwn(c,bucket(r)))c[bucket(r)]++}return c}
function patchFor(act,opts={},now=new Date().toISOString()){
 if(act==='trash')return {deleted_at:now};
 if(act==='restore')return {deleted_at:null};
 if(act==='edit'){
  const p={};if(Object.hasOwn(labels,opts.status))p.status=opts.status;if(priorities.includes(opts.priority))p.priority=opts.priority;
  if(Object.hasOwn(opts,'admin_note')){if(typeof opts.admin_note!=='string'||opts.admin_note.length>4000)throw Error('Invalid notes');p.admin_note=opts.admin_note}
  if(Object.keys(p).length)return p;
 }
 throw Error('Invalid ticket action');
}
async function fetchRows(db){
 const all=[];for(let start=0;;start+=500){const {data,error}=await db.from('sh_email_support_tickets').select('id,reference,support_code,source,error_code,operation,mailbox_email,reporter_user_id,smtp_status,stage,status,priority,admin_note,created_at,updated_at,resolved_at,updated_by,app_key,deleted_at,occurrence_count,last_seen_at').order('created_at',{ascending:false}).order('id',{ascending:true}).range(start,start+499);if(error)throw Error(error.message||'Unable to load tickets');if(!Array.isArray(data))throw Error('Unexpected ticket response');all.push(...data);if(data.length<500)return all}
}
async function writeBatch(db,targets,act,opts){
 let changed=0;const failed=[];const patch=patchFor(act,opts);
 // Compare the version seen by this admin; never overwrite a newer note or status.
 for(const r of targets){try{let q=db.from('sh_email_support_tickets').update(patch).eq('id',r.id).eq('updated_at',r.updated_at);q=act==='restore'?q.not('deleted_at','is',null):q.is('deleted_at',null);const {data,error}=await q.select('id').maybeSingle();if(error||!data)throw Error('Ticket changed or unavailable');changed++}catch{failed.push(r.support_code)}}
 return {changed,failed};
}
if(!root.document){root.SHSupportTicketsCore={apps,defaults,source,bucket,problem,parseSearch,filterRows,counts,patchFor,fetchRows,writeBatch};return}
const doc=root.document,$=id=>doc.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>'<i data-lucide="'+n+'"></i>',icons=()=>root.lucide?.createIcons?.(),fmt=v=>v?new Date(v).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}):'Not recorded';
const selection=root.SHSelection.create(),dialog=$('st-dialog'),fields={search:'st-search',app:'st-app',source:'st-source',priority:'st-priority',period:'st-period',sort:'st-sort',size:'st-size',from:'st-from',to:'st-to'};
const tabNames=['all',...Object.keys(labels),'trash'];
let f={...defaults},rows=[],client=null,actor='',page=0,busy=false,ready=false,error='',message='',detailId=null,dirty=false,detailVersion=null;
const prefsKey=()=> 'sh.support-tickets.filters.'+actor;
function save(){try{const {search,...p}=f;localStorage.setItem(prefsKey(),JSON.stringify(p))}catch{}}
function loadPrefs(){try{const p=JSON.parse(localStorage.getItem(prefsKey())||'{}');for(const k of Object.keys(defaults))if(k!=='search'&&typeof p[k]==='string')f[k]=p[k]}catch{}}
function sync(){if(!tabNames.includes(f.tab))f.tab='all';for(const [k,id] of Object.entries(fields)){const el=$(id);el.value=f[k];if(el.tagName==='SELECT'&&!el.value){f[k]=defaults[k];el.value=f[k]}}$('st-custom').hidden=f.period!=='custom'}
const matched=()=>filterRows(rows,f,root.SHOpsPeriod),visible=()=>matched().slice(page*Number(f.size),(page+1)*Number(f.size));
const badge=r=>'<span class="task-badge '+(bucket(r)==='resolved'?'good':bucket(r)==='open'?'warn':'')+'">'+esc(r.deleted_at?'Trash':labels[r.status]||r.status)+'</span>';
const prio=r=>'<span class="task-badge '+(r.priority==='high'?'st-high':'')+'">'+esc(pretty(r.priority))+'</span>';
const action=(r,key,i,label,cls='')=>'<button class="task-icon '+cls+'" type="button" data-st-'+key+'="'+esc(r.id)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+icon(i)+'</button>';
const metric=(s,c,label,i)=>'<button type="button" class="task-metric '+(f.tab===s?'task-own':'')+'" data-st-metric="'+s+'"><span>'+icon(i)+' '+label+'</span><strong>'+c+'</strong></button>';
function renderSelection(){
 const ids=visible().map(r=>r.id),cb=$('st-page-check');cb.checked=ids.length>0&&ids.every(id=>selection.selected.has(id));cb.indeterminate=!cb.checked&&ids.some(id=>selection.selected.has(id));cb.disabled=!ready||busy;
 $('st-bulk').hidden=!selection.selected.size;$('st-selected').textContent=selection.selected.size+' selected';
 for(const id of ['st-bulk-status-label','st-bulk-priority-label','st-apply','st-trash'])$(id).hidden=f.tab==='trash';
 $('st-restore').hidden=f.tab!=='trash';for(const id of ['st-apply','st-trash','st-restore'])$(id).disabled=busy||!ready;
 for(const tr of $('st-list').querySelectorAll('tr[data-id]')){const selected=selection.selected.has(tr.dataset.id);tr.classList.toggle('is-selected',selected);tr.querySelector('[data-st-pick]').checked=selected}
}
function render(){
 const scoped=filterRows(rows,f,root.SHOpsPeriod,false),c=counts(scoped);
 $('st-summary').innerHTML=ready?metric('all',c.all,'All tickets','list')+metric('open',c.open,'Open','inbox')+metric('in_progress',c.in_progress,'In progress','clock')+metric('resolved',c.resolved,'Resolved','check-circle-2'):'';
 doc.querySelectorAll('[data-st-tab]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.stTab===f.tab));b.querySelector('span').textContent=ready?c[b.dataset.stTab]:'—'});
 const all=matched(),size=Number(f.size)||25,pages=Math.max(1,Math.ceil(all.length/size));page=Math.max(0,Math.min(page,pages-1));
 $('st-list').innerHTML=visible().map(r=>'<tr data-id="'+esc(r.id)+'"><td><input type="checkbox" data-st-pick aria-label="Select '+esc(r.support_code)+'"></td><td><button type="button" class="task-title" data-st-view="'+esc(r.id)+'">'+esc(title(r))+'</button><small>'+esc(r.support_code)+(r.occurrence_count>1?' · '+r.occurrence_count+' occurrences':'')+'</small></td><td><strong>'+esc(apps[r.app_key]||'Unknown')+'</strong><small>'+esc(sourceLabel(r))+(r.mailbox_email?' · '+esc(r.mailbox_email):'')+'</small></td><td>'+esc(fmt(r.created_at))+'</td><td>'+prio(r)+'</td><td>'+badge(r)+(r.deleted_at?'<small>Was '+esc(labels[r.status])+'</small>':'')+'</td><td><div class="task-row-actions">'+action(r,'view','eye','View ticket')+action(r,'copy','copy','Copy support code')+(r.deleted_at?action(r,'restore','undo-2','Restore'):action(r,'trash','trash-2','Move to Trash','task-danger'))+'</div></td></tr>').join('')||'<tr><td colspan="7" class="task-empty"><div class="dr-empty">'+icon(ready?'inbox':'loader-circle')+'<strong>'+esc(error?'Tickets unavailable':ready?'No matching tickets':'Loading tickets…')+'</strong>'+(ready&&!error?'<small>'+(f.tab==='trash'?'Trashed tickets will appear here.':'Reports from connected Steady Hands sites will appear here.')+'</small>':'')+'</div></td></tr>';
 $('st-page').textContent=ready?(all.length?(page*size+1)+'–'+Math.min((page+1)*size,all.length)+' of '+all.length+' tickets':'0 tickets'):'—';
 $('st-prev').disabled=busy||!ready||!page;$('st-next').disabled=busy||!ready||page>=pages-1;$('st-refresh').disabled=busy;
 $('st-status').textContent=error||message||(ready?(!root.SHOpsPeriod.range(f.period,new Date(),f.from,f.to)?'Choose a valid date range.':''):'Loading tickets…');$('st-status').classList.toggle('task-error',!!error);renderSelection();icons()
}
function changed(){page=0;selection.clear();message='';sync();save();render()}
function switchTab(tab){if(tabNames.includes(tab)){f.tab=tab;changed()}}
async function refresh(msg='',deep=false){
 if(busy)return;busy=true;error='';message='Loading tickets…';render();
 try{rows=await fetchRows(client);ready=true;message=msg;const known=new Set(rows.map(r=>r.id));for(const id of selection.selected)if(!known.has(id))selection.selected.delete(id)}
 catch(e){ready=false;error=e.message;rows=[];selection.clear()}finally{busy=false;render()}
 if(deep&&ready){const matches=matched();if(matches.length===1)openDetail(matches[0].id);else if(!matches.length){const found=rows.filter(r=>r.support_code.toLowerCase()===parseSearch(f.search)||String(r.reference).toLowerCase()===parseSearch(f.search));if(found.length===1){f.tab=bucket(found[0])==='trash'?'trash':'all';render();openDetail(found[0].id)}}}
}
function field(label,value,key){return '<div class="dr-detail-field"><div><small>'+esc(label)+'</small><strong>'+esc(value||'Not recorded')+'</strong></div>'+(value&&key?'<button type="button" class="task-icon" data-st-field="'+esc(key)+'" aria-label="Copy '+esc(label)+'" title="Copy '+esc(label)+'">'+icon('copy')+'</button>':'')+'</div>'}
async function linkReporter(r){
 const el=$('st-linked-account');if(!el||!r.reporter_user_id)return;
 try{const {data,error}=await client.functions.invoke('admin-client-directory',{body:{action:'recipients',source:'users',query:r.reporter_user_id}});if(error)throw Error('Directory unavailable');if(detailId!==r.id||!dialog.open)return;
 const reporter=(data?.items||[]).find(u=>u.source==='auth_user'&&u.id===r.reporter_user_id);
 if(!reporter){el.textContent='Reporter account is not available in the approved directory.';return}
 el.innerHTML=field('Linked reporter',reporter.name||reporter.email,'')+field('Directory email',reporter.email,'')+'<a class="task-btn" href="client-directory.html?source=users&query='+encodeURIComponent(r.reporter_user_id)+'">'+icon('user-round')+' View account</a>'+(reporter.client_id?'<a class="task-btn" href="clients.html?client='+encodeURIComponent(reporter.client_id)+'">'+icon('briefcase-business')+' View linked client</a>':'')+'<div id="st-email-actions"></div>';
 if(!r.deleted_at&&source(r)==='reported'&&reporter.email)root.SHContextEmail?.mount($('st-email-actions'),{...reporter,support_code:r.support_code},'support-tickets.html');icons()
 }catch{if(detailId===r.id&&dialog.open)el.textContent='Reporter lookup unavailable. No contact email assumed.'}
}
function openDetail(id){
 const r=rows.find(x=>x.id===id);if(!r||!ready||busy)return;detailId=id;detailVersion={...r};dirty=false;
 $('st-detail').innerHTML='<header><div><h2>'+esc(title(r))+'</h2><small class="dr-detail-muted">'+esc(apps[r.app_key]||'Unknown')+' · '+esc(sourceLabel(r))+'</small></div><button class="task-icon" type="button" data-st-close aria-label="Close details">'+icon('x')+'</button></header><div class="dr-detail-top">'+badge(r)+' '+prio(r)+' <strong>'+esc(r.support_code)+'</strong>'+action(r,'copy','copy','Copy support code')+'</div><p class="task-detail-info">'+esc(problem(r)[1])+'</p><section class="dr-detail-section"><h3>Diagnostics</h3>'+field('Site / app',apps[r.app_key],'')+field('Operation',operationNames[r.operation]||pretty(r.operation),'operation')+field('Error type',r.error_code,'error_code')+field('Full reference',r.reference,'reference')+field('Affected mailbox',r.mailbox_email,'mailbox_email')+field('Provider status',r.smtp_status,'smtp_status')+field('Stage',r.stage,'stage')+field('Received',fmt(r.created_at),'')+field('Last seen',fmt(r.last_seen_at||r.created_at),'')+field('Occurrences',String(r.occurrence_count||1),'')+field('Resolved',fmt(r.resolved_at),'')+'</section><section class="dr-detail-section"><h3>Linked account</h3>'+field('Reporter ID',r.reporter_user_id,'reporter_user_id')+'<div id="st-linked-account" class="st-contact">'+(r.reporter_user_id?'Looking up reporter…':'No verified reporter linked. No email will be sent.')+'</div></section>'+(r.deleted_at?'<section class="dr-detail-section"><h3>Internal notes</h3><p class="dr-detail-message">'+esc(r.admin_note||'No notes')+'</p><small>Moved to Trash '+esc(fmt(r.deleted_at))+'</small></section><footer><button type="button" class="task-btn" data-st-restore="'+esc(r.id)+'">'+icon('undo-2')+' Restore ticket</button></footer>':'<form id="st-detail-form"><div class="task-form-grid"><label>Status<select id="st-detail-status">'+Object.entries(labels).map(([v,l])=>'<option value="'+v+'" '+(r.status===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label><label>Priority<select id="st-detail-priority">'+priorities.map(v=>'<option value="'+v+'" '+(r.priority===v?'selected':'')+'>'+pretty(v)+'</option>').join('')+'</select></label></div><label>Internal notes<textarea id="st-detail-note" maxlength="4000" placeholder="Investigation notes or resolution">'+esc(r.admin_note||'')+'</textarea></label><footer><button type="button" class="task-btn task-danger" data-st-trash="'+esc(r.id)+'">'+icon('trash-2')+' Move to Trash</button><button type="submit" class="task-btn task-primary">'+icon('save')+' Save changes</button></footer></form>')+'<p id="st-detail-notice" role="status" class="dr-detail-muted"></p>';
 if(!r.deleted_at&&source(r)==='reported')root.SHClientLinks?.mount($('st-detail'),{type:'sh_email_support_tickets',id:r.id});if(!dialog.open)dialog.showModal();icons();void linkReporter(r)
}
function closeDetail(force=false){if(dirty&&!force&&!root.confirm('Discard unsaved ticket changes?'))return false;dirty=false;if(dialog.open)dialog.close();detailId=null;detailVersion=null;return true}
async function mutate(ids,act,opts={},single=false){
 if(busy||!ready)return;
 const wanted=new Set(ids),targets=single&&detailVersion?[detailVersion]:rows.filter(r=>wanted.has(r.id)&&(act==='restore'?!!r.deleted_at:!r.deleted_at));if(!targets.length)return;
 if(act==='trash'&&!root.confirm('Move '+targets.length+' ticket(s) to Trash? You can restore them later.'))return;
 if(act==='restore'&&!root.confirm('Restore '+targets.length+' ticket(s) to their previous status?'))return;
 if(act!=='edit'&&!closeDetail())return;
 try{patchFor(act,opts)}catch(e){message=e.message;render();return;}
 busy=true;message='Updating tickets…';render();const result=await writeBatch(client,targets,act,opts);
 busy=false;selection.clear();if(result.changed)root.SHNotifyAlerts?.();
 if(result.failed.length&&single){$('st-detail-notice').textContent='Ticket changed or could not be saved. Copy your notes, close, and refresh before retrying.';render();return}
 closeDetail(true);await refresh(result.changed+' of '+targets.length+' ticket(s) updated.'+(result.failed.length?' Could not update '+result.failed.join(', ')+'. Refresh before retrying.':''))
}
async function copy(v){if(v==null)return;let msg;try{await navigator.clipboard.writeText(String(v));msg='Copied.'}catch{const input=doc.createElement('textarea');input.value=String(v);(dialog.open?dialog:doc.body).append(input);input.select();try{msg=doc.execCommand('copy')?'Copied.':'Copy unavailable.'}catch{msg='Copy unavailable.'}input.remove()}if(dialog.open)$('st-detail-notice').textContent=msg;else{message=msg;render()}}
$('st-app').innerHTML='<option value="all">All sites</option>'+Object.entries(apps).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('');
$('st-period').innerHTML=root.SHOpsPeriod.options();sync();render();
for(const [k,id] of Object.entries(fields))$(id).addEventListener(k==='search'?'input':'change',()=>{f[k]=$(id).value;changed()});
doc.querySelectorAll('[data-st-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.stTab));$('st-summary').onclick=e=>{const b=e.target.closest('[data-st-metric]');if(b)switchTab(b.dataset.stMetric)};
$('st-reset').onclick=()=>{f={...defaults};changed()};$('st-refresh').onclick=()=>{if(!dialog.open)refresh()};
$('st-prev').onclick=()=>{page--;render()};$('st-next').onclick=()=>{page++;render()};
$('st-page-check').onchange=e=>{selection.setPage(visible().map(r=>r.id),e.target.checked);renderSelection()};$('st-select-all').onclick=()=>{selection.setPage(matched().map(r=>r.id));renderSelection()};$('st-clear').onclick=()=>{selection.clear();renderSelection()};
$('st-apply').onclick=()=>mutate([...selection.selected],'edit',{status:$('st-bulk-status').value,priority:$('st-bulk-priority').value});$('st-trash').onclick=()=>mutate([...selection.selected],'trash');$('st-restore').onclick=()=>mutate([...selection.selected],'restore');
$('st-list').addEventListener('click',e=>{if(busy||!ready)return;const tr=e.target.closest('tr[data-id]');if(!tr)return;const b=e.target.closest('button');if(e.shiftKey||e.ctrlKey||e.metaKey||e.target.matches('[data-st-pick]')){selection.click(tr.dataset.id,matched().map(r=>r.id),e);renderSelection();return}if(b){if(b.dataset.stView)openDetail(b.dataset.stView);else if(b.dataset.stCopy)copy(rows.find(r=>r.id===b.dataset.stCopy)?.support_code);else if(b.dataset.stTrash)mutate([b.dataset.stTrash],'trash');else if(b.dataset.stRestore)mutate([b.dataset.stRestore],'restore');return}openDetail(tr.dataset.id)});
$('st-detail').addEventListener('input',e=>{if(e.target.closest('#st-detail-form'))dirty=true});
$('st-detail').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-st-close'))closeDetail();else if(b.dataset.stTrash)mutate([b.dataset.stTrash],'trash');else if(b.dataset.stRestore)mutate([b.dataset.stRestore],'restore');else if(b.dataset.stCopy)copy(detailVersion?.support_code);else if(b.dataset.stField)copy(detailVersion?.[b.dataset.stField])});
$('st-detail').addEventListener('submit',e=>{if(e.target.id!=='st-detail-form')return;e.preventDefault();if(detailId)mutate([detailId],'edit',{status:$('st-detail-status').value,priority:$('st-detail-priority').value,admin_note:$('st-detail-note').value},true)});
dialog.addEventListener('cancel',e=>{e.preventDefault();closeDetail()});dialog.addEventListener('close',()=>{detailId=null;detailVersion=null;dirty=false});
doc.addEventListener('keydown',e=>{if(ready&&!busy&&!dialog.open&&selection.key(e,visible().map(r=>r.id)))renderSelection()});
function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;client=root.steadyHandsCRMClient;if(!actor||!client)return;loadPrefs();const code=new URLSearchParams(location.search).get('code');if(code){f={...defaults,search:code};}sync();refresh('',!!code);setInterval(()=>{if(!doc.hidden&&!busy&&!dialog.open)refresh()},45000)}
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
