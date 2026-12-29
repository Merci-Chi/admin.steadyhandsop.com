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
 try{const r=await api('sync-square');syncStatus(r.message||'Square refresh finished.');if(r.ok&&$('directoryReview').hidden)await load(false);}
 catch(err){syncStatus('Square refresh unavailable: '+err.message);}
 finally{state.syncing=false;$('directorySync').disabled=false;}
}
function render(data){
 state.items=data.items||[];state.more=!!data.more;
 $('directoryRows').innerHTML=state.items.map((r,i)=>'<tr><td><strong>'+e(label(r))+'</strong><small>'+e(r.id)+'</small></td><td>'+e(r.email||'Not recorded')+'<small>'+e(r.phone||'')+'</small></td><td>'+badge(sourceName[r.source]||r.source,'blue')+'</td><td>'+badge(r.staff?'Team · '+r.role:r.portal?'Portal profile':r.source==='square_record'?'No customer ID':r.status||r.role||'Customer record',r.staff?'warn':'')+'</td><td>'+(r.client_id?badge('Linked','good'):badge('Not linked'))+'</td><td>'+(r.client_id?'<a class="ops-btn" href="clients.html?client='+encodeURIComponent(r.client_id)+'">Open client</a>':'<button type="button" class="ops-btn" data-review="'+i+'">Review &amp; link</button>')+'</td></tr>').join('')||'<tr><td colspan="6" class="ops-empty">No matching records.</td></tr>';
 const all=state.source==='all';
 $('directoryCount').textContent=all?'Up to 10 from each source. Select a source to browse everything.':(state.items.length?(state.offset+1)+'–'+(state.offset+state.items.length):'0')+(data.total!=null?' of '+data.total:' records');
 $('directoryPrev').disabled=all||state.offset===0;$('directoryNext').disabled=all||!state.more;
 $('directoryStatus').textContent=(data.warnings||[]).length?'Some sources were unavailable: '+data.warnings.join(' · '):state.items.length+' records shown'+(all?' · choose a source to page through all results':'');
 $('directoryRows').querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>review(state.items[Number(b.dataset.review)]));
 document.querySelectorAll('[data-source]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.source===state.source)));window.lucide?.createIcons();
}
async function load(allowSync=true){
 const generation=++state.sequence;state.reviewSequence++;$('directoryReview').hidden=true;$('directoryStatus').textContent='Loading records…';$('directoryRows').innerHTML='<tr><td colspan="6" class="ops-empty">Loading records…</td></tr>';$('directoryPrev').disabled=$('directoryNext').disabled=true;
 try{
 const data=await api('list',{source:state.source,query:$('directorySearch').value.trim(),offset:state.offset,staff:$('directoryStaff').checked?'all':'customers'});
 if(generation!==state.sequence)return;render(data);
 if(allowSync&&['square','all','unlinked'].includes(state.source)&&!state.autoSyncAttempted){
  state.autoSyncAttempted=true;if(!data.syncedAt||Date.now()-Date.parse(data.syncedAt)>86400000)sync();else syncStatus('Square directory last synced '+new Date(data.syncedAt).toLocaleString());
 }
 }catch(err){if(generation!==state.sequence)return;$('directoryStatus').textContent='Unable to load: '+err.message;$('directoryRows').innerHTML='<tr><td colspan="6" class="ops-empty">Records unavailable.</td></tr>';}
}
async function review(r){
 if(!r)return;const token=++state.reviewSequence;state.selected=r;
 $('directoryReview').hidden=false;$('directoryReview').innerHTML='<div class="ops-detail"><p>Loading linked identities…</p></div>';
 $('directoryReview').scrollIntoView({block:'nearest',behavior:'smooth'});
 try{
 const [d,c]=await Promise.all([api('review',{source:r.source,id:r.id}),window.steadyHandsCRMClient.from('admin_client_records').select('id,company_name,email').order('company_name')]);if(token!==state.reviewSequence)return;if(c.error)throw Error(c.error.message);
 state.clients=c.data||[];const cand=d.candidate;const possible=[...new Set(d.related.map(x=>x.client_id).filter(Boolean))];const designated=params.get('linkClient')||possible[0]||'';
 const conflict=possible.length>1;
 $('directoryReview').innerHTML='<header class="ops-panel-head"><div><h2>'+e(label(cand))+'</h2><p class="ops-muted">'+e(sourceName[cand.source])+' · '+e(cand.email||cand.phone||cand.id)+'</p></div><button class="ops-btn" id="directoryReviewClose">Close</button></header><div class="ops-detail">'+
 (cand.client_id?'<p>This record is already linked. <a href="clients.html?client='+encodeURIComponent(cand.client_id)+'">Open client</a></p>':'<section class="ops-section"><h3>Link to a business</h3><label class="ops-form-label">Client<select id="directoryTarget"><option value="">Create a new client record</option>'+state.clients.map(x=>'<option value="'+e(x.id)+'" '+(designated===x.id?'selected':'')+'>'+e(x.company_name)+(x.email?' · '+e(x.email):'')+'</option>').join('')+'</select></label><label class="ops-form-label">Business name (new client)<input id="directoryCompany" value="'+e(cand.company||cand.name||cand.email||'')+'" placeholder="Enter business name"></label>'+
 (cand.staff?'<label class="ops-check"><input type="checkbox" id="directoryConfirmStaff"> This is a team account. I intend to link it to a customer.</label>':'')+
 (d.related.length?'<h3>Explicit linked IDs</h3><p class="ops-muted">These existing ID relationships can be included without matching names or contact details.</p>'+d.related.map(x=>'<div class="ops-row"><span>'+e(sourceName[x.source])+'</span><strong>'+e(x.external_id)+(x.client_id?' · already linked':'')+'</strong></div>').join(''):'<p class="ops-muted">No other explicit ID link was found.</p>')+
 (d.suggestions.length?'<h3>Possible matches — review separately</h3>'+d.suggestions.map(x=>'<div class="ops-row"><span>'+e(label(x))+' · '+e(sourceName[x.source])+'</span><small>'+e(x.email||x.phone||x.id)+'</small></div>').join('')+'<p class="ops-muted">Contact matches are not automatically merged.</p>':'')+
 '<button class="ops-btn primary" id="directoryAttach" '+(conflict?'disabled':'')+'>Confirm and link</button><p role="status" id="directoryFeedback">'+(conflict?'Conflicting links must be reviewed before attaching.':'')+'</p></section>')+'</div>';
 $('directoryReviewClose').onclick=()=>{$('directoryReview').hidden=true;state.reviewSequence++;};
 if(cand.client_id)return;
 const toggle=()=>{$('directoryCompany').disabled=!!$('directoryTarget').value;};$('directoryTarget').onchange=toggle;toggle();
 $('directoryAttach').onclick=async()=>{const b=$('directoryAttach');b.disabled=true;const company=$('directoryCompany').value.trim(),clientId=$('directoryTarget').value||null;
 if(!clientId&&!company){$('directoryFeedback').textContent='Enter the business name.';b.disabled=false;return;}
 try{const result=await api('attach',{source:cand.source,id:cand.id,clientId,company,confirmStaff:!!$('directoryConfirmStaff')?.checked});
 if(!result.clientId)throw Error('No client ID returned.');
 const route='clients.html?client='+encodeURIComponent(result.clientId);
 if(window.steadyHandsWorkspaceHost)window.steadyHandsWorkspaceHost.navigateFrom(window,route);else location.href=route;
 }catch(err){$('directoryFeedback').textContent=err.message;b.disabled=false;}
 };
 }catch(err){if(token!==state.reviewSequence)return;$('directoryReview').innerHTML='<p class="ops-empty">'+e(err.message)+'</p>';}
}
let debounce;document.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>{state.source=b.dataset.source;state.offset=0;load();});
$('directorySearch').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(()=>{state.offset=0;load();},280);};
$('directoryStaff').onchange=()=>{state.offset=0;load();};$('directoryRefresh').onclick=()=>load();$('directorySync').onclick=sync;
$('directoryPrev').onclick=()=>{state.offset=Math.max(0,state.offset-30);load();};$('directoryNext').onclick=()=>{if(state.more){state.offset+=30;load();}};
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',()=>load(),{once:true});
})();
