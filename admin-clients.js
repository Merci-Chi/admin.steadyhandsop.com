(()=>{
const $=s=>document.querySelector(s), db=()=>window.steadyHandsCRMClient;
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safeUrl=v=>{try{const u=new URL(v);return u.protocol==='https:'?u.href:''}catch{return ''}};
const displayDate=v=>v?new Date(/^\d{4}-\d{2}-\d{2}$/.test(v)?v+'T12:00:00':v).toLocaleDateString():'Not recorded';
const state={clients:[],emails:[],links:[],requests:[],signatures:[],subscriptions:[],payments:[],query:'',filter:'all',hosting:'all',team:'all',page:0,perPage:100,selected:null,tab:'overview',profileGeneration:0,errors:{},loaded:{},clientExtras:{},ready:false};
const statusNames={onboarding:'Onboarding',live:'Live',needs_review:'Needs Review',waiting_on_content:'Waiting on Content',inactive:'Inactive'};
const toast=msg=>{$('#clientDataNotice').textContent=msg||''};
const icon=(name)=>'<i data-lucide="'+name+'"></i>';
const nameOf=c=>c.company_name||'Unnamed client';
const initials=v=>String(v||'C').trim().slice(0,1).toUpperCase();
const linksFor=c=>state.links.filter(l=>String(l.client_id)===String(c.id));
const idsFor=(c,source)=>new Set(linksFor(c).filter(l=>l.source===source).map(l=>String(l.external_id)));
const usersFor=c=>{const a=idsFor(c,'auth_user');if(c.portal_user_id)a.add(String(c.portal_user_id));return a;};
const related=c=>state.requests.filter(r=>usersFor(c).has(String(r.user_id)));
const signed=c=>state.signatures.filter(r=>usersFor(c).has(String(r.user_id))||state.recordLinks?.some(l=>l.record_type==='portal_agreement_signatures'&&l.record_id===r.id&&l.client_id===c.id));
const latest=c=>related(c)[0];
const subscriptionsFor=c=>{const users=usersFor(c),square=idsFor(c,'square_customer'),records=idsFor(c,'square_record'),crm=idsFor(c,'crm');return state.subscriptions.filter(r=>users.has(String(r.userid))||square.has(String(r.customerid))||records.has(String(r.id))||crm.has(String(r.crmid)));};
const paymentsFor=c=>{const subs=subscriptionsFor(c),ids=new Set(subs.map(s=>s.id)),customers=idsFor(c,'square_customer'),crm=idsFor(c,'crm');subs.forEach(s=>{if(s.customerid)customers.add(String(s.customerid));});return state.payments.filter(p=>ids.has(p.squareid)||customers.has(String(p.customerid))||crm.has(String(p.crmid)));};
const linkLabels={auth_user:'Registered / portal account',square_customer:'Square customer',square_record:'Square record',crm:'CRM lead'};
const linkURL=c=>'client-directory.html?source=all&linkClient='+encodeURIComponent(c.id);
async function readRows(table,fields,order,configure=q=>q){
 const all=[];for(let offset=0;;){let query=configure(db().from(table).select(fields)).order(order);
 if(table==='admin_client_emails')query=query.order('email');
 if(table==='admin_client_links')query=query.order('source');if(['admin_client_record_links','admin_agreement_trash'].includes(table))query=query.order('record_id');
 const {data,error}=await query.range(offset,offset+499);if(error)return {data:null,error};if(!data?.length)return {data:all,error:null};all.push(...data);offset+=data.length;}
}
const currency=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format((Number(n)||0)/100);

const picker=window.SHSelection?.create();
const tabsIcon={records:'link',overview:'layout-dashboard',websites:'globe',billing:'credit-card',requests:'inbox',agreements:'file-signature',integrations:'plug'};
const normalize=email=>String(email||'').trim().toLowerCase();
const savedEmails=c=>[...new Set([normalize(c.email),...state.emails.filter(r=>r.client_id===c.id).map(r=>normalize(r.email))].filter(Boolean))];
const contactOptions=c=>[...new Set([...savedEmails(c),...(state.clientExtras[c.id]?.addresses||[]).map(r=>normalize(r.email)).filter(Boolean)])];
const linkIcon={auth_user:'user-round',square_customer:'credit-card',square_record:'receipt',crm:'contact'};
async function invokeDirectory(action,c,values={}){
 const {data,error}=await db().functions.invoke('admin-client-directory',{body:{action,source:'client',id:c.id,...values}});
 if(error||data?.error){let detail;try{detail=await error?.context?.json?.();}catch{}throw Error(detail?.error||data?.error||'Unable to update this profile. Refresh and try again.');}
 return data;
}
async function composeClients(items,email){
 const selected=new Set(items.map(c=>String(c.id))),entries=[];
 const button=$('#clientComposeSelected'),notice=profile()?$('#clientProfileNotice'):$('#clientDataNotice');
 if(!selected.size||selected.size>500){notice.textContent='Select between 1 and 500 client profiles.';return;}
 if(button)button.disabled=true;
 try{
  if(email){
   const c=items[0];
   entries.push({source:'client',id:c.id,client_id:c.id,company:nameOf(c),name:c.contact_name,website:c.site_url,phone:c.phone,email,emails:contactOptions(c)});
  }else{
   notice.textContent='Checking linked email addresses…';
   for(let offset=0;;offset+=100){
    const result=await invokeDirectory('recipients',items[0],{source:'clients',offset});
    for(const r of result.items)if(selected.delete(String(r.id)))entries.push(r);
    if(!result.more||!selected.size)break;
   }
   if(selected.size){notice.textContent='Some profiles changed. Refresh the client list and review your selection.';return;}
  }
  sessionStorage.setItem('sh.composeRecipients',JSON.stringify(entries));
  notice.textContent='';
  const path='email-center.html?compose=directory';
  if(window.steadyHandsWorkspaceHost)window.steadyHandsWorkspaceHost.navigateFrom(window,path);else location.href=path;
 }catch{notice.textContent='Unable to check these addresses. Open Email Center and select Clients.';}
 finally{if(button)button.disabled=false;}
}
function wireClientSelection(items){
 if(!picker)return;
 const ids=items.map(r=>String(r.id)),page=$('#clientPageSelect');
 const refresh=()=>{
  const count=ids.filter(id=>picker.selected.has(id)).length;
  page.indeterminate=count>0&&count<ids.length;page.checked=count>0&&count===ids.length;page.disabled=!ids.length;
  $('#clientSelectionBar').hidden=!picker.selected.size;$('#clientSelectedCount').textContent=picker.selected.size+' selected';
  $('#clientComposeSelected').disabled=picker.selected.size>500;
  document.querySelectorAll('[data-pick-client]').forEach(box=>{
   box.checked=picker.selected.has(box.dataset.pickClient);box.closest('tr').classList.toggle('directory-picked',box.checked);
  });
 };
 $('#clientList').onclick=event=>{
  const tr=event.target.closest('tr[data-id]');if(!tr||event.target.closest('a,button'))return;
  if(event.target.matches('[data-pick-client]')||event.ctrlKey||event.metaKey||event.shiftKey){picker.click(tr.dataset.id,ids,event);refresh();}
 };
 $('#clientList').onkeydown=event=>{if(picker.key(event,ids))refresh();};
 page.onclick=()=>{picker.setPage(ids,page.checked);refresh();};
 $('#clientClearSelected').onclick=()=>{picker.clear();refresh();};
 $('#clientComposeSelected').onclick=()=>composeClients(state.clients.filter(c=>picker.selected.has(String(c.id))));
 refresh();
}
function emailSection(c){
 const saved=savedEmails(c),options=contactOptions(c),extras=state.clientExtras[c.id];
 const act=(action,mail,text,glyph)=>'<button type="button" class="ops-btn" data-contact-action="'+action+'" data-address="'+esc(mail)+'" aria-label="'+esc(text+' '+mail)+'">'+icon(glyph)+(text==='Copy'?'':' '+esc(text))+'</button>';
 const list=options.map(email=>{
  const primary=normalize(c.email)===email,local=saved.includes(email);
  const sources=[...new Set((extras?.addresses||[]).filter(a=>normalize(a.email)===email).map(a=>linkLabels[a.source]))];
  return '<div class="ops-row directory-contact"><span><strong>'+esc(email)+'</strong> '+(primary?badge('Primary','blue'):'')+'<small>'+esc(sources.join(' · ')||'Client profile')+'</small></span><div class="ops-actions">'+
    '<button type="button" class="ops-btn" data-copy="'+esc(email)+'" aria-label="Copy email">'+icon('copy')+'</button>'+act('compose',email,'Email','mail')+
    (local?!primary?act('primary-email',email,'Make primary','star'):'':act('add-email',email,'Save to profile','plus'))+
    (local&&(!primary||saved.length===1)?act('remove-email',email,'Remove','x'):'')+'</div></div>';
 }).join('');
 return section('Email addresses',(state.errors.emails?msg('Additional addresses unavailable. Refresh to retry.'):'')+
  (list||'<p class="directory-no-email">'+icon('mail-warning')+' No email linked</p>')+
  (extras?.addressError?msg('Could not load linked account emails.'):linksFor(c).length&&!extras?.addresses?msg('Checking linked accounts…'):'')+
  '<form id="clientAddEmail" class="directory-add-email"><label>'+icon('mail')+'<input type="email" autocomplete="off" placeholder="Additional email address" aria-label="New email address" maxlength="254" required></label><button type="submit" class="ops-btn primary">'+icon('plus')+' Add email</button></form>'+
  msg('The primary address is selected first when composing. Saved addresses stay here if you unlink an account. Login and provider addresses stay unchanged.'));
}
function linkedSection(c){
 const list=linksFor(c).map(l=>{
  const email=state.clientExtras[c.id]?.addresses?.find(r=>r.source===l.source&&r.external_id===l.external_id)?.email;
  return '<div class="ops-row directory-contact"><span>'+icon(linkIcon[l.source]||'link')+' '+esc(linkLabels[l.source]||l.source)+' '+(l.is_primary?badge('Primary','blue'):'')+'<small>'+esc([email,l.external_id].filter(Boolean).join(' · '))+'</small></span><div class="ops-actions">'+
  (l.source==='square_customer'&&!l.is_primary?'<button type="button" class="ops-btn" data-contact-action="primary-square" data-address="'+esc(l.external_id)+'">'+icon('star')+' Make primary</button>':'')+
  '<button type="button" class="ops-btn" data-unlink-source="'+esc(l.source)+'" data-unlink-id="'+esc(l.external_id)+'">'+icon('link-2-off')+' Unlink</button></div></div>';
 }).join('');
 return section('Connected records',(state.errors.links?msg('Linked records unavailable.'):list||msg('No explicit connections yet.'))+msg('Link multiple Square customers to see their recorded billing together. The primary label is local to this client.')+
 '<div class="ops-actions">'+navLink(linkURL(c).replace('source=all','source=square'),'Link Square customer')+navLink(linkURL(c),'Link another record')+'</div>');
}
function wireContactActions(c,body){
 const email=contactOptions(c)[0];
 if(email)window.SHContextEmail?.mount(body.querySelector('.directory-contact')||body,{source:'client',id:c.id,company:nameOf(c),name:c.contact_name,email,website:c.site_url,phone:c.phone},'clients.html');
 const act=async(action,value,button)=>{
  if(action==='compose')return composeClients([c],value);
  if(action==='remove-email'&&!confirm('Remove '+value+' from this profile? Addresses on linked accounts remain available.'))return;
  button.disabled=true;
  try{
   await invokeDirectory(action,c,action==='primary-square'?{value}:{email:value});
   await load();
   if(profile()?.id===c.id)$('#clientProfileNotice').textContent='Profile updated.';
  }catch(err){
   if(profile()?.id===c.id)$('#clientProfileNotice').textContent=err.message;
   button.disabled=false;
  }
 };
 body.querySelectorAll('[data-contact-action]').forEach(button=>button.onclick=()=>act(button.dataset.contactAction,button.dataset.address,button));
 const form=$('#clientAddEmail');
 if(form)form.onsubmit=e=>{e.preventDefault();act('add-email',form.querySelector('input').value.trim(),form.querySelector('button'));};
}

function matches(c){
 const q=state.query.trim().toLowerCase();
 return (!q||[c.company_name,c.contact_name,c.email,c.phone,c.site_url,c.assigned_to,...savedEmails(c),...linksFor(c).map(l=>l.external_id)].some(v=>String(v||'').toLowerCase().includes(q)))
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
 return '<tr data-id="'+esc(c.id)+'"><td><input type="checkbox" data-pick-client="'+esc(c.id)+'" aria-label="Select '+esc(nameOf(c))+'"></td><td><button class="client-company" data-open="'+esc(c.id)+'"><span class="client-avatar">'+esc(initials(nameOf(c)))+'</span><span><strong>'+esc(nameOf(c))+'</strong><small>'+esc(c.site_url||'Client account')+'</small></span></button></td>'+
 '<td><strong>'+esc(contact)+'</strong><small>'+esc(c.contact_name?c.email||'No email':'')+'</small></td>'+
 '<td><span class="client-status '+esc(status)+'">'+esc(statusNames[status]||status)+'</span></td>'+
 '<td>'+esc(({standard:'Standard',backend:'Backend',none:'Not set'})[c.hosting_plan]||'Not set')+'</td>'+
 '<td><span class="client-agreement">'+icon(s?'check-circle-2':'minus-circle')+' '+(state.errors.signatures?'Unavailable':!state.loaded.signatures?'Loading…':s?'On file':'Not on file')+'</span></td>'+
 '<td>'+esc(c.assigned_to||'Unassigned')+'</td>'+
 '<td><strong>'+esc(r?displayDate(r.created_at):'—')+'</strong><small>'+esc(r?.title||r?.request_type||'')+'</small></td>'+
 '<td><button class="client-menu" data-open="'+esc(c.id)+'" aria-label="Open client details">'+icon('ellipsis')+'</button></td></tr>';
 }).join('')||'<tr><td colspan="9" class="client-empty">'+(state.clients.length?'No clients match your filters.':'No clients yet. Add a client or convert a lead to get started.')+'</td></tr>';
 $('#clientSummary').textContent=list.length?'Showing '+(state.page*state.perPage+1)+'–'+Math.min(list.length,(state.page+1)*state.perPage)+' of '+list.length+' clients':'0 clients';
 $('#clientPageCount').textContent=(state.page+1)+' / '+pages;$('#clientPrev').disabled=!state.page;$('#clientNext').disabled=state.page>=pages-1;
 document.querySelectorAll('[data-client-filter]').forEach(b=>b.classList.toggle('active',b.dataset.clientFilter===state.filter));
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>openClient(b.dataset.open));
 window.lucide?.createIcons();
 wireClientSelection(slice);renderProfile();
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
 input('Business name','company_name',c.company_name)+input('Contact name','contact_name',c.contact_name)+(c.id?'<p class="ops-muted">Manage email addresses in the client overview.</p>':input('Email','email',c.email,'email'))+input('Phone','phone',c.phone,'tel')+input('Website URL','site_url',c.site_url,'url')+
 choose('Site status','site_status',Object.entries(statusNames),c.site_status||'onboarding')+
 choose('Hosting plan','hosting_plan',[['none','Not set'],['standard','Standard'],['backend','Backend']],c.hosting_plan||'none')+
 choose('Billing status','billing_status',[['unknown','Unknown'],['active','Active'],['past_due','Past due'],['canceled','Canceled']],c.billing_status||'unknown')+
 input('Assigned team member','assigned_to',c.assigned_to)+
 '<label class="client-field">Internal notes<textarea name="notes" rows="4">'+esc(c.notes||'')+'</textarea></label>'+
 '<p id="clientFormFeedback" class="client-notice"></p><button type="submit" class="client-btn primary">'+icon('save')+' Save Client</button></form>';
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
const tabs=[['overview','Overview'],['websites','Websites & domains'],['billing','Billing'],['requests','Requests'],['agreements','Agreements'],['integrations','Integrations & access'],['records','Connected records']];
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
 $('#clientProfile').innerHTML='<button type="button" class="ops-btn" id="clientBack">'+icon('arrow-left')+' All clients</button><div class="ops-split"><section class="ops-panel"><header class="ops-panel-head"><h2>Clients</h2></header><div class="ops-tools"><label class="ops-search">'+icon('search')+'<input id="clientProfileSearch" type="search" placeholder="Find client…" value="'+esc(state.query)+'" aria-label="Find client"></label></div><div class="ops-list client-profile-list">'+people.map(x=>'<button class="ops-list-person" type="button" data-select-client="'+esc(x.id)+'" aria-pressed="'+(x.id===c.id)+'"><span class="ops-person"><span class="ops-avatar">'+esc(initials(nameOf(x)))+'</span><span><strong>'+esc(nameOf(x))+'</strong><small>'+esc(x.email||x.contact_name||'')+'</small></span></span></button>').join('')+'</div></section><section class="ops-panel"><header class="ops-panel-head"><div class="ops-person"><span class="ops-avatar">'+esc(initials(nameOf(c)))+'</span><span><h2>'+esc(nameOf(c))+'</h2><small>'+esc(c.contact_name||c.email||'')+'</small></span></div><div class="ops-actions">'+badge(site,c.site_status==='live'?'good':'')+'<button type="button" class="ops-btn primary" id="clientEdit">'+icon('pencil')+' Edit client</button></div></header><div class="ops-tabs" role="tablist">'+tabs.map(([k,t])=>'<button type="button" role="tab" aria-selected="'+(state.tab===k)+'" data-profile-tab="'+k+'">'+icon(tabsIcon[k])+' '+t+'</button>').join('')+'</div><div class="ops-detail" id="clientProfileBody"></div><p id="clientProfileNotice" role="status" class="ops-footer"></p></section></div>';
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
  html=section('Contact information',row('Contact',c.contact_name,true)+row('Phone',c.phone,true)+row('Website',c.site_url,true)+(safeUrl(c.site_url)?'<p>'+urlLink(c.site_url,'Open website')+'</p>':''))+
     emailSection(c)+section('Account overview',row('Site status',statusNames[c.site_status]||c.site_status)+row('Hosting plan',c.hosting_plan)+row('Billing status (saved)',c.billing_status)+row('Assigned to',c.assigned_to)+row('Linked accounts',String(usersFor(c).size))+row('Agreement',signatureUnavailable||(signatures.length?'On file':'No signature recorded'))+row('Recent requests',requestsUnavailable||String(requests.length)))+
     section('Connected records',row('Registered accounts',String(usersFor(c).size))+row('Square customers',String(idsFor(c,'square_customer').size))+row('CRM leads',String(idsFor(c,'crm').size))+navLink(linkURL(c),'Add or link a record'))+section('Internal notes','<p class="client-profile-notes">'+esc(c.notes||'No notes yet.')+'</p>')+
     '<details class="ops-section"><summary>Advanced actions</summary><p class="ops-muted">Remove this client from the admin client directory. Portal account and related records will remain.</p><button class="ops-btn ops-red" id="clientRemove">'+icon('trash-2')+' Remove client</button></details>';
 }else if(state.tab==='websites'){
  const records=extras.websites;
  html=section('Tracked websites',records===undefined?msg('Loading website registry…'):extras.websiteError?msg('Website registry unavailable: '+extras.websiteError):records.length?records.map(w=>'<article class="ops-lesson"><div><h3>'+esc(w.domain_name||w.site_url)+'</h3><p>'+urlLink(w.site_url)+'</p></div>'+badge(w.health_status==='unknown'?'Not checked':w.health_status+' · recorded',w.health_status==='up'?'good':w.health_status==='down'?'bad':'')+'<div class="client-profile-fields">'+row('Registrar',w.registrar)+row('Domain expiry',displayDate(w.domain_expires_on))+row('Expiry source',w.expiry_source==='registry_rdap'?'Registry RDAP':'Manual record')+row('Hosting provider',w.hosting_provider)+row('Hosting renewal',displayDate(w.hosting_renews_on))+row('SSL expiry',displayDate(w.ssl_expires_on))+row('Last health check',displayDate(w.health_checked_at))+'</div></article>').join(''):msg('No website registry record linked to this client.'))+section('Linked portal projects',extras.projects===undefined?msg('Loading portal projects…'):extras.projectError?msg('Portal project records unavailable.'):extras.projects.length?extras.projects.map(p=>row(p.display_name||'Project',p.status||'Not recorded')).join(''):msg('No portal projects linked to these accounts.'))+navLink('client-websites.html','Manage websites and renewals');
 }else if(state.tab==='billing'){
  if(!state.loaded.billing)html=msg('Loading Square billing records…');
  else {
   const subs=subscriptionsFor(c),payments=paymentsFor(c).sort((a,b)=>new Date(b.paid||b.created||0)-new Date(a.paid||a.created||0));
   html=section('Hosting and billing',row('Hosting plan',c.hosting_plan)+row('Saved billing status',c.billing_status))+
   section('Square subscriptions',state.errors.subscriptions?msg('Subscription records unavailable.'):subs.length?subs.map(s=>row((s.plan||'Subscription')+' · '+(s.status||'Unknown')+' · '+(s.cadence||''),currency(s.amount))).join(''):msg('No subscriptions match the confirmed linked IDs.'))+
   section('Payment history',state.errors.payments?msg('Payment records unavailable.'):payments.length?payments.map(p=>row(displayDate(p.paid||p.created)+' · '+(p.status||'Unknown'),currency(p.amount))).join(''):msg('No matched payments in the synced history.'))+
   section('Invoices & payment links',(requestsUnavailable?msg(requestsUnavailable):requests.flatMap(r=>['square_invoice_url','invoice_url','square_payment_url','payment_link','payment_url','checkout_url'].filter(k=>safeUrl(r[k])).map(k=>'<p>'+urlLink(r[k],k.replaceAll('_',' '))+'</p>')).join('')||msg('No recorded payment links.'))+'<a class="ops-btn" href="https://app.squareup.com/dashboard/invoices" target="_blank" rel="noopener noreferrer">'+icon('external-link')+' Open Square Invoices</a>');
  }
 }else if(state.tab==='requests'){
  html=section('Client requests',requestsUnavailable?msg(requestsUnavailable):requests.length?requests.map(r=>row(displayDate(r.created_at),r.title||r.request_type||'Service request')).join(''):msg('No linked requests on file.'))+navLink('requests.html','Open requests')+navLink('support-tickets.html','Open support tickets');
 }else if(state.tab==='agreements'){
  html=section('Signed agreements',signatureUnavailable?msg(signatureUnavailable):signatures.length?signatures.map((s,i)=>'<div class="ops-row"><span>'+esc(s.agreement_title||s.agreement_version||'Agreement')+'<small> · '+esc(displayDate(s.signed_at))+'</small></span><button class="ops-btn" data-signature="'+i+'">View signature</button></div>').join(''):msg('No signature recorded. Client status is independent of signatures.'));
 }else if(state.tab==='records'){html='<div id="clientRecordLinks"></div>';
 }else if(state.tab==='integrations'){
  const records=extras.integrations;
  html=section('Portal access',row('Linked registered accounts',String(usersFor(c).size))+navLink('users.html','Manage users & access'))+
  linkedSection(c)+emailSection(c)+'<div id="clientLinkedProviders" data-client-id="'+esc(c.id)+'"></div>'+section('Recorded integration authorizations',records===undefined?msg('Loading authorizations…'):extras.integrationError?msg('Integration records unavailable: '+extras.integrationError):records.length?records.map(r=>{const status=r.disconnected_at&&(!r.connected_at||Date.parse(r.disconnected_at)>=Date.parse(r.connected_at))?'Disconnected':r.connected_at?'Connected (recorded)':'Awaiting connection';return '<div class="ops-row"><span>'+esc(r.provider||'Provider')+' · '+esc(r.choice||'')+'</span>'+badge(status,r.connected_at&&status.startsWith('Connected')?'good':'')+'</div>';}).join(''):msg('No authorization records linked to this account.'))+navLink('client-integrations.html','Manage integrations');
 }
 const manualTypes={billing:['payments','portal_manual_payments','square','resource_orders','subscription'],requests:['requests','website_requests','portal_service_requests','preview_developer_requests','sh_email_support_tickets','development_requests','sh_consultation_bookings'],agreements:['agreements','portal_agreement_signatures','portal_project_agreements'],websites:['portal_website_projects','admin_client_websites']};
 if(manualTypes[state.tab])html+='<div id="clientRecordLinks"></div>';
 body.innerHTML=html;wireContactActions(c,body);
 if($('#clientRecordLinks'))window.SHClientLinks?.recordsFor(c.id,$('#clientRecordLinks'),manualTypes[state.tab]||null);
 const remove=$('#clientRemove');if(remove)remove.onclick=async()=>{if(prompt('Type REMOVE to remove '+nameOf(c)+' from the Clients list. Portal records remain unchanged.')!=='REMOVE')return;const result=await db().from('admin_client_records').delete().eq('id',c.id);if(result.error){$('#clientProfileNotice').textContent=result.error.message;return;}state.selected=null;setAddress();await load();toast('Client removed from the Clients list.');};
 body.querySelectorAll('[data-unlink-source]').forEach(b=>b.onclick=async()=>{if(!confirm('Unlink this record? The original account, customer and payments will remain.'))return;b.disabled=true;try{const {data,error}=await db().functions.invoke('admin-client-directory',{body:{action:'unlink',clientId:c.id,source:b.dataset.unlinkSource,id:b.dataset.unlinkId}});if(error||!data?.ok)throw Error(data?.error||error?.message||'Unlink failed');await load();}catch(err){$('#clientProfileNotice').textContent=err.message;b.disabled=false;}});
 body.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);$('#clientProfileNotice').textContent='Copied.';}catch{$('#clientProfileNotice').textContent='Could not copy. Select the text manually.';}});
 body.querySelectorAll('[data-signature]').forEach(b=>b.onclick=async()=>{const sig=signatures[Number(b.dataset.signature)];b.disabled=true;const {data,error}=await db().from('portal_agreement_signatures').select('signature_png').eq('id',sig.id).maybeSingle();b.disabled=false;if(error||!data?.signature_png||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data.signature_png))return alert('Signature unavailable.');const img=document.createElement('img');img.src=data.signature_png;img.alt='Saved signature';img.className='client-profile-signature';b.parentElement.after(img);b.remove();});
 window.lucide?.createIcons();
 if(window.dispatchEvent)window.dispatchEvent(new CustomEvent('sh:client-profile',{detail:{clientId:c.id,tab:state.tab}}));
}
async function loadProfileTab(){
 const c=profile();if(!c)return;const tab=state.tab,extras=state.clientExtras[c.id]??={};
 if(['overview','integrations'].includes(tab)&&linksFor(c).length&&extras.addresses===undefined&&!extras.loadingAddresses){
  extras.loadingAddresses=true;
  try{const data=await invokeDirectory('profile-addresses',c);extras.addresses=data.items||[];}catch{extras.addresses=[];extras.addressError=true;}finally{extras.loadingAddresses=false;}
 }
 if(tab==='billing'&&!state.loaded.billing&&!state.loadingBilling){
  state.loadingBilling=true;
  try{
   const [sq,pay]=await Promise.all([readRows('square','id,crmid,userid,customerid,subscriptionid,name,company,email,plan,amount,status,cadence,startdate','id'),readRows('payments','id,squareid,crmid,customerid,status,amount,paid,created','id')]);
   state.subscriptions=sq.data||[];state.payments=pay.data||[];state.errors.subscriptions=sq.error;state.errors.payments=pay.error;
  }catch(e){state.errors.subscriptions=state.errors.payments=e;}finally{state.loaded.billing=true;state.loadingBilling=false;}
 }else if(tab==='websites'&&extras.websites===undefined&&!extras.loadingWeb){
  extras.loadingWeb=true;try{const {data,error}=await db().from('admin_client_websites').select('id,client_id,domain_name,site_url,registrar,domain_expires_on,expiry_source,hosting_provider,hosting_renews_on,ssl_expires_on,health_status,health_checked_at').eq('client_id',c.id).order('domain_name');extras.websites=data||[];extras.websiteError=error?.message;const projects=usersFor(c).size?await readRows('portal_website_projects','id,user_id,display_name,status','id',q=>q.in('user_id',[...usersFor(c)])):{data:[]};extras.projects=projects.data||[];extras.projectError=projects.error?.message;}catch(e){extras.websites=[];extras.websiteError=e.message;}finally{extras.loadingWeb=false;}
 }else if(tab==='integrations'&&extras.integrations===undefined&&!extras.loadingIntegrations){
  extras.loadingIntegrations=true;try{if(!usersFor(c).size)extras.integrations=[];else{const {data,error}=await readRows('portal_integration_acceptances','id,provider,choice,accepted_at,connected_at,disconnected_at','id',q=>q.in('user_id',[...usersFor(c)]));extras.integrations=data||[];extras.integrationError=error?.message;}}catch(e){extras.integrations=[];extras.integrationError=e.message;}finally{extras.loadingIntegrations=false;}
 }
 if(state.tab===tab&&(tab==='billing'||profile()?.id===c.id))renderProfileBody();
}
function openClient(id){const c=state.clients.find(x=>String(x.id)===String(id));if(!c)return;state.selected=String(id);state.tab='overview';setAddress();renderProfile();loadProfileTab();}
async function load(){
 const client=db();if(!client)return;
 const [res,links,emails]=await Promise.all([readRows('admin_client_records','*','id'),readRows('admin_client_links','client_id,source,external_id,is_primary','external_id'),readRows('admin_client_emails','client_id,email','client_id')]);
 if(res.error){toast('Client records are unavailable: '+res.error.message);$('#clientList').innerHTML='<tr><td colspan="9" class="client-empty">Client records unavailable.</td></tr>';$('#clientSummary').textContent='Unable to load';return}
 state.clients=(res.data||[]).sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));state.links=links.data||[];state.emails=emails.data||[];state.clientExtras={};state.loaded={};state.errors={links:links.error,emails:emails.error};state.requests=[];state.signatures=[];
 if(!state.ready){const p=new URLSearchParams(location.search);const id=p.get('client');if(state.clients.some(c=>String(c.id)===id)){state.selected=id;const tab=location.hash.slice(1);state.tab=tabs.some(([k])=>k===tab)?tab:'overview';}state.ready=true;}
 if(!profile())state.selected=null;
 render();
 const [r,s,trash,recordLinks]=await Promise.all([
 readRows('portal_service_requests','*','id'),
 readRows('portal_agreement_signatures','id,user_id,agreement_title,agreement_version,signed_at','id'),readRows('admin_agreement_trash','record_type,record_id,restored_at','record_type'),readRows('admin_client_record_links','record_type,record_id,client_id','record_type')
 ]);
 state.requests=(r.data||[]).filter(r=>!r.deleted_at).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));state.recordLinks=recordLinks.data||[];state.signatures=(trash.error?[]:(s.data||[]).filter(x=>!(trash.data||[]).some(t=>t.record_type==='portal_agreement_signatures'&&t.record_id===x.id&&!t.restored_at))).sort((a,b)=>Date.parse(b.signed_at)-Date.parse(a.signed_at));state.loaded.requests=state.loaded.signatures=true;state.errors.requests=r.error;state.errors.signatures=s.error||trash.error||recordLinks.error;
 toast(r.error||s.error||links.error||emails.error?'Some related records could not be loaded. Client records are still available.':'');render();if(profile())loadProfileTab();
}
$('#clientSearch').oninput=e=>{state.query=e.target.value;state.page=0;picker?.clear();render()};
document.querySelectorAll('[data-client-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.clientFilter;state.page=0;picker?.clear();render()});
$('#clientHosting').onchange=e=>{state.hosting=e.target.value;state.page=0;picker?.clear();render()};
$('#clientTeam').onchange=e=>{state.team=e.target.value;state.page=0;picker?.clear();render()};
$('#clientPrev').onclick=()=>{state.page--;render()};
$('#clientNext').onclick=()=>{state.page++;render()};
$('#newClient').onclick=()=>edit();

$('#clientOverlay').onclick=e=>{if(e.target.id==='clientOverlay')close()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#clientOverlay').hidden)close()});
const start=()=>load().catch(e=>toast('Unable to load clients: '+e.message));
if(window.steadyHandsAdminSession)start();else window.addEventListener('steadyhands:admin-ready',start,{once:true});
})();