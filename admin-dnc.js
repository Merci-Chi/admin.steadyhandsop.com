(()=>{'use strict';
const $=id=>document.getElementById(id), e=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),date=v=>v?new Date(v).toLocaleString():'—';
const labels={dnc:'DNC',unregistered:'Not registered',review:'Needs review'};
let status='all',cursors=[''],page=0,next=null,seq=0,detailSeq=0,exporting=false,debounce;
async function api(action,args={}){const {data,error}=await window.steadyHandsCRMClient.functions.invoke('admin-dnc-registry',{body:{action,...args}});if(error){let x;try{x=await error.context?.json?.();}catch{}throw Error(x?.error||error.message);}if(data?.error)throw Error(data.error);return data.result;}
function filters(){const r=window.SHOpsPeriod.range($('dncPeriod').value,new Date(),$('dncFrom').value,$('dncTo').value);if(!r)throw Error('Choose a valid date range.');
 return {status,query:$('dncSearch').value.trim(),source:$('dncSource').value,from:r.start?.toISOString()||null,to:r.end?.toISOString()||null};}
async function stats(){try{const r=await api('stats');$('dncMetrics').innerHTML=[['All unique numbers',r.total],['Internal DNC',r.dnc],['Not registered',r.unregistered],['Needs review',r.review]].map(([k,v])=>'<div class="ops-metric"><span>'+e(k)+'</span><strong>'+Number(v).toLocaleString()+'</strong></div>').join('');}catch(err){$('dncMetrics').innerHTML='<p>Counts unavailable: '+e(err.message)+'</p>';}}
const selection=window.SHSelection.create();
let pageNumbers=[];
function syncNumbers(){
 const ids=selection.selected, onPage=pageNumbers.filter(n=>ids.has(n)).length;
 $('dncSelectedTools').hidden=!ids.size;$('dncSelectedCount').textContent=ids.size+' selected';
 const pageCheck=$('dncPickPage');
 pageCheck.indeterminate=onPage>0&&onPage<pageNumbers.length;
 pageCheck.checked=onPage>0&&onPage===pageNumbers.length;
 pageCheck.disabled=!pageNumbers.length;
 $('dncRows').querySelectorAll('[data-number]').forEach(box=>{box.checked=ids.has(box.dataset.number)});
}
$('dncPickPage').onchange=e=>{selection.setPage(pageNumbers,e.target.checked);syncNumbers()};
$('dncRows').addEventListener('click',e=>{
 const box=e.target.closest('tr')?.querySelector('[data-number]');
 if(!box||e.target.closest('button,a')||(e.target!==box&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey))return;
 selection.click(box.dataset.number,pageNumbers,e);syncNumbers();
});
$('dncRows').addEventListener('keydown',e=>{if(selection.key(e,pageNumbers))syncNumbers()});
$('dncClearPicked').onclick=()=>{selection.clear();syncNumbers()};
$('dncCopyPicked').onclick=()=>runExport(true,true);
$('dncExportPicked').onclick=()=>runExport(false,true);
async function load(){pageNumbers=[];syncNumbers();const gen=++seq;$('dncNote')?.remove();$('dncNotice').textContent='Loading numbers…';$('dncPrev').disabled=$('dncNext').disabled=true;$('dncRows').innerHTML='';$('dncDetail').hidden=true;detailSeq++;
 try{const r=await api('list',{...filters(),after:cursors[page]});if(gen!==seq)return;next=r.next;pageNumbers=r.items.map(x=>x.phone);$('dncRows').innerHTML=r.items.map(x=>'<tr><td><input type="checkbox" data-number="'+e(x.phone)+'" aria-label="Select '+e(x.phone)+'"></td><td><strong>'+e((window.SHPhone?.format||String)(x.phone))+'</strong></td><td><span class="ops-badge '+(x.status==='dnc'?'warn':x.status==='review'?'warn':'')+'">'+e(labels[x.status])+'</span></td><td>'+e(x.source||'—')+'</td><td>'+e(date(x.added_at))+'</td><td>'+e(x.linked_leads)+'</td><td><button class="ops-btn" data-detail="'+e(x.phone)+'">Details</button></td></tr>').join('')||'<tr><td colspan="7" class="ops-empty">No numbers match.</td></tr>';syncNumbers();$('dncNotice').textContent='';$('dncPage').textContent='Page '+(page+1)+' · '+r.items.length+' numbers';$('dncPrev').disabled=page===0;$('dncNext').disabled=!next;$('dncRows').querySelectorAll('[data-detail]').forEach(b=>b.onclick=()=>detail(b.dataset.detail));}
 catch(err){if(gen===seq)$('dncNotice').textContent=err.message;}}
function reset(){selection.clear();cursors=[''];page=0;load();}
async function detail(phone){const gen=++detailSeq;const panel=$('dncDetail');panel.hidden=false;panel.innerHTML='<div class="ops-detail">Loading details…</div>';panel.scrollIntoView({block:'nearest'});try{const r=await api('detail',{phone});if(gen!==detailSeq)return;panel.innerHTML='<header class="ops-panel-head"><h2>'+e((window.SHPhone?.format||String)(r.phone))+'</h2><button class="ops-btn" id="dncClose">Close</button></header><div class="ops-detail"><div class="ops-tools"><button class="ops-btn" id="dncCopyOne">Copy number</button>'+(!r.registry?'<button class="ops-btn primary" id="dncMark">Add to DNC</button>':'')+'</div><p><strong>'+e(r.registry?'Internal DNC':'Not in registry')+'</strong> · '+e(r.registry?.source||'No registry record')+' · '+e(date(r.registry?.added_at))+'</p><h3>Linked lead records ('+e(r.link_count)+')</h3>'+r.links.map(l=>'<div class="ops-row"><span>'+e(l.company||l.contact||'Unnamed lead')+' · '+e(l.source)+'<small> '+e((l.primary_phone?'Primary ':'')+(l.alternate_phone?'Alternate':''))+'</small></span><strong>'+e(l.lead_id)+'</strong></div>').join('')+(r.link_count>r.links.length?'<p>Showing the first '+r.links.length+' links.</p>':'')+'<h3>Recorded administrator actions</h3>'+ (r.history.map(x=>'<div class="ops-row"><span>'+e(x.reason)+'</span><strong>'+e(x.actor)+' · '+e(date(x.created_at))+'</strong></div>').join('')||'<p>No administrator action recorded.</p>')+'<h3>Recent linked CRM calls (up to 100)</h3>'+(r.calls.map(x=>'<div class="ops-row"><span>'+e(x.associate||'Unknown associate')+' · '+e(x.outcome||'No outcome')+'</span><strong>'+e(date(x.created_at))+'</strong></div>').join('')||'<p>No linked call records.</p>')+'</div>';$('dncClose').onclick=()=>{panel.hidden=true;detailSeq++;};$('dncCopyOne').onclick=()=>navigator.clipboard.writeText(r.phone).catch(()=>alert('Copy unavailable. Select the number manually.'));if($('dncMark'))$('dncMark').onclick=()=>openAdd(r.phone);}catch(err){if(gen===detailSeq)panel.innerHTML='<p class="ops-empty">'+e(err.message)+'</p>';}}
function openAdd(phone=''){$('dncAddPanel').hidden=false;$('dncForm').reset();$('dncPhone').value=phone;$('dncAddNotice').textContent='';$('dncAddPanel').scrollIntoView({block:'nearest'});}
function download(json,filter){const blob=new Blob([json],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='steady-hands-'+filter.status+'-phones-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function runExport(copy,picked=false){if(exporting||(picked&&!selection.selected.size))return;let f;try{f=filters();}catch(err){$('dncExportNotice').textContent=err.message;return;}exporting=true;$('dncExport').disabled=$('dncCopy').disabled=true;$('dncCopyFallback').hidden=true;$('dncExportNotice').textContent=picked?'Preparing selected JSON list…':'Preparing complete JSON list…';
 const chosen=picked?[...selection.selected]:[];
 const promise=picked?Promise.resolve().then(()=>window.SHDncExport.format(chosen)):window.SHDncExport.collect(args=>api('export',args),f,n=>$('dncExportNotice').textContent='Collected '+n.toLocaleString()+' numbers…');
 // Safari requires clipboard writing to begin during the click, so supply a
 // promise-backed ClipboardItem. Download/visible text is available as fallback.
 let clipboard=null;if(copy&&navigator.clipboard?.write&&window.ClipboardItem){try{clipboard=navigator.clipboard.write([new ClipboardItem({'text/plain':promise.then(s=>new Blob([s],{type:'text/plain'}))})]).then(()=>true,()=>false);}catch{}}
 try{const json=await promise;if(copy){let success=clipboard?await clipboard:false;if(!success&&navigator.clipboard?.writeText)try{await navigator.clipboard.writeText(json);success=true;}catch{}if(!success){$('dncCopyFallback').value=json;$('dncCopyFallback').hidden=false;$('dncCopyFallback').focus();$('dncCopyFallback').select();$('dncExportNotice').textContent='Clipboard permission unavailable. Copy the selected JSON or download it.';}else $('dncExportNotice').textContent=picked?'Selected JSON list copied.':'Complete JSON list copied.';}else{download(json,picked?{status:'selected'}:f);$('dncExportNotice').textContent=picked?'Selected JSON file downloaded.':'Complete JSON file downloaded.';}}
 catch(err){$('dncExportNotice').textContent='Export stopped; no partial list saved. '+err.message;}finally{exporting=false;$('dncExport').disabled=$('dncCopy').disabled=false;}}
document.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{status=b.dataset.status;document.querySelectorAll('[data-status]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));reset();});
$('dncSearch').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(reset,300);};$('dncSource').onchange=reset;$('dncPeriod').onchange=()=>{$('dncCustom').hidden=$('dncPeriod').value!=='custom';reset();};$('dncFrom').onchange=$('dncTo').onchange=reset;
$('dncPrev').onclick=()=>{if(page){page--;load();}};$('dncNext').onclick=()=>{if(next){cursors[++page]=next;load();}};$('dncRefresh').onclick=()=>{stats();reset();};$('dncCopy').onclick=()=>runExport(true);$('dncExport').onclick=()=>runExport(false);
$('dncAdd').onclick=()=>openAdd();$('dncCancel').onclick=()=>{$('dncAddPanel').hidden=true;};$('dncForm').onsubmit=async ev=>{ev.preventDefault();const btn=ev.target.querySelector('button[type=submit]');btn.disabled=true;try{const added=await api('add',{phone:$('dncPhone').value,reason:$('dncReason').value,confirm:$('dncConfirm').checked});$('dncAddNotice').textContent=added?'Restriction saved.':'Number is already restricted.';stats();reset();}catch(err){$('dncAddNotice').textContent=err.message;}finally{btn.disabled=false;}};
function init(){stats();load();}if(window.steadyHandsAdminSession)init();else window.addEventListener('steadyhands:admin-ready',init,{once:true});
})();
