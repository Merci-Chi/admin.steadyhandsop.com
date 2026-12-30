(()=>{
const $=s=>document.querySelector(s), db=()=>window.steadyHandsCRMClient;
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safeUrl=v=>{try{const u=new URL(v);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:''}catch{return ''}};
const displayDate=v=>v?new Date(/^\d{4}-\d{2}-\d{2}$/.test(v)?v+'T12:00:00':v).toLocaleDateString():'Not recorded';
const state={clients:[],emails:[],links:[],requests:[],signatures:[],subscriptions:[],payments:[],query:'',filter:'all',hosting:'all',team:'all',page:0,perPage:100,selected:null,tab:'overview',profileGeneration:0,errors:{},loaded:{},clientExtras:{},ready:false};
const statusNames={onboarding:'Onboarding',live:'Live',needs_review:'Needs Review',waiting_on_content:'Waiting on Content',inactive:'Inactive'};
const toast=msg=>{$('#clientDataNotice').textContent=msg||''};
const icon=(name)=>'<i data-lucide="'+name+'"></i>';
const clean=v=>String(v||'').trim();
const emailLike=v=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
const fullName=c=>{const n=clean(c.contact_name);return emailLike(n)?'':n};
const businessOf=c=>{const b=clean(c.company_name);return emailLike(b)||b.toLowerCase()===fullName(c).toLowerCase()?'':b};
const identity=c=>{const full=fullName(c),business=businessOf(c),email=clean(c.email)||[...savedEmails(c)][0]||'';return {primary:full||business||email||'Unnamed client',secondary:full?(business||email):business?email:''};};
const nameOf=c=>identity(c).primary;
const subtitle=c=>{const v=identity(c).secondary;return v?'<small title="'+esc(v)+'">'+esc(v)+'</small>':'';};
const iconBtn=(glyph,label,attrs='',kind='')=>'<button type="button" class="ops-btn cp-icon '+kind+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" '+attrs+'>'+icon(glyph)+'</button>';
const copyBtn=(value,label)=>iconBtn('copy','Copy '+label,'data-copy="'+esc(value)+'"');
const phonesFor=c=>(state.phones||[]).filter(p=>p.client_id===c.id);
const displayPhone=v=>window.SHPhone?.format(v)??String(v||'');
const canonicalPhone=v=>window.SHPhone?.canonical(v)??v;
const samePhone=(a,b)=>window.SHPhone?.equal(a,b)??(String(a).replace(/\D/g,'')===String(b).replace(/\D/g,''));
const validPhone=v=>/^[+0-9(). -]+$/.test(v)&&v.replace(/[^0-9]/g,'').length>=7&&v.replace(/[^0-9]/g,'').length<=15;
const initials=v=>String(v||'C').trim().slice(0,1).toUpperCase();
const linksFor=c=>state.links.filter(l=>String(l.client_id)===String(c.id));
const idsFor=(c,source)=>new Set(linksFor(c).filter(l=>l.source===source).map(l=>String(l.external_id)));
const usersFor=c=>{const a=idsFor(c,'auth_user');if(c.portal_user_id)a.add(String(c.portal_user_id));return a;};
const related=c=>state.requests.filter(r=>usersFor(c).has(String(r.user_id)));
const agreementsFor=c=>state.signatures.filter(r=>String(r.clientId)===String(c.id)&&!r.trashed);
const signed=c=>agreementsFor(c).filter(r=>r.status==='Signed');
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
const tabsIcon={sales:'workflow',records:'link',overview:'layout-dashboard',websites:'globe',billing:'credit-card',payments:'receipt',requests:'inbox',agreements:'file-signature',integrations:'plug'};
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
   entries.push({source:'client',id:c.id,client_id:c.id,company:businessOf(c),name:fullName(c),website:c.site_url,phone:c.phone,email,emails:contactOptions(c)});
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
  const path='email-center.html?compose=directory'+(email?'&draft=1':'');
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
 const act=(action,mail,label,glyph)=>iconBtn(glyph,label,'data-contact-action="'+action+'" data-address="'+esc(mail)+'"');
 const list=options.map(email=>{
  const primary=normalize(c.email)===email,local=saved.includes(email);
  return '<div class="cp-line"><div class="cp-line-info">'+icon('mail')+'<span><strong title="'+esc(email)+'">'+esc(email)+'</strong> '+(primary?badge('Primary','blue'):'')+'</span></div><div class="ops-actions">'+copyBtn(email,'email')+
  '<button type="button" class="ops-btn" data-contact-action="compose" data-address="'+esc(email)+'">'+icon('mail')+' Email</button><button type="button" class="ops-btn" data-contact-action="compose" data-address="'+esc(email)+'" title="Open draft and all available templates">'+icon('ellipsis')+' More</button>'+
  (local?act('edit-email',email,'Edit email','pencil')+(primary?'':act('primary-email',email,'Make primary','star')):act('add-email',email,'Save to profile','plus'))+
  (local&&(!primary||saved.length===1)?act('remove-email',email,'Remove email','x'):'')+'</div></div>';
 }).join('');
 return section('Email addresses',(state.errors.emails?msg('Email addresses unavailable.'):'')+(list||msg('No email addresses'))+
  (extras?.addressError?msg('Linked emails unavailable.'):'')+
  '<form id="clientAddEmail" class="cp-add"><input type="email" autocomplete="off" placeholder="Email address" aria-label="New email address" maxlength="254" required><button type="submit" class="ops-btn">'+icon('plus')+' Add email</button></form>');
}
function linkedSection(c){
 const list=linksFor(c).map(l=>{
  const email=state.clientExtras[c.id]?.addresses?.find(r=>r.source===l.source&&r.external_id===l.external_id)?.email;
  return '<div class="cp-line"><div class="cp-line-info">'+icon(linkIcon[l.source]||'link')+'<span><strong>'+esc(linkLabels[l.source]||l.source)+'</strong> '+(l.is_primary?badge('Primary','blue'):'')+'<small title="'+esc(l.external_id)+'">'+esc(email||l.external_id)+'</small></span></div><div class="ops-actions">'+copyBtn(l.external_id,'record ID')+
  (email?'<button type="button" class="ops-btn" data-contact-action="compose" data-address="'+esc(email)+'">'+icon('ellipsis')+' More</button>':'')+
  (l.source==='square_customer'&&!l.is_primary?iconBtn('star','Make primary','data-contact-action="primary-square" data-address="'+esc(l.external_id)+'"'):'')+
  iconBtn('link-2-off','Unlink record','data-unlink-source="'+esc(l.source)+'" data-unlink-id="'+esc(l.external_id)+'"')+'</div></div>';
 }).join('');
 return section('Connected records',(state.errors.links?msg('Linked records unavailable.'):list||msg('No connected records'))+'<div class="ops-actions">'+navLink(linkURL(c),'Link record')+'</div>');
}
function wireContactActions(c,body){
 const act=async(action,value,button)=>{
  if(action==='compose')return composeClients([c],value);
  let email=value;
  if(action==='edit-email'){email=prompt('Edit saved email address',value);if(email===null||!email.trim()||email.trim().toLowerCase()===value)return;}
  if(action==='remove-email'&&!confirm('Remove '+value+' from this profile? Linked provider addresses remain.'))return;
  button.disabled=true;
  try{
   await invokeDirectory(action,c,action==='primary-square'?{value}:{email,oldEmail:value});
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
function phoneSection(c){
 const items=[...(c.phone?[{id:'primary',phone:c.phone,label:'Primary'}]:[]),...phonesFor(c)];
 return section('Phone numbers',(state.errors.phones?msg('Phone numbers unavailable.'):'')+(items.map(p=>'<div class="cp-line"><div class="cp-line-info">'+icon('phone')+'<span><strong>'+esc(displayPhone(p.phone))+'</strong> '+(p.label?badge(p.label,p.id==='primary'?'blue':''):'')+'</span></div><div class="ops-actions">'+copyBtn(displayPhone(p.phone),'phone')+iconBtn('pencil','Edit phone','data-edit-phone="'+esc(p.id)+'"')+iconBtn('x','Remove phone','data-remove-phone="'+esc(p.id)+'"')+'</div></div>').join('')||msg('No phone numbers'))+'<form id="clientAddPhone" class="cp-add"><input type="tel" name="phone" placeholder="Phone number" aria-label="Phone number" required><input name="label" placeholder="Label (optional)" aria-label="Phone label" maxlength="80"><button type="submit" class="ops-btn">'+icon('plus')+' Add</button></form>');
}
async function savePhone(c,id,phone,label='',remove=false){
 if(!remove&&!validPhone(phone))throw Error('Enter a valid phone number (7–15 digits).');
 if(!remove&&[...(c.phone?[{id:'primary',phone:c.phone}]:[]),...phonesFor(c)].some(p=>p.id!==id&&samePhone(p.phone,phone)))throw Error('Phone number already saved.');
 if(!remove)phone=canonicalPhone(phone);
 let q;
 if(id==='primary'||(!id&&!c.phone&&!label)){q=db().from('admin_client_records').update({phone:remove?null:phone}).eq('id',c.id);}
 else if(remove)q=db().from('admin_client_phones').delete().eq('id',id).eq('client_id',c.id);
 else if(id)q=db().from('admin_client_phones').update({phone,label}).eq('id',id).eq('client_id',c.id);
 else q=db().from('admin_client_phones').insert({client_id:c.id,phone,label});
 const result=await q.select('id').single();if(result.error||!result.data)throw Error(result.error?.message||'Phone change not confirmed.');
 await load();
}
function websiteSection(c,full=false){
 const x=state.clientExtras[c.id]||{},list=x.websites;
 const add='client-websites.html?client='+encodeURIComponent(c.id)+'&add=1';
 const items=(list||[]).map(w=>'<div class="cp-line"><div class="cp-line-info">'+icon('globe')+'<span><strong>'+urlLink(w.site_url,w.domain_name||w.site_url)+'</strong>'+(full&&w.domain_expires_on?'<small>Expires '+esc(displayDate(w.domain_expires_on))+'</small>':'')+'</span></div><div class="ops-actions">'+(w.health_status&&w.health_status!=='unknown'?badge(w.health_status,w.health_status==='up'?'good':'bad'):'')+copyBtn(w.site_url,'website')+(!w.parent_website_id&&(()=>{try{return [w.domain_name,'www.'+w.domain_name].includes(new URL(w.site_url).hostname.toLowerCase())}catch{return false}})()?'<a class="ops-btn cp-icon" title="Add subdomain" aria-label="Add subdomain" href="client-websites.html?parent='+encodeURIComponent(w.id)+'&client='+encodeURIComponent(c.id)+'">'+icon('plus')+'</a>':'')+'<a class="ops-btn cp-icon" title="Edit website" aria-label="Edit website" href="client-websites.html?record='+encodeURIComponent(w.id)+'&client='+encodeURIComponent(c.id)+'">'+icon('pencil')+'</a>'+'<a class="ops-btn cp-icon ops-red" title="Delete website" aria-label="Delete website" href="client-websites.html?record='+encodeURIComponent(w.id)+'&client='+encodeURIComponent(c.id)+'&delete=1">'+icon('trash-2')+'</a>'+iconBtn('link-2-off','Unlink website','data-unlink-website="'+esc(w.id)+'"')+'</div></div>').join('');
 const legacy=c.site_url&&Array.isArray(x.websiteTrash)&&![...(list||[]),...x.websiteTrash].some(w=>safeUrl(w.site_url)===safeUrl(c.site_url))?'<div class="cp-line"><div class="cp-line-info">'+icon('globe')+'<span>'+urlLink(c.site_url)+'<small>Profile URL</small></span></div><div class="ops-actions">'+copyBtn(c.site_url,'website')+iconBtn('pencil','Edit or clear profile URL','data-edit-profile-url')+'<a class="ops-btn" href="'+add+'&fromProfile=1">'+icon('plus')+' Track</a></div></div>':'';
 return section('Websites & domains',(x.websiteError?msg('Website registry unavailable.'):list===undefined?msg('Loading websites…'):items||(!legacy?msg('No linked websites'):''))+legacy+'<div class="ops-actions"><a class="ops-btn" href="'+add+'">'+icon('plus')+' Add website</a><button type="button" class="ops-btn" id="clientLinkWebsite">'+icon('link')+' Link existing</button><a class="ops-btn" href="client-websites.html?trash=1&amp;client='+encodeURIComponent(c.id)+'">'+icon('trash-2')+' Trash'+(x.websiteTrash?.length?' ('+x.websiteTrash.length+')':'')+'</a></div>');
}
async function setWebsiteClient(websiteId,clientId,expectedClientId){
 const {data,error}=await db().functions.invoke('admin-client-directory',{body:{action:'website-client-link',websiteId,clientId,expectedClientId}});
 if(error||!data?.ok||data.link?.website_id!==websiteId||data.link?.client_id!==clientId){let detail;try{detail=await error?.context?.json?.()}catch{}throw Error(detail?.error||data?.error||error?.message||'Website link not confirmed.');}
}
async function linkWebsite(c){
 drawer('Link website',msg('Loading unlinked websites…'));
 const r=await readRows('admin_client_websites','id,company_name,domain_name,site_url','domain_name',q=>q.is('client_id',null));
 if(r.error){drawer('Link website',msg('Website registry unavailable.'));return;}
 drawer('Link website',r.data?.length?'<label class="client-field">Website<select id="clientWebsiteChoice">'+r.data.map(w=>'<option value="'+esc(w.id)+'">'+esc(w.domain_name||w.site_url)+'</option>').join('')+'</select></label><button class="ops-btn primary" id="clientWebsiteConfirm">'+icon('link')+' Link website</button><p id="clientWebsiteFeedback" role="status"></p>':msg('No unlinked websites.')+'<a class="ops-btn" href="client-websites.html?client='+encodeURIComponent(c.id)+'&add=1">Add website</a>');
 if(r.data?.length)$('#clientWebsiteConfirm').onclick=async()=>{
  const b=$('#clientWebsiteConfirm');b.disabled=true;
  try{await setWebsiteClient($('#clientWebsiteChoice').value,c.id,null);close();await load();}
  catch(err){$('#clientWebsiteFeedback').textContent=err.message;b.disabled=false;}
 };
}
function passwordAction(c,restore=false){
 drawer(restore?'Restore client':'Delete client','<form id="clientTrashForm"><p><strong>'+esc(nameOf(c))+'</strong></p>'+msg(restore?'Restore this profile and its existing connections.':'Move this profile to Trash. Documents, websites, accounts and payments remain.')+'<label class="client-field">Secret password<input type="password" name="secret" required maxlength="256" autocomplete="current-password"></label><p id="clientTrashFeedback" role="status"></p><button type="submit" class="ops-btn '+(restore?'primary':'ops-red')+'">'+icon(restore?'rotate-ccw':'trash-2')+' '+(restore?'Restore client':'Move to Trash')+'</button></form>');
 const f=$('#clientTrashForm');f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('button'),pw=f.elements.secret;const masterPassword=pw.value;pw.value='';b.disabled=true;
  try{
   const {data,error}=await db().functions.invoke('admin-secret-vault',{body:{action:restore?'client-restore':'client-trash',clientId:c.id,masterPassword}});
   if(error||!data?.ok){let detail;try{detail=await error?.context?.json?.()}catch{}throw Error(detail?.error||data?.error||'Client change not confirmed.');}
   close();if(!restore&&state.selected===c.id){state.selected=null;state.tab='overview';setAddress();}await load();window.SHNotifyAlerts?.();toast(restore?'Client restored.':'Client moved to Trash.');
  }catch(err){$('#clientTrashFeedback').textContent=err.message;b.disabled=false;}
 };
}
async function showTrash(){
 drawer('Client Trash',msg('Loading…'));
 try{
  let items=[];for(let offset=0;;offset+=100){const r=await invokeDirectory('client-trash-list',{id:''},{offset});items.push(...r.items);if(!r.more)break;}
  drawer('Client Trash',items.map(c=>'<div class="cp-line"><span><strong>'+esc(nameOf(c))+'</strong>'+subtitle(c)+'<small>'+esc(displayDate(c.deleted_at))+'</small></span><button type="button" class="ops-btn" data-restore-client="'+esc(c.id)+'">'+icon('rotate-ccw')+' Restore</button></div>').join('')||msg('Trash is empty.'));
  $('#clientDrawer').querySelectorAll('[data-restore-client]').forEach(b=>b.onclick=()=>passwordAction(items.find(c=>c.id===b.dataset.restoreClient),true));
 }catch(err){drawer('Client Trash',msg(err.message));}
}
const nextBirthday=c=>window.SHAdminAlertsCore?.birthdayOccurrence(c.birthday)||null;
const dueBirthday=c=>!!window.SHAdminAlertsCore?.birthdayAlerts([c]).length;
const birthdayLabel=c=>c.birthday&&/^2000-\d{2}-\d{2}$/.test(c.birthday)?new Date(c.birthday+'T12:00:00Z').toLocaleDateString('en-US',{month:'long',day:'numeric',timeZone:'UTC'}):'';
function birthdayLine(c){
 const label=birthdayLabel(c),next=nextBirthday(c);
 return '<div class="cp-line"><div class="cp-line-info">'+icon('cake')+'<span><small>Birthday</small><strong>'+esc(label||'Not set')+'</strong>'+(dueBirthday(c)?'<small>'+badge(next.days===0?'Today':next.days===1?'Tomorrow':'In '+next.days+' days','warn')+'</small>':'')+'</span></div><div class="ops-actions">'+(label?copyBtn(label,'birthday'):'')+(dueBirthday(c)?'<button type="button" class="ops-btn" id="clientBirthdayDone">'+icon('check')+' Mark handled</button>':'')+iconBtn(label?'pencil':'plus',label?'Edit birthday':'Add birthday','id="clientBirthdayEdit"')+'</div></div>';
}
function birthdayFields(c){
 const month=c.birthday?.slice(5,7)||'',day=c.birthday?.slice(8,10)||'',pad=n=>String(n).padStart(2,'0');
 return '<label class="client-field">Birthday month<select name="birthday_month"><option value="">Not set</option>'+Array.from({length:12},(_,i)=>'<option value="'+pad(i+1)+'" '+(month===pad(i+1)?'selected':'')+'>'+new Date(Date.UTC(2000,i,1)).toLocaleDateString('en-US',{month:'long',timeZone:'UTC'})+'</option>').join('')+'</select></label><label class="client-field">Birthday day<select name="birthday_day"><option value="">Not set</option>'+Array.from({length:31},(_,i)=>'<option value="'+pad(i+1)+'" '+(day===pad(i+1)?'selected':'')+'>'+(i+1)+'</option>').join('')+'</select></label>';
}
function birthdayFromFields(month,day){
 if(!month&&!day)return null;
 if(!/^\d{2}$/.test(month||'')||!/^\d{2}$/.test(day||'')||+month<1||+month>12||+day<1||+day>new Date(Date.UTC(2000,+month,0)).getUTCDate())throw Error('Select a valid birthday month and day, or clear both.');
 return '2000-'+month+'-'+day;
}
function matches(c){
 const q=state.query.trim().toLowerCase();
 return (!q||[c.company_name,c.contact_name,c.email,c.phone,c.site_url,c.assigned_to,...savedEmails(c),...phonesFor(c).map(p=>p.phone),...linksFor(c).map(l=>l.external_id)].some(v=>String(v||'').toLowerCase().includes(q))||[c.phone,...phonesFor(c).map(p=>p.phone)].some(v=>window.SHPhone?.matches(v,q)))
 &&(state.filter==='all'||(state.filter==='birthdays'&&dueBirthday(c))||(state.filter==='active'&&c.billing_status==='active')||(state.filter==='past_due'&&c.billing_status==='past_due')||c.site_status===state.filter)
 &&(state.hosting==='all'||c.hosting_plan===state.hosting)
 &&(state.team==='all'||(c.assigned_to||'Unassigned')===state.team);
}
function render(){
 const counts={all:state.clients.length,birthdays:state.clients.filter(dueBirthday).length,active:0,onboarding:0,live:0,needs_review:0,past_due:0};
 state.clients.forEach(c=>{if(c.billing_status==='active')counts.active++;if(c.billing_status==='past_due')counts.past_due++;if(counts[c.site_status]!==undefined)counts[c.site_status]++});
 Object.entries(counts).forEach(([k,v])=>{const el=$('#count-'+k);if(el)el.textContent=v});
 const teams=[...new Set(state.clients.map(c=>c.assigned_to||'Unassigned'))].sort();
 $('#clientTeam').innerHTML='<option value="all">All Team Members</option>'+teams.map(t=>'<option value="'+esc(t)+'" '+(state.team===t?'selected':'')+'>'+esc(t)+'</option>').join('');
 const list=state.clients.filter(matches);const pages=Math.max(1,Math.ceil(list.length/state.perPage));state.page=Math.min(state.page,pages-1);
 const slice=list.slice(state.page*state.perPage,(state.page+1)*state.perPage);
 $('#clientList').innerHTML=slice.map(c=>{
 const r=latest(c),s=signed(c).length>0;
 const contact=c.email||displayPhone(c.phone)||'—';
 const status=c.site_status||'onboarding';
 return '<tr data-id="'+esc(c.id)+'"><td><input type="checkbox" data-pick-client="'+esc(c.id)+'" aria-label="Select '+esc(nameOf(c))+'"></td><td><button class="client-company" data-open="'+esc(c.id)+'"><span class="client-avatar">'+esc(initials(nameOf(c)))+'</span><span><strong>'+esc(nameOf(c))+'</strong>'+subtitle(c)+(dueBirthday(c)?'<small>'+badge(nextBirthday(c)?.days===0?'Birthday today':'Birthday soon','warn')+'</small>':'')+'</span></button></td>'+
 '<td><strong>'+esc(contact)+'</strong><small>'+esc(c.email?displayPhone(c.phone):'')+'</small></td>'+
 '<td><span class="client-status '+esc(status)+'">'+esc(statusNames[status]||status)+'</span></td>'+
 '<td>'+esc(({standard:'Standard',backend:'Backend',none:'Not set'})[c.hosting_plan]||'Not set')+'</td>'+
 '<td><span class="client-agreement">'+icon(s?'check-circle-2':'minus-circle')+' '+(s?'On file':state.errors.signatures?'Unavailable':!state.loaded.signatures?'Loading…':'Not on file')+'</span></td>'+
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
 input('Business name','company_name',businessOf(c))+input('Full name','contact_name',fullName(c))+(c.id?'':input('Email','email',c.email,'email'))+input('Primary phone','phone',displayPhone(c.phone),'tel')+input('Website URL','site_url',c.site_url,'url')+birthdayFields(c)+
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
 try{if('birthday_month' in data||'birthday_day' in data){data.birthday=birthdayFromFields(data.birthday_month,data.birthday_day);delete data.birthday_month;delete data.birthday_day;}}catch(err){$('#clientFormFeedback').textContent=err.message;btn.disabled=false;return;}
 data.company_name=String(data.company_name||'').trim();
 if(!data.company_name&&!data.contact_name?.trim()&&!data.email?.trim()&&!c?.email&&!(c?.id&&contactOptions(c).length)){$('#clientFormFeedback').textContent='Enter a business name, full name or email.';btn.disabled=false;return}
 if(data.phone&&data.phone!==c?.phone&&!validPhone(data.phone)){$('#clientFormFeedback').textContent='Enter a valid phone number.';btn.disabled=false;return;}
 if(data.phone){if(phonesFor(c||{}).some(p=>samePhone(p.phone,data.phone))){$('#clientFormFeedback').textContent='Phone number already saved.';btn.disabled=false;return;}data.phone=canonicalPhone(data.phone);}
 Object.keys(data).forEach(k=>{if(k!=='company_name'&&data[k]==='')data[k]=null});
 const result=await (c?.id?db().from('admin_client_records').update(data).eq('id',c.id):db().from('admin_client_records').insert(data)).select('id').single();
 btn.disabled=false;
 if(result.error||!result.data){$('#clientFormFeedback').textContent=result.error?.message||'Save not confirmed.';return}
 close();state.selected=String(result.data.id);state.tab='overview';setAddress();await load();window.SHNotifyAlerts?.();toast('Client saved.');
 };
}
function edit(c){drawer(c?.id?'Edit Client':'New Client',form(c));attachForm(c)}
const tabs=[['overview','Overview'],['websites','Websites & domains'],['billing','Billing'],['payments','Payments'],['requests','Requests'],['agreements','Agreements'],['sales','Sales activity'],['integrations','Integrations & access'],['records','Connected records']];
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
 $('#clientProfile').innerHTML='<button type="button" class="ops-btn" id="clientBack">'+icon('arrow-left')+' All clients</button><div class="ops-split"><section class="ops-panel"><header class="ops-panel-head"><h2>Clients</h2></header><div class="ops-tools"><label class="ops-search">'+icon('search')+'<input id="clientProfileSearch" type="search" placeholder="Find client…" value="'+esc(state.query)+'" aria-label="Find client"></label></div><div class="ops-list client-profile-list">'+people.map(x=>'<button class="ops-list-person" type="button" data-select-client="'+esc(x.id)+'" aria-pressed="'+(x.id===c.id)+'"><span class="ops-person"><span class="ops-avatar">'+esc(initials(nameOf(x)))+'</span><span><strong>'+esc(nameOf(x))+'</strong>'+subtitle(x)+'</span></span></button>').join('')+'</div></section><section class="ops-panel"><header class="ops-panel-head"><div class="ops-person"><span class="ops-avatar">'+esc(initials(nameOf(c)))+'</span><span><h2>'+esc(nameOf(c))+'</h2>'+subtitle(c)+'</span></div><div class="ops-actions">'+(c.site_status?badge(site,c.site_status==='live'?'good':''):'')+'<button type="button" class="ops-btn" id="clientEdit">'+icon('pencil')+' Edit</button>'+iconBtn('copy','Copy client','id="clientCopy"')+(contactOptions(c).length?'<button class="ops-btn primary" id="clientEmail">'+icon('mail')+' Email</button>':'')+iconBtn('trash-2','Delete client','id="clientDelete"','ops-red')+'</div></header><div class="ops-tabs" role="tablist">'+tabs.map(([k,t])=>'<button type="button" role="tab" aria-selected="'+(state.tab===k)+'" data-profile-tab="'+k+'">'+icon(tabsIcon[k])+' '+t+'</button>').join('')+'</div><div class="ops-detail" id="clientProfileBody"></div><p id="clientProfileNotice" role="status" class="ops-footer"></p></section></div>';
 $('#clientBack').onclick=()=>{state.selected=null;state.tab='overview';setAddress();render();};
 $('#clientEdit').onclick=()=>edit(c);
 $('#clientDelete').onclick=()=>passwordAction(c);
 const emailButton=$('#clientEmail');if(emailButton)emailButton.onclick=()=>{const email=contactOptions(c)[0];if(email)composeClients([c],email);};
 $('#clientCopy').onclick=async()=>{try{await navigator.clipboard.writeText([fullName(c),businessOf(c),...contactOptions(c),displayPhone(c.phone),...phonesFor(c).map(p=>displayPhone(p.phone)),...new Set([...(state.clientExtras[c.id]?.websiteTrash?.some(w=>safeUrl(w.site_url)===safeUrl(c.site_url))?[]:[c.site_url]),...(state.clientExtras[c.id]?.websites||[]).map(w=>w.site_url)])].filter(Boolean).join('\n'));$('#clientProfileNotice').textContent='Copied.';}catch{$('#clientProfileNotice').textContent='Could not copy.';}};
 document.querySelectorAll('[data-select-client]').forEach(b=>b.onclick=()=>openClient(b.dataset.selectClient));
 document.querySelectorAll('[data-profile-tab]').forEach(b=>b.onclick=()=>{if(b.dataset.profileTab==='payments'){const path='finance-payments.html?section=clients&client='+encodeURIComponent(c.id);if(window.steadyHandsWorkspaceHost)window.steadyHandsWorkspaceHost.navigateFrom(window,path);else location.href=path;return;}state.tab=b.dataset.profileTab;setAddress();renderProfile();loadProfileTab();});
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
  html='<div class="cp-summary">'+[c.hosting_plan&&c.hosting_plan!=='none'?badge(c.hosting_plan+' hosting'):null,c.billing_status&&c.billing_status!=='unknown'?badge(c.billing_status,c.billing_status==='active'?'good':''):null,c.assigned_to?badge(c.assigned_to):null].filter(Boolean).join('')+'</div>'+
  '<div class="cp-contact-grid">'+section('Contact', (fullName(c)?'<div class="cp-line"><div class="cp-line-info">'+icon('user-round')+'<span><small>Full name</small><strong>'+esc(fullName(c))+'</strong></span></div>'+copyBtn(fullName(c),'name')+'</div>':'')+(businessOf(c)?'<div class="cp-line"><div class="cp-line-info">'+icon('building-2')+'<span><small>Business</small><strong>'+esc(businessOf(c))+'</strong></span></div>'+copyBtn(businessOf(c),'business')+'</div>':'')+(!fullName(c)&&!businessOf(c)?msg('No name saved'):'')+birthdayLine(c)+'<button class="ops-btn" id="clientQuickEdit">'+icon('pencil')+' Edit contact</button>')+
  phoneSection(c)+'</div>'+emailSection(c)+websiteSection(c)+linkedSection(c)+(c.notes?section('Notes','<p class="client-profile-notes">'+esc(c.notes)+'</p>'):'');
 }else if(state.tab==='websites'){
  html=websiteSection(c,true)+(extras.projects?.length?section('Portal projects',extras.projects.map(p=>{const mapping=extras.projectWebsiteLinks?.find(l=>l.project_id===p.id),site=extras.projectWebsites?.find(w=>w.id===mapping?.website_id);return '<div class="cp-line"><div class="cp-line-info">'+icon('folder')+'<span><strong>'+esc(p.display_name||'Project')+'</strong><small>'+esc(p.status||'')+(mapping?' · '+esc(site?.domain_name||'Website in Trash / unavailable'):'')+'</small></span></div><a class="ops-btn" href="client-websites.html?project='+encodeURIComponent(p.id)+'&amp;client='+encodeURIComponent(c.id)+'">'+icon('link-2')+' '+(extras.projectLinksUnavailable?'Review links':mapping?'Manage link':'Link website')+'</a></div>';}).join('')):'');
 }else if(state.tab==='payments'){
  html=navLink('finance-payments.html?section=clients&client='+encodeURIComponent(c.id),'Open payments');
 }else if(state.tab==='billing'){
  if(!state.loaded.billing)html=msg('Loading Square billing records…');
  else {
   const subs=subscriptionsFor(c),payments=paymentsFor(c).sort((a,b)=>new Date(b.paid||b.created||0)-new Date(a.paid||a.created||0));
   html=section('Hosting and billing',row('Hosting plan',c.hosting_plan)+row('Saved billing status',c.billing_status))+
   section('Square subscriptions',state.errors.subscriptions?msg('Subscription records unavailable.'):subs.length?subs.map(s=>row((s.plan||'Subscription')+' · '+(s.status||'Unknown')+' · '+(s.cadence||''),currency(s.amount))).join(''):msg('No subscriptions match the confirmed linked IDs.'))+
   navLink('finance-payments.html?section=clients&client='+encodeURIComponent(c.id),'View payments')+
   section('Invoices & payment links',(requestsUnavailable?msg(requestsUnavailable):requests.flatMap(r=>['square_invoice_url','invoice_url','square_payment_url','payment_link','payment_url','checkout_url'].filter(k=>safeUrl(r[k])).map(k=>'<p>'+urlLink(r[k],k.replaceAll('_',' '))+'</p>')).join('')||msg('No recorded payment links.'))+'<a class="ops-btn" href="https://app.squareup.com/dashboard/invoices" target="_blank" rel="noopener noreferrer">'+icon('external-link')+' Open Square Invoices</a>');
  }
 }else if(state.tab==='requests'){
  html=section('Client requests',requestsUnavailable?msg(requestsUnavailable):requests.length?requests.map(r=>row(displayDate(r.created_at),r.title||r.request_type||'Service request')).join(''):msg('No linked requests on file.'))+navLink('requests.html','Open requests')+navLink('support-tickets.html','Open support tickets');
 }else if(state.tab==='agreements'){
  const agreementRow=r=>'<div class="cp-line"><div class="cp-line-info">'+icon('file-signature')+'<span><strong>'+esc(r.title)+'</strong><small>'+esc([r.source,r.website,r.version==='sample-v1'?'Sample acknowledgment':null,displayDate(r.when)].filter(Boolean).join(' · '))+'</small></span></div><div class="ops-actions">'+badge(r.status,r.status==='Signed'?'good':'')+'<a class="ops-btn" href="client-documents.html?record='+encodeURIComponent(r.key)+'">'+icon('external-link')+' Open agreement</a></div></div>';
  const others=agreementsFor(c).filter(r=>r.status!=='Signed');
  html=section('Signed agreements',(signatures.length?signatures.map(agreementRow).join(''):msg(signatureUnavailable||'No signed agreements'))+(signatures.length&&signatureUnavailable?msg(signatureUnavailable):''))+(others.length?section('Other agreements',others.map(agreementRow).join('')):'')+navLink('client-documents.html','Client documents');
 }else if(state.tab==='sales'){html='<div id="clientSalesPipeline"></div><div id="clientDeals"></div>'+navLink('leads.html','Open leads');
 }else if(state.tab==='records'){html=linkedSection(c)+'<div id="clientRecordLinks"></div>';
 }else if(state.tab==='integrations'){
  const records=extras.integrations;
  html=section('Portal access',row('Linked registered accounts',String(usersFor(c).size))+navLink('users.html','Manage users & access'))+
  linkedSection(c)+emailSection(c)+'<div id="clientLinkedProviders" data-client-id="'+esc(c.id)+'"></div>'+section('Recorded integration authorizations',records===undefined?msg('Loading authorizations…'):extras.integrationError?msg('Integration records unavailable: '+extras.integrationError):records.length?records.map(r=>{const status=r.disconnected_at&&(!r.connected_at||Date.parse(r.disconnected_at)>=Date.parse(r.connected_at))?'Disconnected':r.connected_at?'Connected (recorded)':'Awaiting connection';return '<div class="ops-row"><span>'+esc(r.provider||'Provider')+' · '+esc(r.choice||'')+'</span>'+badge(status,r.connected_at&&status.startsWith('Connected')?'good':'')+'</div>';}).join(''):msg('No authorization records linked to this account.'))+navLink('client-integrations.html','Manage integrations');
 }
 const manualTypes={billing:['payments','portal_manual_payments','square','resource_orders','subscription'],requests:['requests','website_requests','portal_service_requests','preview_developer_requests','sh_email_support_tickets','development_requests','sh_consultation_bookings'],websites:['portal_website_projects','admin_client_websites']};
 if(manualTypes[state.tab])html+='<div id="clientRecordLinks"></div>';
 body.innerHTML=html;wireContactActions(c,body);
 if($('#clientDeals'))window.SHDeals?.profileRecords(c.id,$('#clientDeals'));
 if($('#clientSalesPipeline'))window.SHPipeline?.profileRecords(c.id,$('#clientSalesPipeline'));
 if($('#clientRecordLinks'))window.SHClientLinks?.recordsFor(c.id,$('#clientRecordLinks'),manualTypes[state.tab]||null);
 const quick=$('#clientQuickEdit');if(quick)quick.onclick=()=>edit(c);
 const birthdayEdit=$('#clientBirthdayEdit');if(birthdayEdit)birthdayEdit.onclick=()=>{edit(c);$('#clientEditForm')?.elements?.birthday_month?.focus();};
 const birthdayDone=$('#clientBirthdayDone');if(birthdayDone)birthdayDone.onclick=async()=>{const next=nextBirthday(c);if(!next||!dueBirthday(c))return;birthdayDone.disabled=true;try{const r=await db().from('admin_client_records').update({birthday_acknowledged_on:next.date}).eq('id',c.id).eq('birthday',c.birthday).select('id').single();if(r.error||!r.data)throw Error(r.error?.message||'Birthday reminder changed. Refresh and try again.');await load();window.SHNotifyAlerts?.();}catch(err){$('#clientProfileNotice').textContent=err.message;birthdayDone.disabled=false;}};

 body.querySelectorAll('[data-edit-profile-url]').forEach(b=>b.onclick=()=>{edit(c);$('#clientEditForm')?.elements?.site_url?.focus();});
 const link=$('#clientLinkWebsite');if(link)link.onclick=()=>linkWebsite(c);
 const phoneForm=$('#clientAddPhone');
 if(phoneForm)phoneForm.onsubmit=async e=>{e.preventDefault();const b=phoneForm.querySelector('button');b.disabled=true;try{await savePhone(c,null,phoneForm.elements.phone.value.trim(),phoneForm.elements.label.value.trim());}catch(err){$('#clientProfileNotice').textContent=err.message;b.disabled=false;}};
 body.querySelectorAll('[data-edit-phone]').forEach(b=>b.onclick=async()=>{const id=b.dataset.editPhone,p=id==='primary'?{phone:c.phone,label:''}:phonesFor(c).find(p=>p.id===id);if(!p)return;const phone=prompt('Phone number',displayPhone(p.phone));if(phone===null)return;const label=id==='primary'?'':prompt('Label (optional)',p.label||'');if(label===null)return;try{await savePhone(c,id,phone.trim(),label.trim());}catch(err){$('#clientProfileNotice').textContent=err.message;}});
 body.querySelectorAll('[data-remove-phone]').forEach(b=>b.onclick=async()=>{if(!confirm('Remove this phone number?'))return;try{await savePhone(c,b.dataset.removePhone,'','',true);}catch(err){$('#clientProfileNotice').textContent=err.message;}});
 body.querySelectorAll('[data-unlink-website]').forEach(b=>b.onclick=async()=>{if(!confirm('Unlink this website? Its registry record will remain.'))return;b.disabled=true;try{await setWebsiteClient(b.dataset.unlinkWebsite,null,c.id);await load();}catch(err){$('#clientProfileNotice').textContent=err.message;b.disabled=false;}});
 body.querySelectorAll('[data-unlink-source]').forEach(b=>b.onclick=async()=>{if(!confirm('Unlink this record? The original account, customer and payments will remain.'))return;b.disabled=true;try{const {data,error}=await db().functions.invoke('admin-client-directory',{body:{action:'unlink',clientId:c.id,source:b.dataset.unlinkSource,id:b.dataset.unlinkId}});if(error||!data?.ok)throw Error(data?.error||error?.message||'Unlink failed');await load();}catch(err){$('#clientProfileNotice').textContent=err.message;b.disabled=false;}});
 body.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);$('#clientProfileNotice').textContent='Copied.';}catch{$('#clientProfileNotice').textContent='Could not copy. Select the text manually.';}});

 window.lucide?.createIcons();
 if(window.dispatchEvent)window.dispatchEvent(new CustomEvent('sh:client-profile',{detail:{clientId:c.id,tab:state.tab}}));
}
async function loadProfileTab(){
 const c=profile();if(!c)return;const tab=state.tab,extras=state.clientExtras[c.id]??={};
 if(['overview','integrations','records'].includes(tab)&&linksFor(c).length&&extras.addresses===undefined&&!extras.loadingAddresses){
  extras.loadingAddresses=true;
  try{const data=await invokeDirectory('profile-addresses',c);extras.addresses=data.items||[];}catch{extras.addresses=[];extras.addressError=true;}finally{extras.loadingAddresses=false;}
 }
 if(tab==='billing'&&!state.loaded.billing&&!state.loadingBilling){
  state.loadingBilling=true;
  try{
   const [sq,pay]=await Promise.all([readRows('square','id,crmid,userid,customerid,subscriptionid,name,company,email,plan,amount,status,cadence,startdate','id'),readRows('payments','id,squareid,crmid,customerid,status,amount,paid,created','id')]);
   state.subscriptions=sq.data||[];state.payments=pay.data||[];state.errors.subscriptions=sq.error;state.errors.payments=pay.error;
  }catch(e){state.errors.subscriptions=state.errors.payments=e;}finally{state.loaded.billing=true;state.loadingBilling=false;}
 }else if(['overview','websites'].includes(tab)&&extras.websites===undefined&&!extras.loadingWeb){
  extras.loadingWeb=true;try{const {data,error}=await db().from('admin_client_websites').select('id,client_id,parent_website_id,domain_name,site_url,registrar,domain_expires_on,expiry_source,hosting_provider,hosting_renews_on,ssl_expires_on,health_status,health_checked_at').eq('client_id',c.id).order('domain_name');extras.websites=data||[];extras.websiteError=error?.message;
   try{const archived=[];for(let offset=0;;offset+=100){const r=await db().functions.invoke('admin-secret-vault',{body:{action:'website-trash-list',clientId:c.id,offset}});if(r.error||!Array.isArray(r.data?.items))throw Error('Website Trash unavailable.');archived.push(...r.data.items);if(!r.data.more)break;}extras.websiteTrash=archived;}catch{extras.websiteTrash=null;}
   const projects=usersFor(c).size?await readRows('portal_website_projects','id,user_id,display_name,status','id',q=>q.in('user_id',[...usersFor(c)])):{data:[]};extras.projects=projects.data||[];extras.projectError=projects.error?.message;
   try{
    const ids=[...new Set([...(extras.projects||[]).map(p=>p.id),...(state.recordLinks||[]).filter(l=>l.record_type==='portal_website_projects'&&l.client_id===c.id).map(l=>l.record_id)])],websiteIds=(extras.websites||[]).map(w=>w.id);
    const [byProject,byWebsite]=await Promise.all([ids.length?readRows('admin_website_project_links','project_id,website_id','project_id',q=>q.in('project_id',ids)):{data:[]},websiteIds.length?readRows('admin_website_project_links','project_id,website_id','project_id',q=>q.in('website_id',websiteIds)):{data:[]}]);
    if(byProject.error||byWebsite.error)throw Error('Project links unavailable.');
    extras.projectWebsiteLinks=[...new Map([...byProject.data,...byWebsite.data].map(l=>[l.project_id,l])).values()];
    const missingProjects=[...new Set([...ids,...extras.projectWebsiteLinks.map(l=>l.project_id)])].filter(id=>!extras.projects.some(p=>p.id===id));
    if(missingProjects.length){const r=await readRows('portal_website_projects','id,user_id,display_name,status','id',q=>q.in('id',missingProjects));if(!r.error)extras.projects.push(...r.data);}
    extras.projectWebsites=[...extras.websites];const missingSites=[...new Set(extras.projectWebsiteLinks.map(l=>l.website_id))].filter(id=>!extras.projectWebsites.some(w=>w.id===id));
    if(missingSites.length){const r=await readRows('admin_client_websites','id,domain_name','id',q=>q.in('id',missingSites));if(!r.error)extras.projectWebsites.push(...r.data);}
   }catch{extras.projectLinksUnavailable=true;}
}catch(e){extras.websites=[];extras.websiteError=e.message;}finally{extras.loadingWeb=false;}
 }else if(tab==='integrations'&&extras.integrations===undefined&&!extras.loadingIntegrations){
  extras.loadingIntegrations=true;try{if(!usersFor(c).size)extras.integrations=[];else{const {data,error}=await readRows('portal_integration_acceptances','id,provider,choice,accepted_at,connected_at,disconnected_at','id',q=>q.in('user_id',[...usersFor(c)]));extras.integrations=data||[];extras.integrationError=error?.message;}}catch(e){extras.integrations=[];extras.integrationError=e.message;}finally{extras.loadingIntegrations=false;}
 }
 if(state.tab===tab&&(tab==='billing'||profile()?.id===c.id))renderProfileBody();
}
function openClient(id){const c=state.clients.find(x=>String(x.id)===String(id));if(!c)return;state.selected=String(id);state.tab='overview';setAddress();renderProfile();loadProfileTab();}
async function load(){
 const client=db();if(!client)return;
 const [res,links,emails,phones]=await Promise.all([readRows('admin_client_records','*','id'),readRows('admin_client_links','client_id,source,external_id,is_primary','external_id'),readRows('admin_client_emails','client_id,email','client_id'),readRows('admin_client_phones','id,client_id,phone,label','id')]);
 if(res.error){toast('Client records are unavailable: '+res.error.message);$('#clientList').innerHTML='<tr><td colspan="9" class="client-empty">Client records unavailable.</td></tr>';$('#clientSummary').textContent='Unable to load';return}
 state.clients=(res.data||[]).sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));state.links=links.data||[];state.emails=emails.data||[];state.phones=phones.data||[];state.clientExtras={};state.loaded={};state.errors={links:links.error,emails:emails.error,phones:phones.error};state.requests=[];state.signatures=[];
 if(!state.ready){const p=new URLSearchParams(location.search);if(p.get('filter')==='birthdays')state.filter='birthdays';const id=p.get('client');if(state.clients.some(c=>String(c.id)===id)){state.selected=id;const tab=location.hash.slice(1);state.tab=tabs.some(([k])=>k===tab)?tab:'overview';}state.ready=true;}
 if(!profile())state.selected=null;
 render();
 const [r,s,trash,recordLinks,crmAgreements,projectAgreements,squareDocs]=await Promise.all([
 readRows('portal_service_requests','*','id'),
 readRows('portal_agreement_signatures','id,user_id,agreement_title,agreement_version,signed_at','id'),readRows('admin_agreement_trash','record_type,record_id,restored_at','record_type'),readRows('admin_client_record_links','record_type,record_id,client_id','record_type'),
 readRows('agreements','id,userid,crmid,name,company,plan,accepted,signed,created','id'),
 readRows('portal_project_agreements','id,project_id,user_id,website_name,agreement_title,agreement_version,signed_at','id'),
 readRows('square','id,agreementid,portal_agreement_signature_id,portal_agreement_id,userid,crmid,customerid','id',q=>q)
 ]);
 state.requests=(r.data||[]).filter(r=>!r.deleted_at).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));state.recordLinks=recordLinks.data||[];state.errors.signatures=s.error||trash.error||recordLinks.error||crmAgreements.error||projectAgreements.error||squareDocs.error||links.error;
 state.signatures=(trash.error||recordLinks.error||squareDocs.error||links.error?[]:window.SHOperationsCore?.build('client-documents',{agreements:crmAgreements.data,portal:s.data,projects:projectAgreements.data,squareDocs:squareDocs.data,clients:state.clients,links:state.links,recordLinks:state.recordLinks,trash:trash.data})||[]).filter(x=>!x.trashed).sort((a,b)=>Date.parse(b.when)-Date.parse(a.when));
 state.loaded.requests=state.loaded.signatures=true;state.errors.requests=r.error;
 toast(r.error||state.errors.signatures||emails.error?'Some related records could not be loaded. Client records are still available.':'');render();if(profile())loadProfileTab();
}
$('#clientSearch').oninput=e=>{state.query=e.target.value;state.page=0;picker?.clear();render()};
document.querySelectorAll('[data-client-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.clientFilter;state.page=0;picker?.clear();render()});
$('#clientHosting').onchange=e=>{state.hosting=e.target.value;state.page=0;picker?.clear();render()};
$('#clientTeam').onchange=e=>{state.team=e.target.value;state.page=0;picker?.clear();render()};
$('#clientPrev').onclick=()=>{state.page--;render()};
$('#clientNext').onclick=()=>{state.page++;render()};
$('#newClient').onclick=()=>edit();
$('#clientTrash').onclick=showTrash;

$('#clientOverlay').onclick=e=>{if(e.target.id==='clientOverlay')close()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#clientOverlay').hidden)close()});
const start=()=>load().catch(e=>toast('Unable to load clients: '+e.message));
if(window.steadyHandsAdminSession)start();else window.addEventListener('steadyhands:admin-ready',start,{once:true});
})();