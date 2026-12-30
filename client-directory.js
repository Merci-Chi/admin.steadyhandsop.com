(()=>{'use strict';
const $=id=>document.getElementById(id);
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const params=new URLSearchParams(location.search);
const allowed=['all','users','square','unlinked','crm'];
const state={source:allowed.includes(params.get('source'))?params.get('source'):document.documentElement.dataset.adminPage==='users'?'users':'unlinked',offset:0,more:false,items:[],selected:null,sequence:0,reviewSequence:0,syncing:false,autoSyncAttempted:false,clients:[]};
const sourceName={auth_user:'Registered account',square_customer:'Square customer',square_record:'Square record',crm:'CRM lead'};
const label=r=>r.company||r.name||r.email||r.id;
const badge=(s,t='')=>'<span class="ops-badge '+t+'">'+e(s)+'</span>';
async function api(action,args={}){
 const {data,error}=await window.steadyHandsCRMClient.functions.invoke('admin-client-directory',{body:{action,...args}});
 if(error){let detail;try{detail=await error.context?.json?.();}catch{}throw Error(detail?.error||error.message||'Directory unavailable.');}
 if(data?.error)throw Error(data.error);return data;
}
function syncStatus(s){$('directorySyncStatus').hidden=!s;$('directorySyncStatus').textContent=s;}
async function sync(){
 if(state.syncing)return;state.syncing=true;$('directorySync').disabled=true;syncStatus('Refreshing Steady Hands Square customer directory…');
 try{const r=await api('sync-square');syncStatus(r.message||'Square refresh finished.');if(r.ok&&!state.busy&&$('directoryReview').hidden)await load(false);}
 catch(err){syncStatus('Square refresh unavailable: '+err.message);}
 finally{state.syncing=false;$('directorySync').disabled=false;}
}
const icon=n=>'<i data-lucide="'+n+'" aria-hidden="true"></i>';
const key=r=>r.source+':'+r.id;
const selection=window.SHSelection.create();
const picked=new Map();
const pageIds=()=>state.items.map(key);
function go(route){
 if(window.steadyHandsWorkspaceHost)window.steadyHandsWorkspaceHost.navigateFrom(window,route);
 else location.href=route;
}
function syncSelection(){
 for(const [k] of picked)if(!selection.selected.has(k))picked.delete(k);
 for(const r of state.items)if(selection.selected.has(key(r)))picked.set(key(r),r);
 const n=picked.size,visible=pageIds().filter(id=>selection.selected.has(id)).length;
 $('directoryPage').checked=visible>0&&visible===state.items.length;
 $('directoryPage').indeterminate=!!visible&&visible!==state.items.length;
 $('directoryPage').disabled=!state.items.length;
 $('directoryRows').querySelectorAll('[data-pick]').forEach(input=>{
  const selected=selection.selected.has(input.dataset.pick);input.checked=selected;input.closest('tr').classList.toggle('directory-picked',selected);
 });
 $('directoryActions').hidden=!n;$('directorySelected').textContent=n+' selected'+(n>visible?' · '+(n-visible)+' on other pages':'');
 const moderate=state.source==='users'&&state.owner;
 for(const id of ['directorySpam','directoryLegitimate','directoryDelete']){
  $(id).hidden=!moderate;$(id).disabled=state.busy||n>100||!n;
  $(id).title=n>100?'Review up to 100 accounts at once.':'';
 }
 $('directoryEmail').disabled=state.busy||n>500||!n;
 $('directoryLinkSelected').disabled=state.busy||n>100||!n;
 $('directoryLinkSelected').title=n>100?'Select up to 100 records to link at once.':'';
 if(n>100&&moderate)$('directorySelected').textContent+=' · review up to 100 at once';
}
function clearSelection(){selection.clear();syncSelection();}
function choose(id,event){selection.click(id,pageIds(),event);syncSelection();}
function render(data){
 state.items=data.items||[];state.more=!!data.more;state.owner=data.owner===true;
 const all=state.source==='all',user=state.source==='users';
 $('directorySourceHead').textContent=user?'Signup':'Source';$('directoryRiskHead').textContent=user?'Review':'Record type';
 $('directoryRows').innerHTML=state.items.map((r,i)=>{
  const account=user?new Date(r.accountCreated).toLocaleDateString()+'<small>'+(r.confirmed?'Verified':'Unverified')+'</small>':badge(sourceName[r.source]||r.source,'blue');
  const status=r.staff?'Team · '+r.role:r.portal?'Portal profile':r.source==='square_record'?'No customer ID':r.status||r.role||'Customer record';
  const assessment=r.protectedReason?badge('Protected','blue'):r.disposition==='spam'?badge('Marked spam','bad'):r.disposition==='legitimate'?badge('Legitimate','good'):r.eligible?badge(r.risk>=65?'Likely spam':'Needs review','warn'):badge('Unrated');
  const reason=r.protectedReason||r.disposition==='legitimate'&&'Reviewed by owner'||r.reasons?.join(' · ')||'No flags';
  const risk=user?assessment+'<small>'+e(reason)+'</small>':badge(status,r.staff?'warn':'');
  const link=r.client_id?'<a class="ops-btn" href="clients.html?client='+encodeURIComponent(r.client_id)+'">'+icon('external-link')+' Open client</a>':'<button type="button" class="ops-btn" data-review="'+i+'">'+icon('link-2')+' Review &amp; link</button>';
  return '<tr data-directory-key="'+e(key(r))+'"><td><input type="checkbox" data-pick="'+e(key(r))+'" aria-label="Select '+e(label(r))+'"></td><td><strong>'+e(r.company||r.name||r.email||'Unnamed account')+'</strong><small>'+e(user?status:r.id)+'</small></td><td>'+(r.email?e(r.email):'<span class="directory-no-email">'+icon('mail-warning')+' No email linked</span>')+'<small>'+e((window.SHPhone?.format||String)(r.phone))+'</small></td><td>'+account+'</td><td>'+risk+'</td><td>'+(r.client_id?badge('Linked','good'):badge('Unlinked'))+'</td><td>'+link+'</td></tr>';
 }).join('')||'<tr><td colspan="7" class="ops-empty">No matching records.</td></tr>';
 $('directoryCount').textContent=all?'Up to 10 per source. Choose a tab for the full list.':(state.items.length?(state.offset+1)+'–'+(state.offset+state.items.length):'0')+(data.total!=null?' of '+data.total:' records');
 $('directoryPrev').disabled=all||state.offset===0;$('directoryNext').disabled=all||!state.more;
 $('directoryStatus').textContent=(data.warnings||[]).length?'Some sources were unavailable. '+data.warnings.join(' · '):state.items.length+' shown · Shift selects a range. Ctrl or ⌘ toggles individual rows.'+(user&&!state.owner?' Only the owner can review spam.':'');
 $('directoryRows').querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>review(state.items[Number(b.dataset.review)]));
 $('directoryScroll').scrollTop=0;
 syncSelection();window.lucide?.createIcons();
}
function showSource(){
 const user=state.source==='users',all=state.source==='all';
 for(const id of ['directoryFilterLabel','directorySortLabel'])$(id).hidden=!user;
 $('directoryStaffLabel').hidden=!all&&!user||user&&$('directoryFilter').value==='team';
 $('directorySync').hidden=!['all','unlinked','square'].includes(state.source);
 $('directoryTitle').textContent=user?'Registered accounts':params.has('linkClient')?'Link to this client':'Add or link a client';
 $('directoryHint').textContent=user?'Review up to 100 users at a time. Flags are suggestions. Only the owner can remove unverified accounts with no activity.':'Choose a source, review a match, then confirm which client to link. Original records stay in place.';
 document.querySelectorAll('[data-source]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.source===state.source)));
}
async function load(allowSync=true){
 const generation=++state.sequence;state.reviewSequence++;showSource();
 state.items=[];state.owner=false;syncSelection();$('directoryReview').hidden=true;$('directoryStatus').textContent='Loading records…';$('directoryRows').innerHTML='<tr><td colspan="7" class="ops-empty">Loading records…</td></tr>';$('directoryPrev').disabled=$('directoryNext').disabled=true;
 try{
 const user=state.source==='users',filter=user?$('directoryFilter').value:'all';
 const data=await api('list',{source:state.source,query:$('directorySearch').value.trim(),offset:state.offset,staff:$('directoryStaff').checked||filter==='team'?'all':'customers',filter,sort:user?$('directorySort').value:'name'});
 if(generation!==state.sequence)return;
 if(state.offset&&data.total!=null&&state.offset>=data.total){state.offset=Math.max(0,state.offset-100);return load(false);}
 render(data);
 if(allowSync&&['square','all','unlinked'].includes(state.source)&&!state.autoSyncAttempted){
  state.autoSyncAttempted=true;if(!data.syncedAt||Date.now()-Date.parse(data.syncedAt)>86400000)sync();else syncStatus('Square directory last synced '+new Date(data.syncedAt).toLocaleString());
 }
 }catch(err){if(generation!==state.sequence)return;$('directoryStatus').textContent='Unable to load. '+err.message;$('directoryRows').innerHTML='<tr><td colspan="7" class="ops-empty">Records unavailable.</td></tr>';}
}
function prepEmail(){
 if(!picked.size||picked.size>500)return;
 try{
  const items=Array.from(picked.values()).filter(r=>!r.disabled&&!['spam','disabled','deleted'].includes(r.disposition)).map(r=>({source:r.source,id:r.id,name:r.name,company:r.company,phone:r.phone,website:r.website,domain:r.domain,preview_url:r.preview_url,client_id:r.client_id,email:r.email||'',emails:r.email?[r.email]:[]}));
  if(!items.length){syncStatus('These accounts are suppressed or disabled. Select a different recipient.');return;}
  if(items.length!==picked.size&&!confirm((picked.size-items.length)+' suppressed or disabled accounts will be skipped. Continue with '+items.length+' recipients?'))return;
  sessionStorage.setItem('sh.composeRecipients',JSON.stringify(items));go('email-center.html?compose=directory');
 }catch{syncStatus('Unable to open the selection. Allow session storage or select the recipients in Email Center.');}
}
async function moderate(action){
 if(state.busy||!state.owner||state.source!=='users'||!picked.size||picked.size>100)return;
 state.busy=true;syncSelection();
 const modal=$('directoryConfirm'),panel=$('directoryConfirmation'),ids=[...picked.values()].map(r=>r.id);
 $('directoryConfirmTitle').textContent=action==='delete'?'Review deletion':action==='spam'?'Mark as spam':'Mark legitimate';
 panel.innerHTML='<p>Checking account protections…</p>';modal.showModal();
 try{
  const result=action==='delete'?await api('preview-delete',{ids}):null;
  if(!modal.open)return;
  const allowed=result?.allowed||[...picked.values()].filter(r=>action==='spam'?r.eligible:!r.protectedReason||r.disposition==='spam');
  const n=allowed.length,blocked=ids.length-n;
  const explain=action==='delete'?'Deleting these logins is permanent. Client, billing and review history stay intact. The server checks protections again before deletion.':action==='spam'?'Exclude these users from mail selection. Their logins stay active.':'Keep these accounts and clear any spam mark.';
  const phrase='DELETE '+n;
  panel.innerHTML='<p>'+e(explain)+'</p><strong>'+n+' eligible · '+blocked+' protected or unavailable</strong><ul class="directory-confirm-list">'+allowed.map(r=>'<li>'+icon('user')+' '+e(r.email)+'<small>'+e((r.reasons||[]).join(' · '))+'</small></li>').join('')+'</ul>'+
   (result?.blocked?.length?'<details><summary>Skipped accounts</summary>'+result.blocked.map(r=>'<p>'+e(r.email)+' · '+e(r.protectedReason||'Protected by review')+'</p>').join('')+'</details>':'')+
   (n?'<form id="directoryModerate">'+(action==='delete'?'<label class="ops-form-label">Type <strong>'+phrase+'</strong> to confirm within five minutes<input id="directoryTyped" autocomplete="off" required></label>':'')+'<button class="ops-btn '+(action==='delete'?'ops-red':'primary')+'" id="directoryApply" '+(action==='delete'?'disabled':'')+'>'+icon(action==='delete'?'trash-2':'check')+' '+(action==='delete'?'Delete '+n+' permanently':'Confirm '+n+' accounts')+'</button></form>':'<p>No eligible accounts. Nothing will change.</p>')+'<p role="alert" id="directoryConfirmError"></p>';
  window.lucide?.createIcons();if(!n)return;
  const field=$('directoryTyped'),button=$('directoryApply');
  if(field){field.oninput=()=>{button.disabled=field.value!==phrase;};field.focus();}
  $('directoryModerate').onsubmit=async event=>{
   event.preventDefault();if(button.disabled||field&&field.value!==phrase)return;
   button.disabled=true;state.committing=true;$('directoryCancel').disabled=true;if(field)field.disabled=true;
   try{
    const response=action==='delete'?await api('delete-users',{preview:result.preview,confirm:field.value}):await api('review-users',{ids:allowed.map(r=>r.id),disposition:action});
    const summary=action==='delete'?response.deleted+' deleted · '+response.failed+' failed · '+(response.skipped+blocked)+' skipped':response.updated+' reviewed · '+(response.skipped+blocked)+' skipped';
    modal.close();clearSelection();syncStatus(summary);await load(false);
   }catch(err){$('directoryConfirmError').textContent=err.message+' Close this review and refresh before trying again.';}
   finally{state.committing=false;$('directoryCancel').disabled=false;}
  };
 }catch(err){if(modal.open)panel.textContent=err.message;}
}
$('directoryConfirm').oncancel=ev=>{if(state.committing)ev.preventDefault();};
$('directoryConfirm').onclose=()=>{state.busy=false;state.reviewSequence++;syncSelection();if(state.bulkRefresh){state.bulkRefresh=false;load(false);}};
$('directoryCancel').onclick=()=>$('directoryConfirm').close();
$('directoryDelete').onclick=()=>moderate('delete');$('directorySpam').onclick=()=>moderate('spam');$('directoryLegitimate').onclick=()=>moderate('legitimate');
$('directoryPage').onclick=event=>{selection.setPage(pageIds(),event.currentTarget.checked);syncSelection();};
$('directoryClear').onclick=clearSelection;$('directoryEmail').onclick=prepEmail;$('directoryLinkSelected').onclick=bulkReview;
$('directoryRows').onclick=event=>{
 if(event.target.closest('button,a'))return;
 const row=event.target.closest('[data-directory-key]');
 if(row&&(event.target.closest('[data-pick]')||event.shiftKey||event.ctrlKey||event.metaKey))choose(row.dataset.directoryKey,event);
};
document.addEventListener('keydown',event=>{if(!state.busy&&$('directoryReview').hidden&&selection.key(event,pageIds()))syncSelection();});
async function clientsForLink(){
 const clients=[];
 for(let offset=0;;){
  const {data,error}=await window.steadyHandsCRMClient.from('admin_client_records').select('id,company_name,email,contact_name,site_url').order('company_name').order('id').range(offset,offset+499);
  if(error)throw Error('Unable to load client profiles.');
  if(!data?.length)break;
  clients.push(...data);offset+=data.length;
 }
 return clients;
}
// Review every selected source, including selections from earlier pages.
// The existing server endpoint validates each write and its explicit related IDs.
async function readBulkReviews(rows){
 const results=[];
 for(let i=0;i<rows.length;i+=4){
  const batch=await Promise.all(rows.slice(i,i+4).map(async r=>{
   const d=await api('review',{source:r.source,id:r.id});
   if(!d?.candidate||key(d.candidate)!==key(r)||!Array.isArray(d.related))throw Error('A selected record is unavailable. Refresh the directory and review again.');
   return d;
  }));
  results.push(...batch);
 }
 return results;
}
function bulkSnapshot(reviews){
 return JSON.stringify(reviews.map(({candidate:r,related})=>[key(r),r.client_id||'',!!r.staff,r.company||'',r.name||'',r.email||'',r.phone||'',r.website||'',related.map(x=>[x.source,x.external_id,x.client_id||'']).sort()]));
}
function bulkLinked(reviews){
 return [...new Set(reviews.flatMap(d=>[d.candidate.client_id,...d.related.map(x=>x.client_id)]).filter(Boolean))];
}
function bulkClientLabel(c){
 return [...new Set([c.contact_name,c.company_name,c.email].filter(Boolean))].join(' · ')||c.id;
}
async function bulkReview(){
 if(state.busy||!picked.size||picked.size>100)return;
 const rows=[...picked.values()],modal=$('directoryConfirm'),panel=$('directoryConfirmation');
 const token=++state.reviewSequence;state.busy=true;syncSelection();
 $('directoryReview').hidden=true;
 $('directoryConfirmTitle').textContent='Link '+rows.length+' selected record'+(rows.length===1?'':'s');
 panel.innerHTML='<p role="status">Checking selected records and existing client links…</p>';modal.showModal();
 try{
  const [reviews,clients]=await Promise.all([readBulkReviews(rows),clientsForLink()]);
  if(!modal.open||token!==state.reviewSequence)return;
  const known=bulkLinked(reviews),forced=params.get('linkClient'),fixed=forced||known[0]||'';
  const conflict=known.length>1||!!fixed&&known.some(id=>id!==fixed)||!!fixed&&!clients.some(c=>c.id===fixed);
  const candidates=reviews.map(d=>d.candidate),staff=candidates.some(c=>c.staff);
  const selectedKeys=new Set(candidates.map(key)),extra=new Map();
  for(const d of reviews)for(const x of d.related){
   const k=x.source+':'+x.external_id;
   if(!selectedKeys.has(k))extra.set(k,x);
  }
  const summary='<ul class="directory-confirm-list">'+candidates.map(c=>'<li>'+icon('link-2')+' <strong>'+e(label(c))+'</strong><small>'+e([sourceName[c.source],c.email,(window.SHPhone?.format||String)(c.phone),c.id].filter(Boolean).join(' · '))+(c.client_id?' · Linked':'')+'</small></li>').join('')+'</ul>'+
   (extra.size?'<details><summary>'+extra.size+' additional explicit related record'+(extra.size===1?'':'s')+'</summary><ul class="directory-confirm-list">'+[...extra.values()].map(x=>'<li>'+e(sourceName[x.source]||x.source)+'<small>'+e(x.external_id)+'</small></li>').join('')+'</ul></details>':'');
  if(conflict){
   panel.innerHTML=summary+'<p role="alert">These records point to different or unavailable client profiles. No changes were made. Review the existing links separately before continuing.</p>';window.lucide?.createIcons();return;
  }
  panel.innerHTML=summary+'<form id="directoryBulkForm"><label class="ops-form-label">Client'+(!fixed?'<input type="search" id="directoryBulkSearch" placeholder="Find existing client…" aria-label="Search existing clients">':'')+'<select id="directoryBulkTarget" '+(fixed?'disabled':'')+' required></select></label>'+
   '<div id="directoryBulkNew" hidden><label class="ops-form-label">Primary record for new profile<select id="directoryBulkPrimary">'+candidates.map(c=>'<option value="'+e(key(c))+'">'+e(label(c)+' · '+(c.email||sourceName[c.source])+' · '+c.id)+'</option>').join('')+'</select></label><label class="ops-form-label">Business name<input id="directoryBulkCompany" placeholder="Business name (optional)"></label></div>'+
   (staff?'<label class="ops-check"><input type="checkbox" id="directoryBulkStaff"> I intend to link the selected team account(s) to this client.</label>':'')+
   '<p class="ops-muted">Original records and existing contact details stay intact.</p><button type="submit" class="ops-btn primary" id="directoryBulkApply" disabled>'+icon('link-2')+' Link '+rows.length+' selected</button></form><p role="status" id="directoryBulkFeedback"></p><p id="directoryBulkResult"></p>';
  const target=$('directoryBulkTarget'),find=$('directoryBulkSearch'),primary=$('directoryBulkPrimary'),company=$('directoryBulkCompany'),button=$('directoryBulkApply'),feedback=$('directoryBulkFeedback'),staffCheck=staff?$('directoryBulkStaff'):null;
  const score=c=>Number(!!c.name)*8+Number(!!c.company)*4+Number(c.source==='square_customer')*2+Number(!!c.email)+Number(!!c.phone);
  const best=[...candidates].sort((a,b)=>score(b)-score(a))[0];
  primary.value=key(best);company.value=best.company||'';
  function toggle(){
   const create=target.value==='__new';
   $('directoryBulkNew').hidden=!create;
   const seed=candidates.find(c=>key(c)===primary.value);
   const canCreate=!!seed&&!!(seed.name||seed.email||company.value.trim());
   button.disabled=state.committing||!target.value||target.value==='__choose'||(!create&&!clients.some(c=>c.id===target.value))||(create&&!canCreate)||(staff&&!staffCheck.checked);
   feedback.textContent=create&&!canCreate?'A new profile requires a business name, full name or email.':'';
  }
  function options(previous){
   const q=fixed?'':find.value.trim().toLowerCase();
   const matches=clients.filter(c=>fixed?c.id===fixed:!q||[c.company_name,c.email,c.contact_name,c.site_url,c.id].some(v=>String(v||'').toLowerCase().includes(q)));
   target.innerHTML=(fixed?'':'<option value="__choose">Choose a client…</option><option value="__new">Create one new client</option>')+matches.map(c=>'<option value="'+e(c.id)+'">'+e(bulkClientLabel(c))+'</option>').join('');
   target.value=fixed||(['__new','__choose'].includes(previous)||matches.some(c=>c.id===previous)?previous:'__choose');toggle();
  }
  if(!fixed)find.oninput=()=>options(target.value);
  target.onchange=toggle;primary.onchange=()=>{company.value=candidates.find(c=>key(c)===primary.value)?.company||'';toggle();};company.oninput=toggle;
  if(staffCheck)staffCheck.onchange=toggle;
  options(fixed||'__choose');window.lucide?.createIcons();
  $('directoryBulkForm').onsubmit=async event=>{
   event.preventDefault();if(button.disabled||state.committing||!modal.open)return;
   const creating=target.value==='__new',seed=primary.value,enteredCompany=company.value.trim(),confirmStaff=!!staffCheck?.checked;
   let clientId=creating?null:target.value,confirmed=0,attempted=false;
   const order=creating?[...candidates.filter(c=>key(c)===seed),...candidates.filter(c=>key(c)!==seed)]:candidates;
   state.committing=true;button.disabled=true;$('directoryCancel').disabled=true;
   for(const el of [target,find,primary,company,staffCheck])if(el)el.disabled=true;
   feedback.textContent='Rechecking existing links…';
   try{
    const fresh=await readBulkReviews(rows);
    if(bulkSnapshot(fresh)!==bulkSnapshot(reviews))throw Error('Selected records changed during review. Close and review again.');
    for(const c of order){
     feedback.textContent='Linking '+(confirmed+1)+' of '+rows.length+'…';attempted=true;
     const result=await api('attach',{source:c.source,id:c.id,clientId,company:clientId?'':enteredCompany,confirmStaff:confirmStaff&&!!c.staff});
     if(!result?.clientId||clientId&&result.clientId!==clientId)throw Error('The server did not confirm the expected client.');
     if(!clientId&&clients.some(profile=>profile.id===result.clientId)){clientId=result.clientId;throw Error('The primary record now points to an existing profile. Review that profile before linking the remaining records.');}
     clientId=result.clientId;confirmed++;
    }
    state.bulkRefresh=false;clearSelection();modal.close();go('clients.html?client='+encodeURIComponent(clientId));
   }catch(err){
    state.bulkRefresh=attempted;
    feedback.textContent=(attempted?confirmed+' of '+rows.length+' confirmed. Links already confirmed are saved; remaining records need a fresh review. ':'No writes were attempted. ')+err.message;
    if(attempted&&clientId)$('directoryBulkResult').innerHTML='<a class="ops-btn" href="clients.html?client='+encodeURIComponent(clientId)+'">'+icon('external-link')+' Open client</a>';
    window.lucide?.createIcons();
   }finally{state.committing=false;$('directoryCancel').disabled=false;}
  };
 }catch(err){if(modal.open&&token===state.reviewSequence)panel.textContent=err.message;}
}
async function review(r){
 if(!r)return;const token=++state.reviewSequence;state.selected=r;
 $('directoryReview').hidden=false;$('directoryReview').innerHTML='<div class="ops-detail"><p>Loading linked identities…</p></div>';
 $('directoryReview').scrollIntoView({block:'nearest',behavior:'smooth'});
 try{
 const [d,c]=await Promise.all([api('review',{source:r.source,id:r.id}),clientsForLink()]);if(token!==state.reviewSequence)return;
 state.clients=c;const cand=d.candidate;const possible=[...new Set(d.related.map(x=>x.client_id).filter(Boolean))];const designated=params.get('linkClient')||possible[0]||'';
 const conflict=possible.length>1||!!designated&&possible.length===1&&possible[0]!==designated;
 $('directoryReview').innerHTML='<header class="ops-panel-head"><div><h2>'+e(label(cand))+'</h2><p class="ops-muted">'+e(sourceName[cand.source])+' · '+e(cand.email||(window.SHPhone?.format||String)(cand.phone)||cand.id)+'</p></div><button class="ops-btn" id="directoryReviewClose">'+icon('x')+' Close</button></header><div class="ops-detail">'+
 (cand.client_id?'<p>This record is already linked. <a href="clients.html?client='+encodeURIComponent(cand.client_id)+'">Open client</a></p>':'<section class="ops-section"><h3>Link to a business</h3><label class="ops-search">'+icon('search')+'<input type="search" id="directoryTargetSearch" placeholder="Search existing clients by name, email or website" aria-label="Filter client profiles"></label><label class="ops-form-label">Client<select id="directoryTarget"></select></label><label class="ops-form-label">Business name (new client)<input id="directoryCompany" value="'+e(cand.company||'')+'" placeholder="Enter business name"></label>'+
 (cand.staff?'<label class="ops-check"><input type="checkbox" id="directoryConfirmStaff"> This is a team account. I intend to link it to a customer.</label>':'')+
 (d.related.length?'<h3>Explicit linked IDs</h3><p class="ops-muted">Confirming adds these existing ID relationships to the same client.</p>'+d.related.map(x=>'<div class="ops-row"><span>'+e(sourceName[x.source])+'</span><strong>'+e(x.external_id)+(x.client_id?' · already linked':'')+'</strong></div>').join(''):'<p class="ops-muted">No other explicit ID link was found.</p>')+
 (d.suggestions.length?'<h3>Possible matches — review separately</h3>'+d.suggestions.map(x=>'<div class="ops-row"><span>'+e(label(x))+' · '+e(sourceName[x.source])+'</span><small>'+e(x.email||(window.SHPhone?.format||String)(x.phone)||x.id)+'</small></div>').join('')+'<p class="ops-muted">Contact matches are not automatically merged.</p>':'')+
 '<button class="ops-btn primary" id="directoryAttach" '+(conflict?'disabled':'')+'>'+icon('link-2')+' Confirm and link</button><p role="status" id="directoryFeedback">'+(conflict?'Conflicting links must be reviewed before attaching.':'')+'</p></section>')+'</div>';
 $('directoryReviewClose').onclick=()=>{$('directoryReview').hidden=true;state.reviewSequence++;};
 window.lucide?.createIcons();if(cand.client_id)return;
 const target=$('directoryTarget'),find=$('directoryTargetSearch');
 const toggle=()=>{
  const missing=target.value==='__choose',conflicts=possible.length>1||possible.length===1&&target.value!==possible[0];
  $('directoryAttach').disabled=missing||conflicts;
  $('directoryFeedback').textContent=missing?'Select a matching client, or clear the search to create a new profile.':conflicts?'This record has links to another client. Review those links first.':'';
  $('directoryCompany').disabled=!!target.value;
 };
 const options=(previous)=>{
  const q=find.value.trim().toLowerCase();
  const matches=state.clients.filter(client=>!q||[client.company_name,client.email,client.contact_name,client.site_url,client.id].some(v=>String(v||'').toLowerCase().includes(q)));
  const keep=matches.some(x=>x.id===previous);
  target.innerHTML=(q||previous&&!keep?'<option value="__choose">Choose an existing client</option>':'')+(!q?'<option value="">Create a new client record</option>':'')+
   matches.map(x=>'<option value="'+e(x.id)+'" '+(keep&&previous===x.id?'selected':'')+'>'+e(x.company_name)+(x.email?' · '+e(x.email):'')+'</option>').join('');
  toggle();
 };
 find.oninput=()=>options(target.value);target.onchange=toggle;options(designated);
 $('directoryReview').scrollIntoView({block:'nearest',behavior:'smooth'});
 $('directoryAttach').onclick=async()=>{const b=$('directoryAttach');b.disabled=true;const company=$('directoryCompany').value.trim(),clientId=$('directoryTarget').value||null;
 if(!clientId&&!company&&!cand.name&&!cand.email){$('directoryFeedback').textContent='Enter a business name, full name or email.';b.disabled=false;return;}
 try{const result=await api('attach',{source:cand.source,id:cand.id,clientId,company,confirmStaff:!!$('directoryConfirmStaff')?.checked});
 if(!result.clientId)throw Error('No client ID returned.');
 const route='clients.html?client='+encodeURIComponent(result.clientId);
 go(route);
 }catch(err){$('directoryFeedback').textContent=err.message;b.disabled=false;}
 };
 }catch(err){if(token!==state.reviewSequence)return;$('directoryReview').innerHTML='<p class="ops-empty">'+e(err.message)+'</p>';}
}
function changed(){clearSelection();state.offset=0;load();}
let debounce;
$('directorySearch').value=params.get('query')||'';
document.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>{state.source=b.dataset.source;changed();});
$('directorySearch').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(changed,280);};
for(const id of ['directoryStaff','directoryFilter','directorySort'])$(id).onchange=changed;
$('directoryRefresh').onclick=()=>load();$('directorySync').onclick=sync;
$('directoryPrev').onclick=()=>{state.offset=Math.max(0,state.offset-100);load();};$('directoryNext').onclick=()=>{if(state.more){state.offset+=100;load();}};
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',()=>load(),{once:true});
})();
