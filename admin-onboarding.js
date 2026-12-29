(()=>{"use strict";const client=()=>window.steadyHandsCRMClient;const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let users=[],q='';const notice=document.getElementById('onboardingNotice');const list=document.getElementById('onboardingList');async function api(body){const {data,error}=await client().functions.invoke('admin-onboarding',{body});if(error){let message=error.message;try{const body=await error.context?.json?.();message=body?.error||message}catch{}throw Error(message)}if(data?.error)throw Error(data.error);return data}const D=window.TeamLearningData;let ready=false,loading=false;
const status=u=>u.complete===true?'complete':u.complete===false?(u.step>0?'progress':'not-started'):'unknown';
const labels={'complete':'Completed','progress':'In progress','not-started':'Not started','unknown':'Unavailable'};
const badge=u=>'<span class="ops-badge '+(status(u)==='complete'?'good':status(u)==='progress'?'blue':status(u)==='unknown'?'warn':'')+'">'+labels[status(u)]+'</span>';
function render(){
 if(!ready)return;
 const all=users.filter(u=>document.getElementById('onboardingAccount').value==='all'||D.inactive(u)===(document.getElementById('onboardingAccount').value==='disabled'));
 const filter=document.getElementById('onboardingFilter').value;
 const matches=all.filter(u=>(filter==='all'||status(u)===filter)&&[u.name,u.email,u.role].some(x=>String(x||'').toLowerCase().includes(q)));
 const metric=(k,n)=>'<div class="ops-metric"><span>'+k+'</span><strong>'+n+'</strong></div>';
 document.getElementById('onboardingMetrics').innerHTML=metric('Sales associates',all.length)+metric('Not started',all.filter(u=>status(u)==='not-started').length)+metric('In progress',all.filter(u=>status(u)==='progress').length)+metric('Completed',all.filter(u=>status(u)==='complete').length)+(all.some(u=>status(u)==='unknown')?metric('Status unavailable',all.filter(u=>status(u)==='unknown').length):'');
 list.innerHTML=matches.map(u=>'<tr><td><span class="ops-person"><span class="ops-avatar">'+esc((u.name||u.email||'U').slice(0,2).toUpperCase())+'</span><span><strong>'+esc(u.name||u.email||'Sales associate')+'</strong><small>'+esc(u.email||'')+(D.inactive(u)?' · Disabled':'')+'</small></span></span></td><td>'+badge(u)+'</td><td>'+esc(u.complete===true?'Complete':Number.isInteger(u.step)?'Step '+(u.step+1)+' of 5':'Not recorded')+'</td><td>'+esc(u.trainingCompleted==null?'Not recorded':u.trainingCompleted+' / '+D.lessons.length)+'</td><td><button type="button" class="ops-btn" data-view="'+esc(u.id)+'">View details</button></td></tr>').join('')||'<tr><td colspan="5" class="ops-empty">No matching sales associates.</td></tr>';
 list.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));window.lucide?.createIcons();
}const label=k=>String(k).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const readable=v=>typeof v==='boolean'?(v?'Yes':'No'):Array.isArray(v)?v.map(readable).join(', '):typeof v==='object'?JSON.stringify(v,null,2):String(v);
function rowsFor(obj){return Object.entries(window.SalesAssociateData.clean(obj)||{}).map(([k,v])=>'<div class="onboard-detail-row"><dt>'+esc(label(k))+'</dt><dd>'+esc(readable(v))+'</dd></div>').join('');}
async function view(id){
 const u=users.find(x=>x.id===id);if(!u)return;
 const overlay=document.getElementById('onboardingDetailOverlay'),content=document.getElementById('onboardingDetailBody');
 overlay.hidden=false;content.innerHTML='<p>Loading submitted information…</p>';
 document.getElementById('onboardingDetailTitle').textContent=u.name||u.email||'';
 document.getElementById('onboardingDetailSubtitle').textContent=u.email||'';
 document.getElementById('onboardingReset').onclick=()=>reset(id);
 try{

 let data;
 try{data=await api({action:'details',userId:id});}
 catch(detailError){
  const [pause,actions]=await Promise.all([
   client().from('sh_associate_pause').select('user_id,status,selected_track,submitted_at,signed_at,signature_name,agreement_storage_path,agreement_saved_at').eq('user_id',id).maybeSingle(),
   client().from('sh_individual_agreement_actions').select('*').eq('assigned_email',u.email||'').limit(100)
  ]);
  if(pause.error&&actions.error)throw new Error('Onboarding service: '+detailError.message+'; agreement access: '+pause.error.message+'; '+actions.error.message);
  const signed=(actions.data||[]).map(a=>({Document:a.document_key||a.action_code||'Agreement',Status:a.status||'Unknown',Signed:a.signed_at||a.completed_at||null}));
  data={record:{},onboarding:{},progress:{},agreement:{signatureName:pause.data?.signature_name,agreedAt:pause.data?.signed_at,track:pause.data?.selected_track},personalInformation:{Email:u.email,'Employee name':u.name},workPreferences:{},paymentPreferences:{},training:{},fallbackAgreements:signed,secureNotice:'Full onboarding details are currently unavailable: '+detailError.message};
 }
 const r=data.record||{};
 const onboarding=data.onboarding||{};
 const progress=data.progress||{};
 const training=data.training||{};
 const section=(title,body)=>body?'<section class="onboard-detail-section"><h3>'+esc(title)+'</h3><dl>'+body+'</dl></section>':'';
 const isSubmitted=Boolean(onboarding.complete);
 const info=data.personalInformation||{};
 const work=data.workPreferences||{};
 const agreement=data.agreement||{};
 const payment=data.paymentPreferences||{};
 const total=progress.trainingTotal;
 const done=progress.trainingCompleted??(Array.isArray(training.completedLessons)?training.completedLessons.length:undefined);
 const signed=agreement.signature;
 const signatureMarkup=typeof signed==='string'&&['data:image/png;base64,','data:image/jpeg;base64,','data:image/webp;base64,'].some(prefix=>signed.startsWith(prefix))
  ?'<div class="onboard-detail-row"><dt>Drawn signature</dt><dd><img alt="Employee signature" src="'+esc(signed)+'" style="max-width:100%;max-height:160px;object-fit:contain;background:white;border:1px solid #ddd;border-radius:8px;padding:8px"></dd></div>'
  :'';
 const agreementFields={Acknowledged:agreement.read, 'Signature name':agreement.signatureName, 'Signed at':agreement.agreedAt, 'Agreement track':agreement.track, 'Agreement role':agreement.role};
 const safeLink=typeof r.agreement_url==='string'&&/^https:\/\//i.test(r.agreement_url)?'<p><a href="'+esc(r.agreement_url)+'" target="_blank" rel="noopener noreferrer">View agreement document ↗</a></p>':'';
 const remaining=Object.fromEntries(Object.entries(onboarding).filter(([k])=>!['name','dob','phone','email','address','city','country','region','zip','role','weeklyHours','agreementRead','agreementName','agreementSignature','agreementAt','agreementTrack','agreementRole','paymentMethod','paymentDetail','paymentConsent','complete','step','updatedAt','onboardingVersion','trainingDone'].includes(k)));
 content.innerHTML=
 section('Progress',rowsFor({'Onboarding':isSubmitted?'Completed':progress.status?label(progress.status):undefined,'Current step':progress.step==null?undefined:progress.step+1,'Training lessons completed':done==null?undefined:total==null?done:done+' of '+total,'Onboarding last saved':progress.onboardingUpdatedAt,'Training last saved':progress.trainingUpdatedAt}))+
 section('Employee information',rowsFor(info))+
 section('Hours and work preferences',rowsFor(work))+
 section('Agreement',rowsFor(agreementFields)+signatureMarkup+safeLink)+
 (data.secureNotice?'<p class="onboard-muted">'+esc(data.secureNotice)+'</p>':'')+
 (data.fallbackAgreements?.length?section('Individual agreement actions',data.fallbackAgreements.map(x=>rowsFor(x)).join('')):'')+
 section('Preferred payment',rowsFor(payment))+
 (Object.keys(remaining).length?section('Additional onboarding answers',rowsFor(remaining)):'');

 }catch(err){content.innerHTML='<p role="alert">Could not load onboarding details: '+esc(err.message||String(err))+'</p>';}
}
document.getElementById('onboardingDetailClose').onclick=()=>document.getElementById('onboardingDetailOverlay').hidden=true;
document.getElementById('onboardingDetailOverlay').onclick=e=>{if(e.target===e.currentTarget)e.currentTarget.hidden=true;};
async function load(){
 if(loading||!client()||!window.steadyHandsAdminSession)return;
 loading=true;ready=false;document.getElementById('onboardingRefresh').disabled=true;notice.textContent='Loading onboarding records…';list.innerHTML='';document.getElementById('onboardingMetrics').innerHTML='';
 try{
  const staff=await D.directory(client());
  let records=[],warning='';
  try{const data=await api({action:'list'});records=data.users||[];}catch(e){warning='Full onboarding records unavailable: '+(e.message||e)+'. Only the verified sales associate directory is shown.';}
  const byId=new Map(records.map(u=>[String(u.id||u.user_id),u]));
  users=staff.map(p=>({...byId.get(p.user_id),...p,id:p.user_id,name:D.name(p),role:p.permission.role}));
  ready=true;notice.textContent=warning||'Showing onboarding status for listed sales associates.';render();
  const selected=new URLSearchParams(location.search).get('user');if(selected&&location.hash!=='#training')view(selected);
 }catch(error){notice.textContent='Unable to load onboarding: '+(error.message||error);list.innerHTML='<tr><td colspan="5">No onboarding status assumed.</td></tr>';}
 finally{loading=false;document.getElementById('onboardingRefresh').disabled=false;}
}async function reset(id){const u=users.find(x=>x.id===id);if(!u)return;const name=u.name||u.email;if(!confirm('Reset onboarding AND training progress for '+name+'? This cannot be undone. The employee account will remain active.'))return;let typed=prompt('Type RESET to confirm resetting '+name);if(typed!=='RESET')return;notice.textContent='Resetting '+name+'…';try{await api({action:'reset',userId:id});document.getElementById('onboardingDetailOverlay').hidden=true;window.dispatchEvent(new Event('steadyhands:training-invalidated'));await load();notice.textContent='Onboarding reset for '+name+'. Previous answers were saved in history when available.'}catch(e){notice.textContent='Reset failed: '+(e.message||'Unknown error')}}document.getElementById('onboardingSearch').oninput=e=>{q=e.target.value.trim().toLowerCase();render()};document.getElementById('onboardingRefresh').onclick=load;document.getElementById('onboardingFilter').onchange=render;document.getElementById('onboardingAccount').onchange=render;window.loadTeamOnboarding=()=>{if(!ready)load();};})();
