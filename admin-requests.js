((root)=>{
'use strict';
const statusLabel=v=>({new:'New',in_progress:'In progress',completed:'Completed',cancelled:'Cancelled',submitted:'Submitted',under_review:'Under review',declined:'Declined'})[v]||String(v||'New');
const keyOf=r=>r._source+':'+r.id;
const bucket=r=>r.deleted_at?'deleted':({submitted:'new',under_review:'in_progress',cancelled:'closed',declined:'closed'})[r.status]||r.status||'new';
const typeOf=r=>r._source==='website'?'website_request':String(r.request_type||'other');
const typeLabel=v=>v==='website_request'?'Website request':String(v||'Other').replaceAll('_',' ').replace(/^./,x=>x.toUpperCase());
const targetStatus=(r,status)=>status==='new'?(r._source==='portal'?'submitted':'new'):status==='closed'?(r._source==='portal'?'declined':'cancelled'):['in_progress','completed'].includes(status)?status:null;
const validEmail=v=>/^[^\s@,;<>?&#]+@[^\s@,;<>?&#]+\.[^\s@,;<>?&#]+$/.test(String(v||'').trim());
const safeWeb=v=>{try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}};
function filterRows(rows,f,periods,includeStatus=true){
 const q=String(f.search||'').trim().toLowerCase(),range=periods.range(f.period,new Date(),f.from,f.to);
 return rows.filter(r=>(!includeStatus||(f.tab==='all'?!r.deleted_at:bucket(r)===f.tab))&&(f.source==='all'||r._source===f.source)&&(f.type==='all'||typeOf(r)===f.type)&&periods.includes(r.created_at,range)&&(!q||[r.company_name,r.contact_name,r.email,r.phone,r.business_category,r.website_url,r.title,r.details,r.request_type,r.preferred_contact_value,r.specifications_notes].some(v=>String(v||'').toLowerCase().includes(q)))).sort((a,b)=>(f.sort==='name'?String(a.company_name||'').localeCompare(String(b.company_name||'')):f.sort==='oldest'?Date.parse(a.created_at)-Date.parse(b.created_at):Date.parse(b.created_at)-Date.parse(a.created_at))||keyOf(a).localeCompare(keyOf(b)));
}
if(!root.document){root.SHRequestsCore={keyOf,bucket,typeOf,targetStatus,filterRows,validEmail,safeWeb};return}
const doc=root.document,$=id=>doc.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDate=v=>v?new Date(v).toLocaleString([], {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Not recorded';
const icon=n=>'<i data-lucide="'+n+'"></i>';
const defaults={tab:'all',search:'',source:'all',type:'all',period:'all',from:'',to:'',sort:'newest',size:'50'};
let rows=[],f={...defaults},page=0,ready=false,busy=false,error='',message='',actor='';
const sel=root.SHSelection.create();
const fields={search:'requestSearch',source:'requestSource',type:'requestType',period:'requestPeriod',from:'requestFrom',to:'requestTo',sort:'requestSort',size:'requestSize'};
const prefsKey=()=> 'sh.requests.filters.'+actor;
function save(){try{const {search,...p}=f;localStorage.setItem(prefsKey(),JSON.stringify(p))}catch{}}
function loadPrefs(){try{const p=JSON.parse(localStorage.getItem(prefsKey())||'{}');for(const k of Object.keys(defaults))if(k!=='search'&&typeof p[k]==='string')f[k]=p[k]}catch{}}
function sync(){
 $('requestType').innerHTML='<option value="all">All types</option>'+[...new Set(rows.map(typeOf))].sort().map(t=>'<option value="'+esc(t)+'">'+esc(typeLabel(t))+'</option>').join('');
 if(!['all','new','in_progress','completed','closed','deleted'].includes(f.tab))f.tab='all';
 for(const [k,id] of Object.entries(fields)){const el=$(id);el.value=f[k];if(el.tagName==='SELECT'&&!el.value){f[k]=defaults[k];el.value=f[k]}}
 $('requestCustom').hidden=f.period!=='custom';
 doc.querySelectorAll('[data-request-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.requestFilter===f.tab)));
}
const filtered=()=>filterRows(rows,f,root.SHOpsPeriod);
const visible=()=>filtered().slice(page*Number(f.size),(page+1)*Number(f.size));
function markRead(id){try{const key='steadyhands.website_requests.read.v1',read=new Set(JSON.parse(localStorage.getItem(key)||'[]'));read.add(String(id));localStorage.setItem(key,JSON.stringify([...read]))}catch{}}
function normalizeServices(value){
 if(Array.isArray(value))return value;
 if(typeof value==='string'){try{const parsed=JSON.parse(value);if(Array.isArray(parsed))return parsed}catch{}return value.split(',').map(x=>x.trim()).filter(Boolean)}
 return [];
}
function badge(r){const b=bucket(r);return '<span class="task-badge '+(b==='completed'?'good':b==='new'?'warn':'')+'">'+esc(r.deleted_at?'In Trash':statusLabel(r.status||'new'))+'</span>'}
function metric(key,label,num,sub,ico){return '<button type="button" class="task-metric request-metric" data-metric="'+key+'"><span>'+icon(ico)+' '+label+'</span><strong>'+num+'</strong><small>'+sub+'</small></button>'}
function selection(){
 const ids=visible().map(keyOf),check=$('requestPageCheck'),trash=f.tab==='deleted';
 check.disabled=!ready||busy||!ids.length;check.checked=!!ids.length&&ids.every(id=>sel.selected.has(id));check.indeterminate=!check.checked&&ids.some(id=>sel.selected.has(id));
 $('requestBulk').hidden=!sel.selected.size;$('requestSelected').textContent=sel.selected.size+' selected';$('requestBulkStatusLabel').hidden=trash;$('requestApplyStatus').hidden=trash;$('requestBulkTrash').hidden=trash;$('requestBulkRestore').hidden=!trash;
 for(const id of ['requestApplyStatus','requestBulkTrash','requestBulkRestore'])$(id).disabled=busy||!ready;
 for(const row of $('requestList').querySelectorAll('tr[data-key]')){const checked=sel.selected.has(row.dataset.key);row.classList.toggle('is-selected',checked);row.querySelector('[data-pick]').checked=checked;row.querySelector('[data-pick]').disabled=busy||!ready}
}
function render(){
 const scope=filterRows(rows,f,root.SHOpsPeriod,false),counts={all:0,new:0,in_progress:0,completed:0,closed:0,deleted:0};
 scope.forEach(r=>{const b=bucket(r);if(b!=='deleted')counts.all++;if(b in counts)counts[b]++});
 $('requestSummary').innerHTML=ready?metric('new','New requests',counts.new,'Awaiting attention','inbox')+metric('in_progress','In progress',counts.in_progress,'Under review or being handled','clock')+metric('completed','Completed',counts.completed,'Finished requests','check-circle-2')+metric('deleted','Trash',counts.deleted,'Recoverable requests','trash-2'):'';
 doc.querySelectorAll('[data-request-filter]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.requestFilter===f.tab));b.querySelector('span').textContent=ready?counts[b.dataset.requestFilter]:'—'});
 const matches=filtered(),size=Number(f.size)||50,pages=Math.max(1,Math.ceil(matches.length/size));page=Math.max(0,Math.min(page,pages-1));
 const action=(key,name,ico,cls='',label='')=>'<button type="button" class="task-icon '+cls+'" data-'+name+'="'+esc(key)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" '+(busy?'disabled':'')+'>'+icon(ico)+'</button>';
 $('requestList').innerHTML=visible().map(r=>{
  const key=keyOf(r),name=r.company_name||'Unnamed business',email=requestContact(r,'email'),phone=requestContact(r,'text'),contact=r.contact_name||'';
  return '<tr data-key="'+esc(key)+'"><td><input type="checkbox" data-pick aria-label="Select '+esc(name)+'"></td><td><button class="task-title" type="button" data-view="'+esc(key)+'">'+esc(name)+'</button><small>'+esc(r._source==='portal'?(r.title||typeLabel(typeOf(r))):r.business_category||'Website request')+'</small></td><td data-label="Contact">'+(contact?'<strong>'+esc(contact)+'</strong>':'')+'<small>'+esc(email||(window.SHPhone?.format||String)(phone)||'No contact recorded')+'</small>'+(email&&phone?'<small>'+esc((window.SHPhone?.format||String)(phone))+'</small>':'')+'</td><td data-label="Source"><span class="request-source">'+icon(r._source==='portal'?'user-round':'globe')+' '+(r._source==='portal'?'Client portal':'Website')+'</span><small>'+esc(typeLabel(typeOf(r)))+'</small></td><td data-label="Received">'+esc(fmtDate(r.created_at))+'</td><td data-label="Status">'+badge(r)+(r.edited_at?'<small>Edited</small>':'')+(r.deleted_at?'<small>Was '+esc(statusLabel(r.status))+'</small>':'')+'</td><td><div class="task-row-actions">'+action(key,'view','eye','','View details')+(r.deleted_at?action(key,'restore','undo-2','','Restore'):action(key,'message','mail','','Message actions')+action(key,'trash','trash-2','task-danger','Move to Trash'))+'</div></td></tr>';
 }).join('')||'<tr><td colspan="7" class="task-empty">'+(ready?'No matching requests.':error?'Requests unavailable.':'Loading requests…')+'</td></tr>';
 $('requestPage').textContent=matches.length?(page*size+1)+'–'+Math.min((page+1)*size,matches.length)+' of '+matches.length+' requests':'0 requests';
 $('requestPrev').disabled=busy||!page;$('requestNext').disabled=busy||page>=pages-1;$('requestRefresh').disabled=busy;
 $('requestNotice').textContent=error||message||(ready?(!root.SHOpsPeriod.range(f.period,new Date(),f.from,f.to)?'Choose a valid date range.':''):'Loading requests…');$('requestNotice').classList.toggle('task-error',!!error);selection();root.lucide?.createIcons();
}
function change(){page=0;sel.clear();error='';message='';sync();save();render()}
function switchTab(key){f.tab=key;change()}
function colorRow(label,value){
 if(!value)return '';
 return '<div class="request-detail-row"><span>'+esc(label)+'</span><strong class="request-color-value"><i style="background:'+esc(/^#[0-9a-f]{3,8}$/i.test(value)?value:"transparent")+'"></i>'+esc(value)+'</strong></div>';
}

function requestContact(r,method){
 const preferred=String(r.preferred_contact_method||r.preferred_contact||r.delivery_method||r.contact_method||'').toLowerCase();
 const value=String(r.preferred_contact_value||'').trim();
 if(method==='email')return (preferred.includes('mail')&&value.includes('@')?value:'')||String(r.email||'').trim()||(value.includes('@')?value:'');
 return (preferred.includes('text')||preferred.includes('sms')?value:'')||String(r.phone||'').trim()||(!value.includes('@')?value:'');
}
function polishedPreview(name,key){
 return ['Hello '+name+',','','Great news! Your website preview from Steady Hands is ready for you to explore.','','VIEW YOUR WEBSITE PREVIEW','https://viewyoursite.today','','YOUR PERSONAL SITE KEY',key||'[SITE KEY]','','To view your preview, open the link above and enter your site key when prompted.','','Take a look around and let us know what you think. If you would like any changes to the design, content, or layout, simply reply to this message. We would be happy to help.','','We look forward to hearing your feedback!','','Best regards,','Steady Hands LLC','Website Design & Support','https://steadyhandsop.com'].join(String.fromCharCode(10));
}
function polishedTemplate(kind,name,key){
 if(kind==='preview')return polishedPreview(name,key);
 const chunks={
 estimate:['Thank you for your interest in having your website built by Steady Hands.','', 'ESTIMATED PRICING','Website setup: $100 one-time','Standard hosting: $20/month','Backend hosting: $30/month (alternative to Standard)','', 'These are our standard rates, not a finalized quote or payment request. Please reply with your preferred hosting plan and any questions.'],
 invoice:['Thank you for choosing Steady Hands!','', 'WEBSITE PAYMENT OVERVIEW','Website setup: $100 one-time','Standard hosting: $20/month OR backend hosting: $30/month','', 'Your official invoice and secure payment instructions will be provided separately. Please do not send payment based on this message alone.'],
 followup:['I wanted to follow up on your website request with Steady Hands.','', 'Do you have any questions about your preview, website options, or next steps? We would be happy to help whenever you are ready.'],
 update:['We wanted to share an update on your website request.','', 'LATEST UPDATE','[Add the current progress and next steps here]','', 'If there is anything you would like us to know, please reply to this message.']
 };
 return ['Hello '+name+',','',...(chunks[kind]||chunks.followup),'','Best regards,','Steady Hands LLC','Website Design & Support','https://steadyhandsop.com'].join(String.fromCharCode(10));
}
function previewDelivery(r,drawer){
 const preferred=String(r.preferred_contact_method||r.preferred_contact||r.delivery_method||r.contact_method||r.reply_method||'').toLowerCase();
 const method=preferred.includes('text')||preferred.includes('sms')?'text':preferred.includes('mail')?'email':'';
 const first=String(r.contact_name||r.company_name||'there').trim().split(/\s+/)[0];
 const key=String(r.site_key||'').trim();
 const body=key=>polishedPreview(first,key);
 const section=document.createElement('section');
 section.className='request-detail-card';
 section.innerHTML=`<h3>Send website preview</h3><p style="color:#64748b;font-size:13px">Paste a site key to prepare a draft for your client.</p>
 <div class="request-detail-row"><span>Preferred contact</span><strong>${method==='text'?'Text':method==='email'?'Email':'Not recorded'}</strong></div>
 <label style="display:block;font-weight:700;margin:12px 0 6px" for="previewSiteKey">Site key</label>
 <input id="previewSiteKey" placeholder="Paste site key" value="${esc(key)}" style="width:100%;padding:12px;border:1px solid #d9e2ed;border-radius:12px;font:inherit" />
 <label style="display:block;font-weight:700;margin:12px 0 6px" for="previewMessage">Message draft</label>
 <textarea id="previewMessage" rows="6" style="width:100%;padding:12px;border:1px solid #d9e2ed;border-radius:12px;font:inherit;resize:vertical">${esc(body(key))}</textarea>
 <div style="display:flex;gap:9px;margin-top:10px"><button id="previewCopy" type="button" style="flex:1;padding:12px;background:#eff5fb;border:0;border-radius:12px;font-weight:800">Copy draft</button>
 <button id="previewOpen" type="button" style="flex:1;padding:12px;background:#102945;color:#fff;border:0;border-radius:12px;font-weight:800">${method==='email'?'Open Email':method==='text'?'Open Messages':'Choose & Open'}</button></div>
 <p id="previewFeedback" style="font-size:12px;color:#64748b;margin-top:8px" role="status">Your email or messaging app will open a draft. Nothing is sent automatically.</p>`;
 const status=drawer.querySelector('.request-status-actions');
 (status||drawer.querySelector('.request-drawer-body')).before(section);
 const field=section.querySelector('#previewSiteKey'),draft=section.querySelector('#previewMessage'),feedback=section.querySelector('#previewFeedback');
 field.addEventListener('input',()=>{draft.value=body(field.value.trim())});
 section.querySelector('#previewCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(draft.value);feedback.textContent='Copied to clipboard!'}catch{draft.focus();draft.select();feedback.textContent='Copy the selected text.'}});
 section.querySelector('#previewOpen').addEventListener('click',()=>{
  if(!field.value.trim()){feedback.textContent='Enter a site key first.';field.focus();return}
  const selected=method||(window.confirm('Preferred contact was not recorded. OK for email, Cancel for text.')?'email':'text');
  const target=selected==='email'?requestContact(r,'email'):requestContact(r,'text').replace(/[^+\d]/g,'');
  if(!target||(selected==='email'&&!validEmail(target))){feedback.textContent='No '+(selected==='email'?'email address':'phone number')+' on this request. Copy the draft instead.';return}
  const link=selected==='email'?'mailto:'+target+'?subject='+encodeURIComponent('Your Steady Hands website preview')+'&body='+encodeURIComponent(draft.value):'sms:'+target+'?'+(/iPad|iPhone|iPod/i.test(navigator.userAgent)?'&':'')+'body='+encodeURIComponent(draft.value);
  const anchor=document.createElement('a');anchor.href=link;anchor.textContent='Open '+(selected==='email'?'Email':'Messages')+' manually';anchor.style.display='inline-block';anchor.style.marginTop='8px';feedback.textContent='Opening '+(selected==='email'?'email':'messages')+'…';feedback.append(document.createElement('br'),anchor);anchor.click();
 });
}

function requestActions(id){
 const r=rows.find(x=>keyOf(x)===String(id));if(!r||r.deleted_at)return;
 const overlay=document.getElementById('requestOverlay'),drawer=document.getElementById('requestDrawer');
 const first=String(r.contact_name||r.company_name||'there').trim().split(/\s+/)[0];
 const preferred=String(r.preferred_contact_method||r.preferred_contact||r.delivery_method||r.contact_method||'').toLowerCase();
 const pref=preferred.includes('text')||preferred.includes('sms')?'text':preferred.includes('mail')?'email':'';
 const key=String(r.site_key||'').trim();
 const templates={
 preview:{name:'Website preview',subject:'Your website preview is ready | Steady Hands',message:polishedTemplate('preview',first,key)},
 estimate:{name:'Estimate',subject:'Your website estimate | Steady Hands',message:polishedTemplate('estimate',first,key)},
 invoice:{name:'Invoice message',subject:'Website payment information | Steady Hands',message:polishedTemplate('invoice',first,key)},
 followup:{name:'Follow-up',subject:'Following up on your website request | Steady Hands',message:polishedTemplate('followup',first,key)},
 update:{name:'Progress update',subject:'Update on your website request | Steady Hands',message:polishedTemplate('update',first,key)}
 };
 drawer.innerHTML=`<div class="request-drawer-head"><div><span class="admin-kicker">REQUEST ACTIONS</span><h2>${esc(r.company_name||'Website request')}</h2><p>Choose what you would like to do</p></div><button class="request-close" type="button" aria-label="Close"><i data-lucide="x"></i></button></div>
 <div class="request-drawer-body"><section class="request-detail-card">
 <h3>Quick actions</h3><div class="request-quick-grid">
 ${Object.entries(templates).map(([k,t])=>`<button type="button" class="request-quick-action" data-template="${k}"><i data-lucide="${({preview:'eye',estimate:'calculator',invoice:'receipt',followup:'message-circle',update:'bell'})[k]}"></i><span>${esc(t.name)}</span></button>`).join('')}
 <button type="button" class="request-quick-action" data-request-details><i data-lucide="file-text"></i><span>View details</span></button>
 </div></section><section class="request-detail-card" id="requestActionComposer" hidden>
 <h3 id="requestActionTitle">Message draft</h3><p class="request-action-pref">Preferred contact: <strong>${pref==='text'?'Text':pref==='email'?'Email':'Not recorded'}</strong></p>
 <div id="requestActionSiteKeyWrap" hidden><label for="requestActionSiteKey">Site key</label><input id="requestActionSiteKey" value="${esc(key)}" placeholder="Paste site key"></div>
 <label for="requestActionSubject">Email subject</label><input id="requestActionSubject" type="text">
 <label for="requestActionBody">Message</label><textarea id="requestActionBody" rows="8"></textarea>
 <div class="request-action-buttons"><button type="button" id="requestActionCopy">Copy draft</button><button type="button" id="requestActionOpen">Open ${pref==='email'?'Email':pref==='text'?'Messages':'contact app'}</button></div>
 <p id="requestActionFeedback" role="status">Review before sending. Opening an app does not send automatically.</p>
 </section></div>`;
 overlay.hidden=false;document.body.style.overflow='hidden';window.lucide?.createIcons();
 drawer.querySelector('.request-close').addEventListener('click',closeDrawer);
 drawer.querySelector('[data-request-details]').addEventListener('click',()=>openRequest(id));
 let selected='preview';
 const subject=drawer.querySelector('#requestActionSubject'),body=drawer.querySelector('#requestActionBody'),siteKey=drawer.querySelector('#requestActionSiteKey'),feedback=drawer.querySelector('#requestActionFeedback'),composer=drawer.querySelector('#requestActionComposer');
 function pick(k){selected=k;const t=templates[k];composer.hidden=false;drawer.querySelector('#requestActionTitle').textContent=t.name+' draft';subject.value=t.subject;body.value=t.message;drawer.querySelector('#requestActionSiteKeyWrap').hidden=k!=='preview';feedback.textContent='Review before sending. Opening an app does not send automatically.';composer.scrollIntoView({behavior:'smooth',block:'nearest'})}
 drawer.querySelectorAll('[data-template]').forEach(btn=>btn.addEventListener('click',()=>pick(btn.dataset.template)));
 siteKey.addEventListener('input',()=>{if(selected==='preview')body.value=polishedPreview(first,siteKey.value.trim())});
 drawer.querySelector('#requestActionCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(body.value);feedback.textContent='Draft copied!'}catch{body.focus();body.select();feedback.textContent='Copy the selected message.'}});
 drawer.querySelector('#requestActionOpen').addEventListener('click',()=>{
  if(selected==='preview'&&!siteKey.value.trim()){feedback.textContent='Enter the site key first.';siteKey.focus();return}
  const method=pref||(window.confirm('No preference recorded. OK to open Email, Cancel to open Messages.')?'email':'text');
  const target=method==='email'?requestContact(r,'email'):requestContact(r,'text').replace(/[^+\d]/g,'');
  if(!target||(method==='email'&&!validEmail(target))){feedback.textContent='No customer '+(method==='email'?'email':'phone number')+' is saved. Copy the draft instead.';return}
  const href=method==='email'
   ?'mailto:'+target+'?subject='+encodeURIComponent(subject.value)+'&body='+encodeURIComponent(body.value)
   :'sms:'+target+(/iPad|iPhone|iPod/i.test(navigator.userAgent)?'&body=':'?body=')+encodeURIComponent(body.value);
  feedback.textContent='Opening '+(method==='email'?'email':'messages')+'… If nothing opens, make sure your device has a default '+(method==='email'?'mail':'messaging')+' app.';
  const link=document.createElement('a');link.href=href;link.textContent='Open '+(method==='email'?'Email':'Messages')+' manually';link.style.display='inline-block';link.style.marginTop='8px';feedback.append(document.createElement('br'),link);
  link.click();
 });
}

function openRequest(id){
 const r=rows.find(x=>keyOf(x)===String(id));if(!r)return;
 markRead(keyOf(r));
 render();
 if(r._source==='portal'){openPortalRequest(r);return;}
 const services=normalizeServices(r.services);
 const colors=r.color_preferences||{};
 const socials=[
  ['Website',r.website_url],['Instagram',r.instagram_url],['Facebook',r.facebook_url],['TikTok',r.tiktok_url],['Yelp / Google',r.yelp_or_google_url]
 ].map(([k,v])=>[k,safeWeb(v)]).filter(([,v])=>v);
 const overlay=document.getElementById('requestOverlay'),drawer=document.getElementById('requestDrawer');
 drawer.innerHTML=`
  <div class="request-drawer-head">
    <div><span class="admin-kicker">WEBSITE REQUEST</span><h2>${esc(r.company_name||'Website Request')}</h2><p>${esc(fmtDate(r.created_at))}</p></div>
    <button type="button" class="request-close" aria-label="Close"><i data-lucide="x"></i></button>
  </div>
  <div class="request-drawer-body">
    <section class="request-detail-card">
      <h3>Contact</h3>
      <div class="request-detail-row"><span>Name</span><strong>${esc(r.contact_name||'')}</strong></div>
      <div class="request-detail-row"><span>Email</span><strong>${validEmail(r.email)?'<a href="mailto:'+esc(r.email)+'">'+esc(r.email)+'</a>':esc(r.email||'Not provided')}</strong></div>
      <div class="request-detail-row"><span>Phone</span><strong><a href="tel:${esc(String(r.phone||'').replace(/\D/g,''))}">${esc((window.SHPhone?.format||String)(r.phone))}</a></strong></div>
      <div class="request-detail-row"><span>Business type</span><strong>${esc(r.business_category||'')}</strong></div>
      <div class="request-detail-row"><span>Service area</span><strong>${esc(r.address_or_service_area||'')}</strong></div>
    </section>
    <section class="request-detail-card">
      <h3>Services</h3>
      <div class="request-service-tags">${services.length?services.map(s=>'<span>'+esc(s)+'</span>').join(''):'<small>No services listed.</small>'}</div>
    </section>
    <section class="request-detail-card">
      <h3>Color preferences</h3>
      ${colorRow('Primary',colors.primary)}
      ${colorRow('Secondary',colors.secondary)}
      ${colorRow('Accent',colors.accent)}
      <div class="request-detail-row"><span>Avoid</span><strong>${esc(colors.avoid||'None listed')}</strong></div>
    </section>
    <section class="request-detail-card">
      <h3>Links</h3>
      ${socials.length?socials.map(([label,url])=>'<div class="request-detail-row"><span>'+esc(label)+'</span><strong><a href="'+esc(url)+'" target="_blank" rel="noopener">Open link</a></strong></div>').join(''):'<small>No links supplied.</small>'}
    </section>
    <section class="request-detail-card">
      <h3>Other specifications</h3>
      <p class="request-notes">${esc(r.specifications_notes||'No additional notes.')}</p>
    </section>
    <section class="request-status-actions">
      <h3>Status</h3>
      <div>
        <button type="button" data-set-status="new" class="${r.status==='new'?'active':''}">New</button>
        <button type="button" data-set-status="in_progress" class="${r.status==='in_progress'?'active':''}">In Progress</button>
        <button type="button" data-set-status="completed" class="${r.status==='completed'?'active':''}">Completed</button>
      </div>
    </section>
  </div>`;
 overlay.hidden=false;document.body.style.overflow='hidden';window.lucide?.createIcons();
 if(!r.deleted_at)previewDelivery(r,drawer);
 const address=r.email||(r.preferred_contact_method==='email'?r.preferred_contact_value:'');if(!r.deleted_at)window.SHClientLinks?.mount(drawer,{type:'portal_service_requests',id:r.id});
 if(!r.deleted_at)window.SHClientLinks?.mount(drawer,{type:r._source==='portal'?'portal_service_requests':'website_requests',id:r.id});
 if(!r.deleted_at&&validEmail(address))window.SHContextEmail?.mount(drawer,{source:'manual',id:address,email:address,name:r.contact_name,company:r.company_name,phone:r.phone},'requests.html');
 drawer.querySelector('.request-close')?.addEventListener('click',closeDrawer);
 drawer.querySelectorAll('[data-set-status]').forEach(btn=>{btn.disabled=!!r.deleted_at;btn.addEventListener('click',()=>setStatus(keyOf(r),btn.dataset.setStatus))});
}
function openPortalRequest(r){
 const overlay=document.getElementById('requestOverlay'),drawer=document.getElementById('requestDrawer');
 drawer.innerHTML=`
 <div class="request-drawer-head"><div><span class="admin-kicker">CLIENT PORTAL · ${esc(String(r.request_type||'request').replaceAll('_',' ').toUpperCase())}</span><h2>${esc(r.company_name||'Customer request')}</h2><p>${esc(fmtDate(r.created_at))}</p></div><button type="button" class="request-close" aria-label="Close"><i data-lucide="x"></i></button></div>
 <div class="request-drawer-body">
 <section class="request-detail-card"><h3>${esc(r.title||'Request')}</h3><p class="request-notes">${esc(r.details||'No details supplied.')}</p></section>
 <section class="request-detail-card"><h3>Preferred contact</h3><div class="request-detail-row"><span>Method</span><strong>${esc(r.preferred_contact_method==='text'?'Text message':r.preferred_contact_method==='email'?'Email':'Not provided')}</strong></div><div class="request-detail-row"><span>Contact</span><strong>${esc(r.preferred_contact_value||'Not provided')}</strong></div></section>${r.deleted_at?'<section class="request-detail-card"><h3>In Trash</h3><p class="request-notes">This request is retained in Admin and hidden from the customer’s active requests. Restoring it may make it visible in the portal again.</p></section>':''}<section class="request-detail-card"><h3>Portal account</h3><div class="request-detail-row"><span>Account ID</span><strong>${esc(r.user_id)}</strong></div><p class="request-notes">Company name is self-reported until ownership is verified.</p></section>
 <section class="request-status-actions"><h3>Status</h3><div>
 ${['submitted','under_review','in_progress','completed','declined'].map(status=>`<button type="button" data-set-status="${status}" class="${r.status===status?'active':''}">${esc(statusLabel(status))}</button>`).join('')}
 </div></section></div>`;
 overlay.hidden=false;document.body.style.overflow='hidden';window.lucide?.createIcons();
 const address=r.email||(r.preferred_contact_method==='email'?r.preferred_contact_value:'');
 if(!r.deleted_at&&validEmail(address))window.SHContextEmail?.mount(drawer,{source:'manual',id:address,email:address,name:r.contact_name,company:r.company_name,phone:r.phone},'requests.html');
 drawer.querySelector('.request-close')?.addEventListener('click',closeDrawer);
 drawer.querySelectorAll('[data-set-status]').forEach(btn=>{btn.disabled=!!r.deleted_at;btn.addEventListener('click',()=>setStatus(keyOf(r),btn.dataset.setStatus))});
}
function closeDrawer(){document.getElementById('requestOverlay').hidden=true;document.body.style.overflow=''}
async function fetchTable(db,table){
 const out=[];for(let from=0;;from+=500){const {data,error}=await db.from(table).select('*').order('created_at',{ascending:false}).order('id',{ascending:true}).range(from,from+499);if(error)throw Error(error.message);if(!Array.isArray(data))throw Error('Invalid request response');out.push(...data);if(data.length<500)return out}
}
async function reload(){
 const db=root.steadyHandsCRMClient;if(!db)throw Error('Admin database connection unavailable');
 const [web,portal]=await Promise.all([fetchTable(db,'website_requests'),fetchTable(db,'portal_service_requests')]);
 rows=[...web.map(r=>({...r,_source:'website'})),...portal.map(r=>({...r,_source:'portal'}))];ready=true;const known=new Set(rows.map(keyOf));for(const id of sel.selected)if(!known.has(id))sel.selected.delete(id);sync()
}
async function load(){if(busy)return;busy=true;error='';message='Loading requests…';render();try{await reload();message=''}catch(e){rows=[];ready=false;error=e.message;sel.clear()}finally{busy=false;render()}}
async function mutate(ids,action,status=''){
 if(busy||!ready)return;
 const targets=rows.filter(r=>ids.includes(keyOf(r))&&(action==='restore'?!!r.deleted_at:!r.deleted_at));
 if(!targets.length)return;
 const n=targets.length,subject=n===1?'this request':n+' requests';
 const prompt=action==='trash'?'Move '+subject+' to Trash? Requests can be restored.':action==='restore'?'Restore '+subject+'? Restored portal requests may be visible to customers again.':status==='closed'||status==='cancelled'||status==='declined'?'Close '+subject+' as cancelled / declined?':null;
 if(prompt&&!root.confirm(prompt))return;
 busy=true;error='';message='Updating '+subject+'…';render();let count=0;let problem='';
 try{
  const db=root.steadyHandsCRMClient,now=new Date().toISOString();
  for(const src of ['website','portal']){
   const group=targets.filter(r=>r._source===src);if(!group.length)continue;
   let patch=action==='trash'?{deleted_at:now}:action==='restore'?{deleted_at:null}:{status:targetStatus(group[0],status)||status};
   if(action==='status'&&!(['website','portal'].includes(src)&& (src==='website'?['new','in_progress','completed','cancelled']:['submitted','under_review','in_progress','completed','declined']).includes(patch.status)))throw Error('Invalid request status');
   if(src==='website')patch.updated_at=now;
   for(let i=0;i<group.length;i+=100){const chunk=group.slice(i,i+100);let q=db.from(src==='website'?'website_requests':'portal_service_requests').update(patch).in('id',chunk.map(r=>r.id));q=action==='restore'?q.not('deleted_at','is',null):q.is('deleted_at',null);const {data,error}=await q.select('id');if(error)throw Error(error.message);const returned=new Set((data||[]).map(r=>String(r.id)));const changed=chunk.filter(r=>returned.has(String(r.id))).length;count+=changed;if(changed!==chunk.length)throw Error('Some requests changed or could not be updated. Refresh and retry.')}
  }
 }catch(e){problem=e.message}
 try{await reload()}catch(e){rows=[];ready=false;problem+=(problem?' · ':'')+'Unable to refresh: '+e.message}
 if(count){root.SHNotifyAlerts?.();closeDrawer()}
 sel.clear();busy=false;error=problem?count+' of '+n+' updated. '+problem:'';message=problem?'':count+' request'+(count===1?'':'s')+(action==='trash'?' moved to Trash.':action==='restore'?' restored.':' updated.');render();
}
async function setStatus(id,status){const r=rows.find(x=>keyOf(x)===String(id));if(!r||r.deleted_at)return;await mutate([id],'status',status)}
$('requestPeriod').innerHTML=root.SHOpsPeriod.options();
for(const [k,id] of Object.entries(fields))$(id).addEventListener(k==='search'?'input':'change',()=>{f[k]=$(id).value;change()});
doc.querySelectorAll('[data-request-filter]').forEach(b=>b.onclick=()=>switchTab(b.dataset.requestFilter));
$('requestSummary').onclick=e=>{const b=e.target.closest('[data-metric]');if(b)switchTab(b.dataset.metric)};
$('requestReset').onclick=()=>{f={...defaults};change()};$('requestRefresh').onclick=load;
$('requestPrev').onclick=()=>{page--;render()};$('requestNext').onclick=()=>{page++;render()};
$('requestPageCheck').onchange=e=>{sel.setPage(visible().map(keyOf),e.target.checked);selection()};
$('requestSelectAll').onclick=()=>{sel.setPage(filtered().map(keyOf));selection()};$('requestClear').onclick=()=>{sel.clear();selection()};
$('requestApplyStatus').onclick=()=>mutate([...sel.selected],'status',$('requestBulkStatus').value);
$('requestBulkTrash').onclick=()=>mutate([...sel.selected],'trash');$('requestBulkRestore').onclick=()=>mutate([...sel.selected],'restore');
$('requestList').addEventListener('click',e=>{const b=e.target.closest('button');if(b){
 if(b.dataset.view)openRequest(b.dataset.view);else if(b.dataset.message){const r=rows.find(x=>keyOf(x)===b.dataset.message);if(r?._source==='portal')openRequest(b.dataset.message);else requestActions(b.dataset.message)}
 else if(b.dataset.trash)mutate([b.dataset.trash],'trash');else if(b.dataset.restore)mutate([b.dataset.restore],'restore');return}
 const tr=e.target.closest('tr[data-key]');if(tr&&!busy&&ready){sel.click(tr.dataset.key,filtered().map(keyOf),e);selection()}
});
$('requestOverlay').addEventListener('click',e=>{if(e.target.id==='requestOverlay')closeDrawer()});
doc.addEventListener('keydown',e=>{if(!$('requestOverlay').hidden){if(e.key==='Escape')closeDrawer();return}if(ready&&!busy&&sel.key(e,visible().map(keyOf)))selection()});
async function start(){if(actor)return;actor=root.steadyHandsAdminSession?.user?.id;if(!actor)return;loadPrefs();const target=new URLSearchParams(location.search).get('record');if(target)f={...defaults};await load();if(target&&ready){const r=rows.find(x=>keyOf(x)===target);if(r){f.tab=r.deleted_at?'deleted':'all';sync();render();openRequest(target)}else{$('requestNotice').textContent='The requested record no longer exists or is not accessible.'}}}
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
