(()=>{
const $=s=>document.querySelector(s), db=()=>window.steadyHandsCRMClient;
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safeUrl=v=>{try{const u=new URL(v);return u.protocol==='https:'?u.href:''}catch{return ''}};
const displayDate=v=>v?new Date(/^\d{4}-\d{2}-\d{2}$/.test(v)?v+'T12:00:00':v).toLocaleDateString():'Not recorded';
const state={clients:[],requests:[],signatures:[],subscriptions:[],payments:[],query:'',filter:'all',hosting:'all',team:'all',page:0,perPage:8,selected:null,tab:'overview',profileGeneration:0,errors:{},loaded:{},clientExtras:{},ready:false};
const statusNames={onboarding:'Onboarding',live:'Live',needs_review:'Needs Review',waiting_on_content:'Waiting on Content',inactive:'Inactive'};
const toast=msg=>{$('#clientDataNotice').textContent=msg||''};
const icon=(name)=>'<i data-lucide="'+name+'"></i>';
const nameOf=c=>c.company_name||'Unnamed client';
const initials=v=>String(v||'C').trim().slice(0,1).toUpperCase();
const related=c=>state.requests.filter(r=>c.portal_user_id&&String(r.user_id)===String(c.portal_user_id));
const signed=c=>state.signatures.filter(r=>c.portal_user_id&&String(r.user_id)===String(c.portal_user_id));
const latest=c=>related(c)[0];
const normalized=v=>String(v||'').trim().toLowerCase();
const subscriptionsFor=c=>state.subscriptions.filter(s=>(c.portal_user_id&&s.userid===c.portal_user_id)||(!s.userid&&c.email&&state.clients.filter(x=>normalized(x.email)===normalized(c.email)).length===1&&normalized(s.email)===normalized(c.email)));
const paymentsFor=c=>{const subs=subscriptionsFor(c),ids=new Set(subs.map(s=>s.id)),customers=new Set(subs.map(s=>s.customerid).filter(Boolean));return state.payments.filter(p=>(p.squareid&&ids.has(p.squareid))||(p.customerid&&customers.has(p.customerid))||(c.crmid&&p.crmid===c.crmid));};
const currency=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((Number(n)||0)/100);

function matches(c){
 const q=state.query.trim().toLowerCase();
 return (!q||[c.company_name,c.contact_name,c.email,c.phone,c.site_url,c.assigned_to].some(v=>String(v||'').toLowerCase().includes(q)))
 &&(state.filter==='all'||(state.filter==='active'&&c.billing_status==='active')||(state.filter==='past_due'&&c.billing_status==='past_due')||c.site_status===state.filter)
 &&(state.hosting==='all'||c.hosting_plan===state.hosting)
 &&(state.team==='all'||(c.assigned_to||'Unassigned')===state.team);
}
function render(){
 const counts={all:state.clients.length,active:0,onboarding:0,live:0,needs_review:0,past_due:0};
 state.clients.forEach(c=>{if(c.billing_status==='active')counts.active++;if(c.billing_status==='past_due')counts.past_due++;if(counts[c.site_status]!==undefined)counts[c.site_status]++});
 Object.entries(counts).forEach(([k,v])=>{const el=$('#count-'+k);if(el)el.textContent=v});
 const teams=[...new Set(state.clients.map(c=>c.assigned_to||'Unassigned'))].sort();
 $('#clientTeam').innerHTML='<option value="all">All Team Members</option>'+teams.map(t=>'<option value="'+esc(t)+'" '+(state.team===t?'selected':'')+'>'+esc(t)+'</option>').join('');
 const list=state.clients.filter(matches);const pages=Math.max(1,Math.ceil(list.length/state.perPage));state.page=Math.min(state.page,pages-1);
 const slice=list.slice(state.page*state.perPage,(state.page+1)*state.perPage);
 $('#clientList').innerHTML=slice.map(c=>{
 const r=latest(c),s=signed(c).length>0;
 const contact=c.contact_name||c.email||'Not provided';
 const status=c.site_status||'onboarding';
 return '<tr data-id="'+esc(c.id)+'"><td><button class="client-company" data-open="'+esc(c.id)+'"><span class="client-avatar">'+esc(initials(nameOf(c)))+'</span><span><strong>'+esc(nameOf(c))+'</strong><small>'+esc(c.site_url||'Client account')+'</small></span></button></td>'+
 '<td><strong>'+esc(contact)+'</strong><small>'+esc(c.contact_name?c.email||'No email':'')+'</small></td>'+
 '<td><span class="client-status '+esc(status)+'">'+esc(statusNames[status]||status)+'</span></td>'+
 '<td>'+esc(({standard:'Standard',backend:'Backend',none:'Not set'})[c.hosting_plan]||'Not set')+'</td>'+
 '<td><span class="client-agreement">'+icon(s?'check-circle-2':'minus-circle')+' '+(state.errors.signatures?'Unavailable':!state.loaded.signatures?'Loading…':s?'On file':'Not on file')+'</span></td>'+
 '<td>'+esc(c.assigned_to||'Unassigned')+'</td>'+
 '<td><strong>'+esc(r?displayDate(r.created_at):'—')+'</strong><small>'+esc(r?.title||r?.request_type||'')+'</small></td>'+
 '<td><button class="client-menu" data-open="'+esc(c.id)+'" aria-label="Open client details">'+icon('ellipsis')+'</button></td></tr>';
 }).join('')||'<tr><td colspan="8" class="client-empty">'+(state.clients.length?'No clients match your filters.':'No clients yet. Add a client or convert a lead to get started.')+'</td></tr>';
 $('#clientSummary').textContent=list.length?'Showing '+(state.page*state.perPage+1)+'–'+Math.min(list.length,(state.page+1)*state.perPage)+' of '+list.length+' clients':'0 clients';
 $('#clientPageCount').textContent=(state.page+1)+' / '+pages;$('#clientPrev').disabled=!state.page;$('#clientNext').disabled=state.page>=pages-1;
 document.querySelectorAll('[data-client-filter]').forEach(b=>b.classList.toggle('active',b.dataset.clientFilter===state.filter));
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openClient(b.dataset.open));
 window.lucide?.createIcons();
 renderProfile();
}
function close(){$('#clientOverlay').hidden=true;document.body.style.overflow=''}
function drawer(title,body){
 $('#clientDrawer').innerHTML='<div class="request-drawer-head"><div><span class="admin-kicker">STEADY HANDS ADMIN</span><h2>'+esc(title)+'</h2></div><button type="button" class="request-close" aria-label="Close">'+icon('x')+'</button></div><div class="request-drawer-body">'+body+'</div>';
 $('#clientOverlay').hidden=false;document.body.style.overflow='hidden';$('#clientDrawer .request-close').onclick=close;window.lucide?.createIcons();
}
const input=(label,key,value='',type='text')=>'<label class="client-field">'+esc(label)+'<input name="'+esc(key)+'" type="'+type+'" value="'+esc(value||'')+'"></label>';
const choose=(label,key,choices,value)=>'<label class="client-field">'+esc(label)+'<select name="'+key+'">'+choices.map(([v,t])=>'<option value="'+v+'" '+(v===value?'selected':'')+'>'+t+'</option>').join('')+'</select></label>';
function form(c={}){
 return '<form id="clientEditForm">'+
 input('Business name','company_name',c.company_name)+input('Contact name','contact_name',c.contact_name)+input('Email','email',c.email,'email')+input('Phone','phone',c.phone,'tel')+input('Website URL','site_url',c.site_url,'url')+
 choose('Site status','site_status',Object.entries(statusNames),c.site_status||'onboarding')+
 choose('Hosting plan','hosting_plan',[['none','Not set'],['standard','Standard'],['backend','Backend']],c.hosting_plan||'none')+
 choose('Billing status','billing_status',[['unknown','Unknown'],['active','Active'],['past_due','Past due'],['canceled','Canceled']],c.billing_status||'unknown')+
 input('Assigned team member','assigned_to',c.assigned_to)+
 '<label class="client-field">Internal notes<textarea name="notes" rows="4">'+esc(c.notes||'')+'</textarea></label>'+
 '<p id="clientFormFeedback" class="client-notice"></p><button type="submit" class="client-btn primary">Save Client</button></form>';
}
function attachForm(c){
 const formEl=$('#clientEditForm');formEl.onsubmit=async e=>{
 e.preventDefault();const btn=formEl.querySelector('button[type=submit]');btn.disabled=true;
 const data=Object.fromEntries(new FormData(formEl));
 data.company_name=String(data.company_name||'').trim();
 if(!data.company_name){$('#clientFormFeedback').textContent='Business name is required.';btn.disabled=false;return}
 Object.keys(data).forEach(k=>{if(data[k]==='')data[k]=null});
 if(c?.portal_user_id)data.portal_user_id=c.portal_user_id;
 const result=c?.id?await db().from('admin_client_records').update(data).eq('id',c.id):await db().from('admin_client_records').insert(data);
 btn.disabled=false;
 if(result.error){$('#clientFormFeedback').textContent=result.error.message;return}
 close();await load();toast('Client saved successfully.');
 };
}
function edit(c){drawer(c?.id?'Edit Client':'New Client',form(c));attachForm(c)}
const tabs=[['overview','Overview'],['websites','Websites & domains'],['billing','Billing'],['requests','Requests'],['agreements','Agreements'],['integrations','Integrations & access']];
const badge=(value,kind='')=>'<span class="ops-badge '+kind+'">'+esc(value)+'</span>';
const section=(title,body)=>'<section class="ops-section"><h3>'+esc(title)+'</h3>'+body+'</section>';
const row=(label,value,copy=false)=>'<div class="ops-row"><span>'+esc(label)+'</span><div class="client-profile-value"><strong>'+esc(value||'Not recorded')+'</strong>'+(copy&&value?'<button type="button" class="ops-btn" data-copy="'+esc(value)+'" aria-label="Copy '+esc(label)+'">'+icon('copy')+'</button>':'')+'</div></div>';
const urlLink=(value,label)=>safeUrl(value)?'<a href="'+esc(safeUrl(value))+'" target="_blank" rel="noopener noreferrer">'+esc(label||value)+' '+icon('external-link')+'</a>':'Not recorded';
const msg=v=>'<p class="ops-muted">'+esc(v)+'</p>';
const navLink=(route,label)=>'<a class="ops-btn" href="'+esc(route)+'">'+esc(label)+' '+icon('chevron-right')+'</a>';
const profile=()=>state.clients.find(c=>String(c.id)===state.selected);
const setAddress=()=>{const u=new URL(location.href);if(state.selected){u.searchParams.set('client',state.selected);u.hash=state.tab;}else{u.searchParams.delete('client');u.hash='';}history.replaceState(null,'',u);};
function renderProfile(){
 const c=profile();$('#clientDirectory').hidden=!!c;$('#clientProfile').hidden=!c;if(!c)return;
 const people=state.clients.filter(matches);if(!people.some(x=>x.id===c.id))people.unshift(c);
 const site=statusNames[c.site_status]||c.site_status||'Not recorded';
 $('#clientProfile').innerHTML='<button type="button" class="ops-btn" id="clientBack">'+icon('arrow-left')+' All clients</button><div class="ops-split"><section class="ops-panel"><header class="ops-panel-head"><h2>Clients</h2></header><div class="ops-tools"><label class="ops-search">'+icon('search')+'<input id="clientProfileSearch" type="search" placeholder="Find client…" value="'+esc(state.query)+'" aria-label="Find client"></label></div><div class="ops-list client-profile-list">'+people.map(x=>'<button class="ops-list-person" type="button" data-select-client="'+esc(x.id)+'" aria-pressed="'+(x.id===c.id)+'"><span class="ops-person"><span class="ops-avatar">'+esc(initials(nameOf(x)))+'</span><span><strong>'+esc(nameOf(x))+'</strong><small>'+esc(x.email||x.contact_name||'')+'</small></span></span></button>').join('')+'</div></section><section class="ops-panel"><header class="ops-panel-head"><div class="ops-person"><span class="ops-avatar">'+esc(initials(nameOf(c)))+'</span><span><h2>'+esc(nameOf(c))+'</h2><small>'+esc(c.contact_name||c.email||'')+'</small></span></div><div class="ops-actions">'+badge(site,c.site_status==='live'?'good':'')+'<button type="button" class="ops-btn primary" id="clientEdit">'+icon('pencil')+' Edit client</button></div></header><div class="ops-tabs" role="tablist">'+tabs.map(([k,t])=>'<button type="button" role="tab" aria-selected="'+(state.tab===k)+'" data-profile-tab="'+k+'">'+t+'</button>').join('')+'</div><div class="ops-detail" id="clientProfileBody"></div><p id="clientProfileNotice" role="status" class="ops-footer"></p></section></div>';
 $('#clientBack').onclick=()=>{state.selected=null;state.tab='overview';setAddress();render();};
 $('#clientEdit').onclick=()=>edit(c);
 document.querySelectorAll('[data-select-client]').forEach(b=>b.onclick=()=>openClient(b.dataset.selectClient));
 document.querySelectorAll('[data-profile-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.profileTab;setAddress();renderProfile();loadProfileTab();});
 $('#clientProfileSearch').oninput=e=>{state.query=e.target.value;$('#clientSearch').value=state.query;renderProfile();const s=$('#clientProfileSearch');s.focus();s.setSelectionRange(s.value.length,s.value.length);};
 renderProfileBody();window.lucide?.createIcons();
}
function renderProfileBody(){
 const c=profile(),body=$('#clientProfileBody');if(!c||!body)return;
 const extras=state.clientExtras[c.id]||{},requests=related(c),signatures=signed(c);
 const requestsUnavailable=state.errors.requests?'Request records unavailable.':!state.loaded.requests?'Loading request records…':null;
 const signatureUnavailable=state.errors.signatures?'Agreement records unavailable.':!state.loaded.signatures?'Loading agreement records…':null;
 let html='';
 if(state.tab==='overview'){
  html=section('Contact information',row('Contact',c.contact_name,true)+row('Email',c.email,true)+row('Phone',c.phone,true)+row('Website',c.site_url,true)+(safeUrl(c.site_url)?'<p>'+urlLink(c.site_url,'Open website')+'</p>':''))+
     section('Account overview',row('Site status',statusNames[c.site_status]||c.site_status)+row('Hosting plan',c.hosting_plan)+row('Billing status (saved)',c.billing_status)+row('Assigned to',c.assigned_to)+row('Portal account',c.portal_user_id?'Linked':'Not linked')+row('Agreement',signatureUnavailable||(signatures.length?'On file':'No signature recorded'))+row('Recent requests',requestsUnavailable||String(requests.length)))+
     section('Internal notes','<p class="client-profile-notes">'+esc(c.notes||'No notes yet.')+'</p>')+
     '<details class="ops-section"><summary>Advanced actions</summary><p class="ops-muted">Remove this client from the admin client directory. Portal account and related records will remain.</p><button class="ops-btn ops-red" id="clientRemove">Remove client</button></details>';
 }else if(state.tab==='websites'){
  const records=extras.websites;
  html=section('Tracked websites',records===undefined?msg('Loading website registry…'):extras.websiteError?msg('Website registry unavailable: '+extras.websiteError):records.length?records.map(w=>'<article class="ops-lesson"><div><h3>'+esc(w.domain_name||w.site_url)+'</h3><p>'+urlLink(w.site_url)+'</p></div>'+badge(w.health_status==='unknown'?'Not checked':w.health_status+' · recorded',w.health_status==='up'?'good':w.health_status==='down'?'bad':'')+'<div class="client-profile-fields">'+row('Registrar',w.registrar)+row('Domain expiry',displayDate(w.domain_expires_on))+row('Expiry source',w.expiry_source==='registry_rdap'?'Registry RDAP':'Manual record')+row('Hosting provider',w.hosting_provider)+row('Hosting renewal',displayDate(w.hosting_renews_on))+row('SSL expiry',displayDate(w.ssl_expires_on))+row('Last health check',displayDate(w.health_checked_at))+'</div></article>').join(''):msg('No website registry record linked to this client.'))+navLink('client-websites.html','Manage websites and renewals');
 }else if(state.tab==='billing'){
  if(!state.loaded.billing)html=msg('Loading Square billing records…');
  else {
   const subs=subscriptionsFor(c),payments=paymentsFor(c).sort((a,b)=>new Date(b.paid||b.created||0)-new Date(a.paid||a.created||0));
   html=section('Hosting and billing',row('Hosting plan',c.hosting_plan)+row('Saved billing status',c.billing_status))+
   section('Square subscriptions',state.errors.subscriptions?msg('Subscription records unavailable.'):subs.length?subs.map(s=>row((s.plan||'Subscription')+' · '+(s.status||'Unknown')+' · '+(s.cadence||''),currency(s.amount))).join(''):msg('No subscription matched the linked portal account or unique client email.'))+
   section('Payment history',state.errors.payments?msg('Payment records unavailable.'):payments.length?payments.slice(0,30).map(p=>row(displayDate(p.paid||p.created)+' · '+(p.status||'Unknown'),currency(p.amount))).join(''):msg('No matched payments in the synced history.'))+
   section('Invoices & payment links',(requestsUnavailable?msg(requestsUnavailable):requests.flatMap(r=>['square_invoice_url','invoice_url','square_payment_url','payment_link','payment_url','checkout_url'].filter(k=>safeUrl(r[k])).map(k=>'<p>'+urlLink(r[k],k.replaceAll('_',' '))+'</p>')).join('')||msg('No recorded payment links.'))+'<a class="ops-btn" href="https://app.squareup.com/dashboard/invoices" target="_blank" rel="noopener noreferrer">Open Square Invoices</a>');
  }
 }else if(state.tab==='requests'){
  html=section('Client requests',requestsUnavailable?msg(requestsUnavailable):requests.length?requests.map(r=>row(displayDate(r.created_at),r.title||r.request_type||'Service request')).join(''):msg('No linked requests on file.'))+navLink('requests.html','Open requests')+navLink('support-tickets.html','Open support tickets');
 }else if(state.tab==='agreements'){
  html=section('Signed agreements',signatureUnavailable?msg(signatureUnavailable):signatures.length?signatures.map((s,i)=>'<div class="ops-row"><span>'+esc(s.agreement_title||s.agreement_version||'Agreement')+'<small> · '+esc(displayDate(s.created_at))+'</small></span><button class="ops-btn" data-signature="'+i+'">View signature</button></div>').join(''):msg('No signature recorded. Client status is independent of signatures.'));
 }else if(state.tab==='integrations'){
  const records=extras.integrations;
  html=section('Portal access',row('Portal account',c.portal_user_id?'Linked':'No linked portal account')+navLink('users.html','Manage users & access'))+
  section('Recorded integration authorizations',records===undefined?msg('Loading authorizations…'):extras.integrationError?msg('Integration records unavailable: '+extras.integrationError):records.length?records.map(r=>{const status=r.disconnected_at&&(!r.connected_at||Date.parse(r.disconnected_at)>=Date.parse(r.connected_at))?'Disconnected':r.connected_at?'Connected (recorded)':'Awaiting connection';return '<div class="ops-row"><span>'+esc(r.provider||'Provider')+' · '+esc(r.choice||'')+'</span>'+badge(status,r.connected_at&&status.startsWith('Connected')?'good':'')+'</div>';}).join(''):msg('No authorization records linked to this account.'))+navLink('client-integrations.html','Manage integrations');
 }
 body.innerHTML=html;
 const remove=$('#clientRemove');if(remove)remove.onclick=async()=>{if(prompt('Type REMOVE to remove '+nameOf(c)+' from the Clients list. Portal records remain unchanged.')!=='REMOVE')return;const result=await db().from('admin_client_records').delete().eq('id',c.id);if(result.error){$('#clientProfileNotice').textContent=result.error.message;return;}state.selected=null;setAddress();await load();toast('Client removed from the Clients list.');};
 body.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);$('#clientProfileNotice').textContent='Copied.';}catch{$('#clientProfileNotice').textContent='Could not copy. Select the text manually.';}});
 body.querySelectorAll('[data-signature]').forEach(b=>b.onclick=async()=>{const sig=signatures[Number(b.dataset.signature)];b.disabled=true;const {data,error}=await db().from('portal_agreement_signatures').select('signature_png').eq('id',sig.id).maybeSingle();b.disabled=false;if(error||!data?.signature_png||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data.signature_png))return alert('Signature unavailable.');const img=document.createElement('img');img.src=data.signature_png;img.alt='Saved signature';img.className='client-profile-signature';b.parentElement.after(img);b.remove();});
 window.lucide?.createIcons();
}
async function loadProfileTab(){
 const c=profile();if(!c)return;const tab=state.tab,extras=state.clientExtras[c.id]??={};
 if(tab==='billing'&&!state.loaded.billing&&!state.loadingBilling){
  state.loadingBilling=true;
  try{
   const [sq,pay]=await Promise.all([db().from('square').select('id,userid,customerid,subscriptionid,name,company,email,plan,amount,status,cadence,startdate').order('startdate',{ascending:false}),db().from('payments').select('id,squareid,crmid,customerid,status,amount,paid,created').order('created',{ascending:false}).limit(500)]);
   state.subscriptions=sq.data||[];state.payments=pay.data||[];state.errors.subscriptions=sq.error;state.errors.payments=pay.error;
  }catch(e){state.errors.subscriptions=state.errors.payments=e;}finally{state.loaded.billing=true;state.loadingBilling=false;}
 }else if(tab==='websites'&&extras.websites===undefined&&!extras.loadingWeb){
  extras.loadingWeb=true;try{const {data,error}=await db().from('admin_client_websites').select('id,client_id,domain_name,site_url,registrar,domain_expires_on,expiry_source,hosting_provider,hosting_renews_on,ssl_expires_on,health_status,health_checked_at').eq('client_id',c.id).order('domain_name');extras.websites=data||[];extras.websiteError=error?.message;}catch(e){extras.websites=[];extras.websiteError=e.message;}finally{extras.loadingWeb=false;}
 }else if(tab==='integrations'&&extras.integrations===undefined&&!extras.loadingIntegrations){
  extras.loadingIntegrations=true;try{if(!c.portal_user_id)extras.integrations=[];else{const {data,error}=await db().from('portal_integration_acceptances').select('id,provider,choice,accepted_at,connected_at,disconnected_at').eq('user_id',c.portal_user_id).order('accepted_at',{ascending:false});extras.integrations=data||[];extras.integrationError=error?.message;}}catch(e){extras.integrations=[];extras.integrationError=e.message;}finally{extras.loadingIntegrations=false;}
 }
 if(state.tab===tab&&(tab==='billing'||profile()?.id===c.id))renderProfileBody();
}
function openClient(id){const c=state.clients.find(x=>String(x.id)===String(id));if(!c)return;state.selected=String(id);state.tab='overview';setAddress();renderProfile();loadProfileTab();}
async function convert(){
 const existing=new Set(state.clients.map(c=>String(c.portal_user_id)).filter(x=>x!=='null'));
 const map=new Map();
 state.requests.forEach(r=>{if(r.user_id&&!existing.has(String(r.user_id))){const key=String(r.user_id);if(!map.has(key))map.set(key,{portal_user_id:key,company_name:r.company_name||'',email:r.email||r.preferred_contact_method==='email'&&r.preferred_contact_value||'',phone:r.phone||'',contact_name:r.contact_name||''})}});
 const choices=[...map.values()];
 drawer('Convert Lead to Client','<p class="request-notes">Choose a portal lead to create a true client record. Signatures do not control client status.</p><label class="client-field">Portal lead<select id="clientConvertPick"><option value="">Choose a lead…</option>'+choices.map((x,i)=>'<option value="'+i+'">'+esc(x.company_name||x.email||x.portal_user_id)+'</option>').join('')+'</select></label><button id="clientConvertNext" class="client-btn primary">Continue</button>');
 $('#clientConvertNext').onclick=()=>{const i=$('#clientConvertPick').value;if(i==='')return;edit({...choices[Number(i)],site_status:'onboarding',hosting_plan:'none',billing_status:'unknown'})};
}
async function load(){
 const client=db();if(!client)return;
 const res=await client.from('admin_client_records').select('*').order('company_name',{ascending:true});
 if(res.error){toast('Client records are unavailable: '+res.error.message);$('#clientList').innerHTML='<tr><td colspan="8" class="client-empty">Client records unavailable.</td></tr>';$('#clientSummary').textContent='Unable to load';return}
 state.clients=res.data||[];state.clientExtras={};state.loaded={};state.errors={};state.requests=[];state.signatures=[];
 if(!state.ready){const p=new URLSearchParams(location.search);const id=p.get('client');if(state.clients.some(c=>String(c.id)===id)){state.selected=id;const tab=location.hash.slice(1);state.tab=tabs.some(([k])=>k===tab)?tab:'overview';}state.ready=true;}
 if(!profile())state.selected=null;
 render();
 const [r,s]=await Promise.all([
 client.from('portal_service_requests').select('*').order('created_at',{ascending:false}),
 client.from('portal_agreement_signatures').select('id,user_id,agreement_title,agreement_version,created_at').order('created_at',{ascending:false})
 ]);
 state.requests=r.data||[];state.signatures=s.data||[];state.loaded.requests=state.loaded.signatures=true;state.errors.requests=r.error;state.errors.signatures=s.error;
 toast(r.error||s.error?'Some related records could not be loaded. Client records are still available.':'');render();if(profile())loadProfileTab();
}
$('#clientSearch').oninput=e=>{state.query=e.target.value;state.page=0;render()};
document.querySelectorAll('[data-client-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.clientFilter;state.page=0;render()});
$('#clientHosting').onchange=e=>{state.hosting=e.target.value;state.page=0;render()};
$('#clientTeam').onchange=e=>{state.team=e.target.value;state.page=0;render()};
$('#clientPrev').onclick=()=>{state.page--;render()};
$('#clientNext').onclick=()=>{state.page++;render()};
$('#newClient').onclick=()=>edit();
$('#convertClient').onclick=convert;
$('#clientOverlay').onclick=e=>{if(e.target.id==='clientOverlay')close()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#clientOverlay').hidden)close()});
const start=()=>load().catch(e=>toast('Unable to load clients: '+e.message));
if(window.steadyHandsAdminSession)start();else window.addEventListener('steadyhands:admin-ready',start,{once:true});
})();