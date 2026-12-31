/* Steady Hands Admin communications. Mailbox credentials never enter this workspace. */
(()=>{
'use strict';
const presets=window.SHCommunicationsPresets;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normal=value=>String(value??'').trim().toLowerCase();
const address=s=>/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s);
const addresses=p=>[...new Set([p.email,...(p.emails||[])].map(normal).filter(address))];
const personKey=p=>p.source+':'+p.id;
const label=s=>s.replaceAll('_',' ').replace(/^./,x=>x.toUpperCase());
const stamp=d=>d?new Date(d).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'—';
const iso=v=>v?new Date(v).toISOString():null;
const local=d=>d?new Date(+new Date(d)-new Date(d).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
const key=t=>t.preset_key?t.preset_key+':'+(t.language||'en'):t.id;
const auth=t=>normal(t?.category)==='authentication';
const marketing=t=>normal(t?.category)==='marketing';
const restricted=t=>auth(t)||marketing(t);
const library=rows=>Array.from(new Map([...presets.templates,...rows].map(x=>[key(x),x])).values());
const defaultFooter=lang=>lang==='es'?'Steady Hands LLC\n¿Necesitas ayuda? support@steadyhandsop.com\nhttps://steadyhandsop.com':'Steady Hands LLC\nNeed help? Contact support@steadyhandsop.com\nhttps://steadyhandsop.com';
const tokens=t=>[...new Set([t.subject,t.body,t.button_label,t.button_url,t.footer].flatMap(s=>[...String(s||'').matchAll(/\{\{\s*(\w{1,64})\s*\}\}/g)].map(m=>m[1])))];
const emojiChoices=['😁','✅','😄','😊','🔥','💸','🩵','💙','💯','👋','🙂','🙌','🎉','✨','👍','🙏','💼','📅','⭐','❤️','🚀','🤝','🎁','💡','📌','📣','🎊','🥳','😎','💪','✉️'];
const optionalField=k=>k==='emoji';
const emojiValue=v=>String(v??'').trim().toLowerCase()==='none'?'':String(v??'').trim().slice(0,64);
const reviewURL='https://g.page/r/CYNTfdjhAocZEBM/review';
const fill=(v,vars={})=>String(v||'').replace(/\{\{\s*(\w+)\s*\}\}/g,(raw,k)=>optionalField(k)?emojiValue(vars[k]):Object.hasOwn(vars,k)&&vars[k]?vars[k]:raw);
function secure(v){
 try{const u=new URL(v);return /^https:\/\//i.test(v)&&!u.username&&!u.password&&!/[\s"<>\\]/.test(v)}catch{return false}
}
function format(v){
 // Escape every fragment independently. A link cannot introduce markup or load remote images.
 return String(v||'').split(/(\[[^\]\n]+\]\(https:\/\/[^\s)]+\))/gi).map(part=>{
  const m=part.match(/^\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)$/i);
  if(m&&secure(m[2]))return `<a href="${esc(m[2])}" target="_blank" rel="noopener noreferrer">${esc(m[1])}</a>`;
  return esc(part).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\*([^*\n]+)\*/g,'<em>$1</em>').replace(/\r?\n/g,'<br>');
 }).join('');
}
const greetingDefault=lang=>lang==='es'?'Hola':'Hi';
const nameKeys=['first_name','full_name','name','recipient_name','client_name','customer_name','contact_name'];
const nameFallback=lang=>lang==='es'?'amigo/a':'there';
function editableTemplate(t={}){
 const result={...t,field_defaults:{...t.field_defaults},footer:t.footer??defaultFooter(t.language)};
 if(!auth(t)&&!tokens(result).includes('greeting')){
  // Normalize only common opening salutations; retain custom text and punctuation elsewhere.
  const match=String(t.body||'').match(/^(Hi|Hello|Good morning|Good afternoon|Good evening|Hola|Buenos días|Buenas tardes|Buenas noches)(,?\s+\{\{\s*(?:first_name|full_name)\s*\}\})/i);
  if(match){result.field_defaults.greeting=match[1];result.body=t.body.replace(match[0],'{{greeting}}'+match[2]);}
  else if(t.preset_key){const standalone=String(t.body||'').match(/^(Hi|Hello|Hola),\s*\n/i);if(standalone){result.field_defaults.greeting=standalone[1];result.body=t.body.replace(standalone[0],(t.language==='es'?'{{greeting}}, {{first_name}}:':'{{greeting}} {{first_name}},')+'\n');}}
 }
 return result;
}
function completeVars(vars={},lang='en',defaults={}){
 const values={...defaults};
 for(const [k,v] of Object.entries(vars))if(optionalField(k)||String(v??'').trim())values[k]=optionalField(k)?emojiValue(v):v;
 values.emoji=emojiValue(values.emoji);
 values.greeting=values.greeting||greetingDefault(lang);
 for(const k of nameKeys)if(!String(values[k]||'').trim()||String(values[k]).includes('@'))values[k]=nameFallback(lang);
 return values;
}
const forPreview=(v,vars)=>fill(v,vars).replace(/\{\{\s*(\w+)\s*\}\}/g,(_,k)=>'['+label(k)+' needed]');
function footerHtml(v){
 return String(v||'').split(/(https:\/\/[^\s<>]+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,})/g).map(part=>{
  if(secure(part))return '<a href="'+esc(part)+'" target="_blank" rel="noopener noreferrer">'+esc(part)+'</a>';
  if(address(part))return '<a href="mailto:'+esc(part)+'">'+esc(part)+'</a>';
  return format(part);
 }).join('');
}
function preview(t,vars={},newsletter=marketing(t)){
 t=editableTemplate(t);vars=completeVars(vars,t.language,t.field_defaults);
 const url=fill(t.button_url,vars),btn=esc(forPreview(t.button_label,vars));
 const link=btn?(secure(url)?`<a class="sc-cta" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${btn}</a>`:`<span class="sc-cta">${btn}</span><small>${esc(forPreview(url,vars)||'Add a secure link')}</small>`):'';
 const reviewQR=url===reviewURL&&btn?`<div class="sc-review-code"><a href="${reviewURL}" target="_blank" rel="noopener noreferrer"><img src="assets/google-review-qr.png" alt="${t.language==='es'?'Código QR para dejar una reseña en Google':'Scan to leave a Google review'}" width="132" height="132"></a><small>${t.language==='es'?'Escanea para dejar una reseña':'Scan to leave a review'}</small></div>`:'';
 const unsubscribe=newsletter?`<span class="sc-unsubscribe">${t.language==='es'?'Cancelar suscripción':'Unsubscribe'}</span>`:'';
 return `<div class="sc-paper"><article class="sc-letter" lang="${t.language==='es'?'es':'en'}"><div class="sc-brand"><img class="sc-logo" src="assets/logo.png" alt=""><img src="assets/wordmark.png" alt="Steady Hands Operations"></div><h3>${esc(forPreview(t.subject,vars))||'Your subject'}</h3>${format(forPreview(t.body,vars))}${link}${reviewQR}<footer class="sc-letter-footer">${footerHtml(forPreview(t.footer,vars))}${unsubscribe}</footer></article></div>`;
}
function personVars(p,mailbox,extras={},lang='en',defaults={}){
 const name=String(p.name||'').trim(), valid=name&&!name.includes('@'),first=valid?name.split(/\s+/)[0]:'';
 return completeVars({first_name:first,full_name:valid?name:'',name:valid?name:'',recipient_name:valid?name:'',client_name:valid?name:'',customer_name:valid?name:'',contact_name:valid?name:'',email:p.email,recipient_email:p.email,company_name:p.company||'',phone:p.phone||'',domain:p.domain||'',website_url:p.website||'',preview_url:p.preview_url||'',mailbox_email:mailbox,...extras},lang,defaults);
}
function dedup(list){
 const result=new Map();
 for(const item of list){const email=normal(item.email);if(address(email)&&!result.has(email))result.set(email,{...item,email});}
 return [...result.values()];
}
function chunkSize(t,attachments,recipients){
 const size=s=>new TextEncoder().encode(JSON.stringify(s)).length;
 const perCopy=size(attachments)+2048+Math.max(...recipients.map(r=>size([t.subject,t.body,t.button_label,t.button_url,t.footer].map(v=>fill(v,r.variables)))));
 return Math.min(500,Math.max(1,Math.floor(24*1024*1024/perCopy)));
}
// Task-oriented catalog metadata never changes the real email subject or template ID.
const catalogGroups={
 'Clients & onboarding':['Welcome & access','briefcase-business'],
 'Sales & consultations':['Sales & leads','handshake'],
 'Website development':['Websites & projects','code-xml'],
 'Payments & billing':['Payments & billing','credit-card'],
 'Domains, hosting & email':['Domains, hosting & email','globe'],
 'Appointments & services':['Appointments & services','calendar-days'],
 'Check-ins & reviews':['Check-ins & reviews','message-circle-heart'],
 'Support':['Support & requests','life-buoy'],
 'Sales associates & team':['Team & training','users'],
 'Marketing':['Newsletters & promotions','newspaper'],
 'Auto replies':['Automatic replies','reply'],
 'Welcome letters':['Welcome letters','mail-open'],
 'Authentication':['Account & security','shield-check']
};
const taskGroups=[
 ['Clients & onboarding','Getting started','welcome:Welcome new client|request:Request received|info:Request client information|checklist:Getting started checklist|portal-invite:Client portal invitation'],
 ['Clients & onboarding','Decisions & agreements','approved:Approve request|declined:Decline request|agreement:Send agreement|agreement-reminder:Agreement reminder|signed:Agreement signed'],
 ['Clients & onboarding','Scheduling','dates:Choose consultation date|alternative:Offer another time'],
 ['Sales & consultations','Lead contact','intro:Introduce Steady Hands|after-call:Follow up after a call|missed-call:Follow up missed call|service-info:Send service information|interested:Check interest|consult:Schedule consultation'],
 ['Sales & consultations','Pricing & proposals','proposal:Send proposal|pricing:Send pricing options|estimate:Send estimate|estimate-reminder:Estimate follow-up'],
 ['Website development','Project progress','started:Project started|update:Project progress update|preview:Website ready for review|approval:Request website approval|revision:Revisions received|revision-info:Clarify website feedback|revision-progress:Revision progress update|revision-done:Revisions ready|site-approved:Website approved|site-launch:Schedule launch|live:Website live|handoff:Website handoff'],
 ['Website development','Maintenance & issues','maintenance:Maintenance notice|maintenance-done:Maintenance complete|outage:Website issue|restored:Website restored'],
 ['Payments & billing','Invoices & payments','payment:Send payment link|invoice:Send invoice|payment-reminder:Payment reminder|paid:Payment received|failed-payment:Payment failed|overdue:Overdue payment|final-reminder:Final payment reminder|refund:Refund initiated|refund-done:Refund completed'],
 ['Payments & billing','Subscriptions','subscription:Subscription activated|subscription-failed:Subscription issue|subscription-cancel:Subscription cancelled|subscription-renew:Subscription renewed|payment-method:Update payment method'],
 ['Domains, hosting & email','Domains & hosting','domain-purchased:Domain purchased|domain-connected:Domain connected|domain-expired:Domain expired|domain-renewed:Domain renewed|hosting:Hosting renewal|ssl:SSL renewal'],
 ['Domains, hosting & email','Email & integrations','mail-setup:Mailbox ready|mail-invite:Mailbox invitation|integration:Authorize integration|disconnected:Integration disconnected'],
 ['Appointments & services','Bookings','booking:Booking request received|confirmation:Confirm appointment|change-request:Rescheduling request|updated:Appointment updated|cancellation-request:Cancellation request|cancelled:Appointment cancelled|missed:Missed appointment'],
 ['Appointments & services','Reminders & completion','reminder-30:30-day reminder|reminder-14:14-day reminder|checkin:Project kickoff|presentation:Consultation tomorrow|appointment-1:One-hour reminder|checkout:Project handoff tomorrow|expired:Service ending|thanks:Thank customer|review:Request customer feedback'],
 ['Check-ins & reviews','Client check-ins','client-checkin:General check-in|project-checkin:Project check-in|website-checkin:Website check-in|after-service-checkin:Post-service check-in|monthly-checkin:Monthly check-in|reconnect-checkin:Reconnect with client'],
 ['Check-ins & reviews','Reviews & appreciation','google-review:Send Google review request'],
 ['Support','Receive & investigate','ticket:Support request received|assigned:Ticket under review|ticket-info:Request ticket information|ticket-update:Ticket progress update'],
 ['Support','Resolve & follow up','resolved:Ticket resolved|closed:Ticket closed|reopened:Ticket reopened|survey:Support feedback'],
 ['Sales associates & team','Recruitment & onboarding','application:Application received|accepted:Application approved|not-selected:Application declined|interview:Interview invitation|team-welcome:Welcome associate|onboard:Complete onboarding|setup-reminder:Complete Outreach account setup|team-sign:Send work agreement'],
 ['Sales associates & team','Training & work','training:New training|training-reminder:Training reminder|training-done:Training completed|number:Calling number assigned|leads:Lead assignment|task:Task assignment|performance:Performance update|commission:Commission ready|payout:Payout processed|access:Access changed'],
 ['Marketing','Campaigns','newsletter:Newsletter welcome|monthly:Monthly newsletter|announcement:New service announcement|promo:Special offer|holiday:Holiday promotion|tips:Website tips|referral:Referral request|appreciation:Customer appreciation|returning:Returning client offer|feedback:Newsletter feedback'],
 ['Auto replies','General replies','ack:General acknowledgment|after-hours:Outside business hours|away:Out of office|holiday-reply:Holiday closure'],
 ['Auto replies','Topic based replies','website-reply:Website inquiry|billing-reply:Billing inquiry|support-reply:Support inquiry|client-reply:Client inquiry|new-customer:New customer inquiry|careers:Career inquiry|changes:Revision request|booking-reply:Booking inquiry|urgent:Urgent website report'],
 ['Welcome letters','Service welcome letters','packet:Project welcome packet|welcome-development:Website development welcome|welcome-redesign:Website redesign welcome|welcome-hosting:Managed hosting welcome|welcome-email:Business email welcome|welcome-brand:Branding welcome|welcome-booking:Online booking welcome|welcome-domain:Domain setup welcome'],
 ['Authentication','Account messages','verify:Verify email|sign-in:Sign-in code|invite:Account invitation|reset:Password reset|email-change:Email change|security:Security notification']
];
const taskMeta=new Map(taskGroups.flatMap(([cat,section,entries])=>entries.split('|').map(row=>{const [id,name]=row.split(':');return [cat+':'+id,{name,section}]})));
const familyKey=t=>t.preset_key?'preset:'+t.preset_key:'custom:'+t.id;
function metadata(t){
 const m=taskMeta.get(t.category+':'+t.preset_key);
 const original=presets.templates.find(x=>key(x)===key(t));
 return {name:(t.id&&original&&t.name!==original.name?t.name:m?.name)||t.name||t.subject,section:m?.section||'Other templates',category:catalogGroups[t.category]?.[0]||t.category,icon:catalogGroups[t.category]?.[1]||'mail'};
}
const defaultPrefs=()=>({favorites:[],recent:[],folders:[],placements:{},tags:{},order:[],views:{}});
const familyId=k=>/^(preset|custom):[a-zA-Z0-9_-]{1,100}$/.test(k);
const uniqueList=(a,max,valid)=>Array.isArray(a)?[...new Set(a.filter(x=>typeof x==='string'&&valid(x)))].slice(0,max):[];
function organization(v={}){
 const placements=Object.create(null),tags=Object.create(null);
 for(const [k,x] of Object.entries(v.placements||{}).slice(0,600))if(familyId(k)&&typeof x==='string'&&x.length<=65)placements[k]=x;
 for(const [k,x] of Object.entries(v.tags||{}).slice(0,600))if(familyId(k))tags[k]=uniqueList(x,8,t=>t.length>0&&t.length<=32);
 return {favorites:uniqueList(v.favorites,600,familyId),recent:uniqueList(v.recent,30,familyId),folders:uniqueList(v.folders,100,x=>!!x&&x.length<=65),placements,tags,order:uniqueList(v.order,600,familyId)};
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Three-way merge: changes on this device win for the edited entry, while independent changes on other devices are retained.
function mergeOrganization(base,local,remote){
 base=organization(base);local=organization(local);remote=organization(remote);
 const merged={...remote};
 for(const k of ['favorites','folders']){
  const removed=new Set(base[k].filter(x=>!local[k].includes(x)));
  merged[k]=[...new Set([...remote[k].filter(x=>!removed.has(x)),...local[k].filter(x=>!base[k].includes(x))])];
 }
 for(const k of ['placements','tags']){
  const next={...remote[k]};
  for(const id of new Set([...Object.keys(base[k]),...Object.keys(local[k])]))if(!same(local[k][id],base[k][id])){
   if(Object.hasOwn(local[k],id))next[id]=local[k][id];else delete next[id];
  }
  merged[k]=next;
 }
 if(!same(base.recent,local.recent))merged.recent=[...new Set([...local.recent,...remote.recent])].slice(0,30);
 if(!same(base.order,local.order))merged.order=[...new Set([...local.order,...remote.order.filter(id=>!base.order.includes(id))])];
 return organization(merged);
}

function families(rows,language='en',archive=false){
 const map=new Map();
 for(const t of rows){if(Boolean(t.archived)!==archive)continue;const k=familyKey(t);if(!map.has(k))map.set(k,[]);map.get(k).push(t)}
 return [...map].map(([id,variants])=>({id,variants,t:variants.find(t=>(t.language||'en')===language)||variants.find(t=>t.language==='en')||variants[0]}));
}
// Use a single English menu entry per template family. Keep each actual
// language record (and its database ID) for preview, edits and delivery.
const variantLanguage=t=>t?.language||'en';
const languageName=lang=>lang==='es'?'Spanish':'English';
const englishTemplate=f=>f?.variants.find(t=>variantLanguage(t)==='en')||(f?.t?.preset_key?presets.templates.find(t=>t.preset_key===f.t.preset_key&&variantLanguage(t)==='en'):null)||f?.t;
const familyTitle=f=>englishTemplate(f)?.name||englishTemplate(f)?.subject||'Untitled template';
const inLanguage=(f,language)=>f?.variants.find(t=>variantLanguage(t)===language);
const chooseLanguage=(f,language='en')=>inLanguage(f,language)||inLanguage(f,'en')||f?.variants[0]||null;
const languageOptions=f=>f?[...new Set(f.variants.map(variantLanguage))].sort().map(v=>[v,languageName(v)]):[['en','English'],['es','Spanish']];
const languageMenus=rows=>families(rows,'en').map(f=>({...f,title:familyTitle(f)}));
const familyOptions=(groups,first)=>[[ '',first],...groups.map(f=>[f.id,f.title])];
function ranked(variant,term,tags=[]){
 const words=normal(term).split(/\s+/).filter(Boolean);
 if(!words.length)return 0;
 const m=metadata(variant.t),primary=normal([m.name,variant.t.preset_key,m.category,m.section,...tags,...variant.variants.flatMap(t=>[t.name,t.subject])].join(' '));
 const body=normal(variant.variants.map(t=>t.body).join(' '));
 if(!words.every(w=>primary.includes(w)||body.includes(w)))return -1;
 return words.reduce((n,w)=>n+(primary.includes(w)?10:1),0)+(normal(m.name)===normal(term)?100:normal(m.name).includes(normal(term))?30:0);
}
if(!window.document)return;
const $=id=>document.getElementById(id);
const page=document.documentElement.dataset.adminPage;
const isNews=page==='newsletters',isWelcome=page==='welcome-letters',isRules=page==='email-automations',isSettings=page==='email-settings';
const params=new URLSearchParams(location.search);
const dialog=$('scDialog'),view=$('scView'),tabs=$('scTabs'),actions=$('scActions');
const I=icon=>`<i data-lucide="${icon}" aria-hidden="true"></i>`;
const icons=()=>window.lucide?.createIcons();
const B=(action,icon,title,cls='',value='',extra='')=>`<button type="button" data-sc="${action}" data-value="${esc(value)}" class="${cls}" ${extra}>${I(icon)}${esc(title)}</button>`;
const A=(href,icon,title,cls='')=>`<a href="${esc(href)}" class="sc-btn ${cls}">${I(icon)}${esc(title)}</a>`;
const badge=(s,kind='')=>`<span class="sc-badge ${kind}">${esc(s)}</span>`;
const opt=(list,value)=>list.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(l)}</option>`).join('');
const input=(title,name,value='',type='text',attrs='')=>`<label class="sc-label">${esc(title)}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const select=(title,name,options,value,attrs='')=>`<label class="sc-label">${esc(title)}<select name="${name}" ${attrs}>${opt(options,value)}</select></label>`;
const check=(title,name,on=false,attrs='')=>`<label class="sc-line"><input type="checkbox" name="${name}" ${on?'checked':''} ${attrs}>${esc(title)}</label>`;
const search=(id,placeholder,q='')=>`<label class="sc-search">${I('search')}<input id="${id}" type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" value="${esc(q)}" maxlength="100"></label>`;
const empty=(s,icon='inbox')=>`<div class="sc-empty">${I(icon)}${esc(s)}</div>`;
const help=s=>`<p class="sc-help">${esc(s)}</p>`;
const head=(title,tools='')=>`<div class="sc-head"><h2>${esc(title)}</h2><div class="sc-line">${tools}</div></div>`;
const row=(icon,title,sub,buttons,extra='',classes='')=>`<div class="sc-row ${classes}"><span class="sc-symbol">${I(icon)}</span><div class="sc-grow"><strong>${esc(title)}</strong><small>${esc(sub)}</small>${extra}</div><div class="sc-line">${buttons}</div></div>`;
const langs=[['en','English'],['es','Español']];
const statusTabs=[['attention','bell','Needs attention'],['all','list','All messages'],['draft','file-pen-line','Drafts'],['review','list-checks','Review'],['queued','clock','Queued'],['scheduled','calendar-clock','Scheduled'],['sent','send','Sent'],['failed','circle-alert','Failed'],['uncertain','circle-help','Unconfirmed'],['cancelled','ban','Cancelled']];
const sections=isNews?[['subscribers','users','Subscribers'],['templates','files','Templates'],...statusTabs]:isWelcome?[]:isRules?[['saved','workflow','My rules'],['events','zap','Business presets'],['incoming','reply','Auto replies'],['attention','bell','Needs attention'],['all','history','Delivery history']]:isSettings?[]:[['templates','files','Templates'],...statusTabs];
const mailboxes=()=>state.mailboxes.filter(m=>m.active).map(m=>[m.email,(m.display_name?m.display_name+' · ':'')+m.email]);
let tab=sections.find(x=>x[0]===params.get('tab'))?.[0]||(isRules?'events':sections[0]?.[0])||'templates';
let prefRevision=0,prefBase=organization(),syncReady=false,syncing=false,syncError=false,pulling=false;
let prefs=defaultPrefs(),prefsLoaded=false,libraryMode='all',previewTab='preview',libraryPage=0,dragged='';
let state={templates:[],rules:[],jobs:[],mailboxes:[]},templates=[],selected='',lang=params.get('lang')==='es'?'es':'en',category='',term='',offset=0,query='',period='all',from='',to='',subscriberStatus='all',subscribers=[],busy=false,request=0,submit=null,localClick=null,dirty=false,pendingDeepLink=true;
const subSelection=window.SHSelection.create();
const template=id=>templates.find(t=>key(t)===id||t.id===id);
const mailboxOptions=(title='From',email)=>select(title,'mailbox_email',mailboxes(),email,'required');
const senderReady=()=>{if(!mailboxes().length)throw Error('Add an active mailbox in Email Settings first.')};
function notice(message='',bad=false){
 const target=dialog.open?$('scError'):$('scNotice');target.classList.toggle('sc-danger',bad);
 target.textContent=message;
 if(bad&&dialog.open)target.scrollIntoView({block:'nearest'});
}
async function call(action,body={},service='sh-email-control'){
 const client=window.steadyHandsCRMClient;
 const {data:sessionData,error:sessionError}=await client.auth.getSession();
 const session=sessionData?.session;
 if(sessionError||!session?.access_token||!session.user?.id||session.user.id!==window.steadyHandsAdminSession?.user?.id)
  throw Error('Your sign-in changed. Reload the page before continuing.');
 const {data,error}=await client.functions.invoke(service,{body:{...body,action},headers:{Authorization:'Bearer '+session.access_token}});
 if(error||data?.error){
  let msg;try{msg=(await error.context.json()).error}catch{}
  throw Error(msg||data?.error||error?.message||'Unable to complete the request.');
 }
 if(!data)throw Error('Empty response from the server.');
 return data;
}
const directory=(action,body)=>call(action,body,'admin-client-directory');
let jobAttachmentURLs=[];
function releaseJobAttachmentURLs(){
 for(const url of jobAttachmentURLs)URL.revokeObjectURL(url);
 jobAttachmentURLs=[];
}
function modal(title,html,footer,save,wide=false,onClick=null){
 releaseJobAttachmentURLs();
 dirty=false;submit=save;localClick=onClick;
 dialog.classList.toggle('sc-wide',wide);
 dialog.innerHTML=`<div class="sc-head"><h2 id="scHeading">${esc(title)}</h2>${B('close','x','','sc-icon','','aria-label="Close"')}</div>
 <form id="scForm"><div class="sc-scroll sc-pad"><div id="scError" role="alert"></div><div class="sc-stack">${html}</div></div>
 <div class="sc-foot">${footer}</div></form>`;
 const form=$('scForm');
 form.oninput=()=>dirty=true;
 form.onsubmit=e=>{e.preventDefault();if(submit)run(()=>submit(Object.fromEntries(new FormData(form)),form))};
 if(!dialog.open)dialog.showModal();
 icons();
 return form;
}
const saveFoot=(text='Save changes',icon='save',back=B('close','x','Cancel'))=>`${back}<button class="sc-primary" type="submit">${I(icon)}${esc(text)}</button>`;
function close(){
 if(busy||dirty&&!confirm('Discard your unsaved changes?'))return;
 dialog.close();
}
dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
dialog.addEventListener('close',()=>{if(!dialog.open){releaseJobAttachmentURLs();dialog.innerHTML='';localClick=submit=null;dirty=false}});
async function run(fn){
 if(busy)return;
 busy=true;const form=$('scForm');
 try{if(form)form.inert=true;await fn()}
 catch(e){notice(e.message||String(e),true)}
 finally{if(form)form.inert=false;busy=false}
}
async function done(message){
 dialog.close();window.SHNotifyAlerts?.();await refresh(message);
}
function pager(total,skip,more,prefix='',count=100){
 return `<div class="sc-foot"><span class="sc-count">${total===0||!count?'No results':`${skip+1}–${Math.min(skip+100,total??skip+count)}${total!=null?' of '+total:''}`}</span><div class="sc-line">${B(prefix+'prev','chevron-left','Previous','sc-small','',skip?'':'disabled')}${B(prefix+'next','chevron-right','Next','sc-small','',more?'':'disabled')}</div></div>`;
}
function shell(){
 const compose=B('compose','plus',isNews?'Create newsletter':'Create message','sc-primary');
 actions.innerHTML=(isSettings?B('newMailbox','plus','Add mailbox','sc-primary'):isRules?B('newRule','plus','New automation','sc-primary'):isNews?B('import','user-plus','Add subscribers')+compose:compose);
 tabs.innerHTML=sections.map(([v,i,l])=>B('tab',i,l,'',v,v===tab?'aria-current="page"':'')).join('');
 const active=tabs.querySelector('[aria-current]');
 if(active&&(active.offsetLeft-tabs.offsetLeft+active.offsetWidth>tabs.scrollLeft+tabs.clientWidth||active.offsetLeft-tabs.offsetLeft<tabs.scrollLeft))tabs.scrollLeft=active.offsetLeft-tabs.offsetLeft-10;
}
async function refresh(message=''){
 const n=++request;
 const dates=window.SHOpsPeriod.range(period,new Date(),from,to);
 if(!dates)throw Error('Choose a valid date range.');
 notice('Loading…');
 let result=await call('state',{status:tab,offset,limit:100,query,from:dates.start?.toISOString(),to:dates.end?new Date(+dates.end-1).toISOString():null,newsletter:isNews,automated:isRules});
 const deepJob=pendingDeepLink&&tab==='attention'?params.get('job'):null;
 if(deepJob){while(result.isAdmin&&!result.jobs?.some(j=>j.id===deepJob)&&offset+100<result.total){offset+=100;result=await call('state',{status:tab,offset,limit:100,query,newsletter:isNews,automated:isRules});if(n!==request)return}}
 if(n!==request)return;
 if(!result.isAdmin)throw Error('Email administrator access is required.');
 state=result;templates=library(state.templates);
 if(!prefsLoaded){
  prefsLoaded=true;
  try{const stored=JSON.parse(window.localStorage?.getItem('sh.template.library.v1:'+window.steadyHandsAdminSession.user.id)||'{}');prefs={...defaultPrefs(),...stored,...organization(stored)};const sync=JSON.parse(window.localStorage?.getItem(prefSyncKey())||'{}');prefBase=organization(sync.base);prefRevision=Number(sync.revision)||0;
   const v=prefs.views[page]||{};category=v.category||'';libraryMode=v.mode||'all';term=String(v.term||'').slice(0,100);
  }catch{prefs=defaultPrefs()}
 }
 shell();
 if(isSettings)settings();
 else if(isRules&&!['all','attention'].includes(tab))rules();
 else if(tab==='templates'){libraryView();if(!syncReady&&!syncing)void pullPrefs();}
 else if(tab==='subscribers'){
  const data=await call('subscribers',{status:subscriberStatus,query,offset,limit:100});
  if(n!==request)return;
  subscribers=data.items;subscriberView(data.total);
 }else jobs();
 notice(message);icons();
 if(pendingDeepLink){
  pendingDeepLink=false;
  if(deepJob){const job=state.jobs.find(j=>j.id===deepJob);if(job)inspect(job);else notice('The requested message is no longer in the attention queue.');}
  const deep=params.get('template'),t=deep&&(template(deep)||template(deep+':'+lang));
  if(params.has('compose')){
   if(deep&&(!t||t.archived||auth(t)))throw Error('That template is unavailable for sending.');
   const handoff=params.get('compose')==='directory';
   const records=handoff?JSON.parse(sessionStorage.getItem('sh.composeRecipients')||'[]'):[];
   await compose(t||null,records);
   if(handoff)sessionStorage.removeItem('sh.composeRecipients');
  }
 }
}


const categoryIcons={'Clients & onboarding':'briefcase-business','Sales & consultations':'handshake','Website development':'code-xml','Payments & billing':'credit-card','Domains, hosting & email':'globe','Appointments & services':'calendar-days','Check-ins & reviews':'message-circle-heart','Support':'life-buoy','Sales associates & team':'users','Marketing':'megaphone','Auto replies':'reply','Authentication':'shield-check','Welcome letters':'mail-open'};
const available=t=>(!isWelcome||t.category==='Welcome letters')&&(!isNews||marketing(t));
const categories=()=>[...new Set(templates.filter(available).map(t=>t.category))].sort().map(x=>[x,x]);
const prefKey=()=> 'sh.template.library.v1:'+window.steadyHandsAdminSession.user.id;
const prefSyncKey=()=>prefKey()+':sync';
function persistPrefs(){
 try{window.localStorage?.setItem(prefKey(),JSON.stringify(prefs));window.localStorage?.setItem(prefSyncKey(),JSON.stringify({base:prefBase,revision:prefRevision}))}catch{}
}
function syncIndicator(){
 const el=$('scSyncStatus');if(!el)return;
 el.innerHTML=syncError?B('syncLibrary','cloud-off','Sync unavailable · retry','sc-small'):syncing||!syncReady?badge('Syncing…'):badge('Synced across devices','sc-good');
 icons();
}
async function pullPrefs(){
 if(pulling||syncing)return;pulling=true;
 try{
  const saved=await call('library_preferences');
  if(!Number.isSafeInteger(saved.revision)||saved.revision<0)throw Error('Library sync unavailable');
  const remote=organization(saved.preferences);
  const next=mergeOrganization(prefBase,organization(prefs),remote);
  prefs={...prefs,...next};prefBase=remote;prefRevision=saved.revision;syncReady=true;syncError=false;persistPrefs();
  if($('scLibrary')&&tab==='templates')listTemplates();
  await flushPrefs();
 }catch{syncError=true;syncIndicator()}finally{pulling=false}
}
async function flushPrefs(){
 if(!syncReady||syncing||same(organization(prefs),prefBase))return;
 syncing=true;syncError=false;syncIndicator();
 try{
  for(let attempt=0;attempt<5;attempt++){
   const sent=organization(prefs);if(same(sent,prefBase))break;
   const saved=await call('save_library_preferences',{preferences:sent,revision:prefRevision});
   if(!Number.isSafeInteger(saved.revision)||saved.revision<0)throw Error('Library sync unavailable');
   const remote=organization(saved.preferences);
   prefs={...prefs,...mergeOrganization(saved.conflict?prefBase:sent,organization(prefs),remote)};
   prefBase=remote;prefRevision=saved.revision;persistPrefs();
  }
  syncError=!same(organization(prefs),prefBase);
 }catch{syncError=true}
 finally{syncing=false;syncIndicator();if($('scLibrary')&&tab==='templates')listTemplates()}
}
function storePrefs(){
 prefs.views[page]={category,mode:libraryMode,lang,term};
 persistPrefs();
 if(syncReady)void flushPrefs();
}
const collectionName=t=>prefs.placements[familyKey(t)]||t.category;
const folderName=k=>catalogGroups[k]?.[0]||k;
const folderIcon=k=>catalogGroups[k]?.[1]||'folder';
const libraryFamilies=()=>families(templates.filter(available),'en',libraryMode==='archived');
function libraryView(){
 view.innerHTML=`<div class="sc-library-layout" id="scLibraryLayout"><section class="sc-panel">
 ${head(isWelcome?'Service letters':'Template library',B('newTemplate','plus','New template','sc-primary'))}
 <div class="sc-pad sc-stack">${search('scSearch','Search by task, subject, keyword or tag',term)}
 <div class="sc-library-controls"><div class="sc-library-filters" id="scLibraryFilters"></div></div>
 <div class="sc-pair"><div id="scLibraryPath"></div><div id="scSyncStatus"></div></div><div id="scTotal" class="sc-count"></div><div id="scLibrary"></div></div>
 </section><section id="scPreview" class="sc-panel sc-template-drawer" hidden></section></div>`;
 $('scSearch').oninput=e=>{term=e.target.value;libraryPage=0;hideTemplate();storePrefs();listTemplates()};
 const list=$('scLibrary');
 list.addEventListener('dragstart',ev=>{const row=ev.target.closest('[data-family]');if(!row)return;dragged=row.dataset.family;ev.dataTransfer.setData('text/plain',dragged);ev.dataTransfer.effectAllowed='move'});
 list.addEventListener('dragover',ev=>{if(dragged&&ev.target.closest('[data-family],[data-drop-folder]'))ev.preventDefault()});
 list.addEventListener('drop',ev=>{const row=ev.target.closest('[data-family]'),folder=ev.target.closest('[data-drop-folder]');if(!dragged||(!row&&!folder))return;ev.preventDefault();const id=dragged;dragged='';
  if(folder){prefs.placements[id]=folder.dataset.dropFolder;if(!prefs.placements[id])delete prefs.placements[id]}
  else if(row.dataset.family!==id){const order=libraryFamilies().map(f=>f.id);const saved=prefs.order.filter(k=>order.includes(k));const all=[...saved,...order.filter(k=>!saved.includes(k))].filter(k=>k!==id);all.splice(Math.max(0,all.indexOf(row.dataset.family)),0,id);prefs.order=all}
  storePrefs();listTemplates();
 });
 list.addEventListener('dragend',()=>{dragged=''});
 listTemplates();
}
function hideTemplate(){
 selected='';previewTab='preview';
 for(const row of $('scLibrary')?.querySelectorAll('[data-family]')||[])row.removeAttribute('data-selected');
 if($('scPreview')){$('scPreview').hidden=true;$('scPreview').innerHTML=''}
 $('scLibraryLayout')?.classList.toggle('has-preview',false);
}
const availableFolders=rows=>[...new Set([...Object.keys(catalogGroups).filter(k=>rows.some(f=>collectionName(f.t)===k)),...rows.map(f=>collectionName(f.t)),...prefs.folders])];
function libraryRow(f){
 const t=f.t,english=englishTemplate(f),m=metadata(english),favorite=prefs.favorites.includes(f.id),tags=prefs.tags[f.id]||[];
 return `<div class="sc-template-row" data-family="${esc(f.id)}" draggable="true" ${template(selected)&&familyKey(template(selected))===f.id?'data-selected="true"':''}>
 <button class="sc-template-open" type="button" data-sc="pick" data-value="${esc(key(t))}"><span class="sc-symbol">${I(m.icon)}</span><span class="sc-template-text"><strong>${esc(m.name)}</strong><small>${esc(english.subject)}</small><span class="sc-template-badges">${t.id?badge('Saved'):''}${tags.map(v=>badge(v)).join('')}</span></span>${I('chevron-right')}</button>${B('favorite',favorite?'star':'star',favorite?'Remove favorite':'Favorite','sc-icon sc-star'+(favorite?' is-favorite':''),f.id,'title="'+(favorite?'Remove favorite':'Favorite')+'" aria-label="'+(favorite?'Remove favorite':'Favorite')+'"')}</div>`;
}
function listTemplates(){
 const all=libraryFamilies(),folders=availableFolders(all);
 $('scLibraryFilters').innerHTML=[['all','folders','Categories'],['favorites','star','Favorites'],['recent','history','Recently used'],['custom','file-pen','My templates'],['archived','archive','Archived']].map(([v,i,l])=>B('libraryMode',i,l,'sc-small'+(libraryMode===v?' sc-current':''),v)).join('');
 syncIndicator();
 $('scLibraryPath').innerHTML=(category?B('folder','chevron-left','All categories','sc-small','')+' <strong>'+esc(folderName(category))+'</strong>':'')+' '+B('createFolder','folder-plus','New folder','sc-small');
 const list=$('scLibrary'),home=libraryMode==='all'&&!category&&!term.trim();
 let current=all.filter(f=>(!category||collectionName(f.t)===category)&&(libraryMode!=='favorites'||prefs.favorites.includes(f.id))&&(libraryMode!=='recent'||prefs.recent.includes(f.id))&&(libraryMode!=='custom'||!f.t.preset_key)).map(f=>({...f,rank:ranked(f,term,prefs.tags[f.id]||[])})).filter(f=>f.rank>=0);
 const index=id=>{const i=prefs.order.indexOf(id);return i<0?Number.MAX_SAFE_INTEGER:i};
 current.sort((a,b)=>b.rank-a.rank||(libraryMode==='recent'?prefs.recent.indexOf(a.id)-prefs.recent.indexOf(b.id):index(a.id)-index(b.id)));
 $('scTotal').textContent=current.length+' '+(current.length===1?'template':'templates');
 if(home){
  const recent=prefs.recent.map(id=>all.find(f=>f.id===id)).filter(Boolean).slice(0,4);
  const saved=all.filter(f=>prefs.favorites.includes(f.id)).slice(0,4);
  list.innerHTML=`${saved.length?`<h3 class="sc-library-heading">${I('star')} Favorites</h3><div class="sc-template-list">${saved.map(libraryRow).join('')}</div>`:''}${recent.length?`<h3 class="sc-library-heading">${I('history')} Recently used</h3><div class="sc-template-list">${recent.map(libraryRow).join('')}</div>`:''}
   <div class="sc-folder-grid">${folders.map(k=>{const n=all.filter(f=>collectionName(f.t)===k).length;return `<button type="button" class="sc-folder-card" data-sc="folder" data-value="${esc(k)}" data-drop-folder="${esc(k)}"><span class="sc-symbol">${I(folderIcon(k))}</span><span><strong>${esc(folderName(k))}</strong><small>${n} ${n===1?'template':'templates'}</small></span>${I('chevron-right')}</button>`}).join('')}</div>`;
 }else{
  const pages=Math.max(1,Math.ceil(current.length/24));libraryPage=Math.min(libraryPage,pages-1);
  const visible=current.slice(libraryPage*24,libraryPage*24+24);let section='';
  list.innerHTML=`<div class="sc-folder-strip">${folders.map(k=>`<button type="button" data-sc="folder" data-value="${esc(k)}" data-drop-folder="${esc(k)}" class="sc-small ${category===k?'sc-current':''}">${I(folderIcon(k))}${esc(folderName(k))}</button>`).join('')}</div><div class="sc-template-list">${visible.map(f=>{const group=category&&!term&&libraryMode==='all'&&metadata(f.t).section;const h=group&&section!==group?`<h3 class="sc-library-heading">${esc(group)}</h3>`:'';section=group;return h+libraryRow(f)}).join('')||empty('No matching templates. Try another category or search.','search')}</div>${pages>1?`<div class="sc-foot"><span>Page ${libraryPage+1} of ${pages}</span><div class="sc-line">${B('templatePage','chevron-left','Previous','sc-small','-1',libraryPage?'':'disabled')}${B('templatePage','chevron-right','Next','sc-small','1',libraryPage+1<pages?'':'disabled')}</div></div>`:''}`;
 }
 if(selected){const t=template(selected);if(t&&current.some(f=>f.id===familyKey(t)))showTemplate(t,false);else hideTemplate()}
 icons();
}
function showTemplate(t,record=true){
 if(!t){hideTemplate();return}
 if(record){previewTab='preview';const id=familyKey(t);prefs.recent=[id,...prefs.recent.filter(k=>k!==id)].slice(0,30);storePrefs()}
 selected=key(t);
 const family=families(templates.filter(x=>familyKey(x)===familyKey(t)),'en',Boolean(t.archived))[0],m=metadata(englishTemplate(family));
 $('scPreview').hidden=false;$('scLibraryLayout').classList.toggle('has-preview',true);
 const sample={first_name:'Alex',company_name:'Acme Studio',email:'alex@example.com',mailbox_email:mailboxes()[0]?.[0]};
 const original=presets.templates.find(x=>key(x)===selected),rules=state.rules.filter(r=>t.id&&r.template_id===t.id||t.preset_key&&r.preset_key===t.preset_key);
 const tabButton=(v,l,i)=>B('previewTab',i,l,'sc-small'+(v===previewTab?' sc-current':''),v);
 const editable=!auth(t)&&!t.archived;
 const body=previewTab==='content'?`<div class="sc-template-details"><strong>Subject</strong><p>${esc(t.subject)}</p><strong>Message</strong><p class="sc-pre">${esc(t.body)}</p><strong>Action button</strong><p>${esc(t.button_label||'None')} · ${esc(t.button_url||'')}</p><strong>Footer</strong><p class="sc-pre">${esc(t.footer??defaultFooter(t.language))}</p></div>${editable?B('editTemplate','pencil','Edit content','sc-primary'):''}`:previewTab==='fields'?`<div class="sc-template-details">${tokens(t).map(k=>`<div class="sc-row"><div class="sc-grow"><strong>${esc(label(k))}</strong><small>${esc(t.field_defaults?.[k]|| (identityFields.has(k)?'Linked address':nameKeys.includes(k)?'Linked name / fallback':'Fill when composing'))}</small></div></div>`).join('')||help('No customizable fields.')}</div>${editable?B('editFields','pencil','Edit field defaults','sc-primary'):''}`:previewTab==='automations'?`<div class="sc-stack">${rules.map(r=>row('workflow',r.name,r.enabled?'Enabled':'Disabled',A('email-automations.html','external-link','Manage','sc-small'))).join('')||help('No saved automation is using this language version.')}${A('email-automations.html','zap','Open Automations')}</div>`:previewTab==='organize'?`<div class="sc-stack">${select('Folder','organizeFolder',[...new Set([t.category,...availableFolders(libraryFamilies())])].map(k=>[k,folderName(k)]),collectionName(t),'id="scOrganizeFolder"')}${input('Tags (comma separated)','organizeTags',(prefs.tags[familyKey(t)]||[]).join(', '),'text','id="scOrganizeTags" maxlength="240"')}${B('saveOrganize','save','Save organization','sc-primary')}${help('Folders, tags, favorites, and order sync to your signed-in admin account.')}</div>`:`<div class="sc-preview-scroll">${preview(t,sample)}</div>`;
 $('scPreview').innerHTML=head(m.name,B('closePreview','x','Close','sc-small'))+`
 <div class="sc-pad sc-stack"><div class="sc-pair">${badge(folderName(t.category))}<small>Sample data</small></div>
 <div class="sc-pair">${select('Message language','previewLanguage',family.variants.slice().sort((a,b)=>variantLanguage(a).localeCompare(variantLanguage(b))).map(v=>[key(v),languageName(variantLanguage(v))]),selected,'id="scPreviewLang"')}${B('favorite','star',prefs.favorites.includes(family.id)?'Unfavorite':'Favorite','sc-small',family.id)}</div>
 <div class="sc-preview-tabs">${tabButton('preview','Preview','eye')}${tabButton('content','Content','file-text')}${tabButton('fields','Fields','list')}${tabButton('automations','Automations','zap')}${tabButton('organize','Organize','folder-cog')}</div>
 ${body}${auth(t)?help('Protected sign-in template. Secure links and codes are managed separately by the authentication service.'):''}${marketing(t)?help('Only opted-in subscribers receive this message. Each copy includes an unsubscribe link.'):''}</div>`+
 (t.archived?`<div class="sc-foot">${!auth(t)?B('archive','archive-restore','Restore'):''}</div>`:`<div class="sc-foot"><div class="sc-line">${editable?B('editTemplate','pencil','Edit','sc-small')+B('duplicate','copy','Duplicate','sc-small')+B('archive','archive','Archive','sc-small')+(original&&t.id?B('reset','rotate-ccw','Reset','sc-small'):''):''}</div>${editable?B('use','mail-plus',marketing(t)?'Create newsletter':'Use template','sc-primary'):''}</div>`);
 $('scPreviewLang').onchange=e=>showTemplate(template(e.target.value),false);
 for(const row of $('scLibrary').querySelectorAll('[data-family]')){if(row.dataset.family===family.id)row.setAttribute('data-selected','true');else row.removeAttribute('data-selected')}
 icons();
}
function contentEditor(t,optionalToken=true){
 t=editableTemplate(t);
 return input('Subject','subject',t.subject,'text','maxlength="500" required')+
 `<label class="sc-label">Message<textarea name="body" required maxlength="100000" rows="8">${esc(t.body)}</textarea></label>
 <div class="sc-line">${B('bold','bold','Bold','sc-small')}${B('italic','italic','Italic','sc-small')}${B('link','link','Link','sc-small')}
 <label class="sc-tiny"><select id="scEmojiInsert" aria-label="Insert emoji"><option value="">Insert emoji…</option>${optionalToken?'<option value="{{emoji}}">Optional emoji field</option>':''}${opt(emojiChoices.map(v=>[v,v]))}</select></label>
 <div class="sc-tiny"><select id="scMerge" aria-label="Insert field"><option value="">Insert field…</option>${opt([...new Set(['greeting','emoji','first_name','full_name','email','company_name','phone','domain','website_url','preview_url','mailbox_email',...presets.templates.filter(x=>!auth(x)).flatMap(tokens)])].map(v=>[v,v==='emoji'?'Emoji (optional)':label(v)]))}</select></div></div>
 <div class="sc-grid">${input('Button label (optional)','button_label',t.button_label,'text','maxlength="100"')}${input('Secure button URL','button_url',t.button_url,'text','placeholder="https://…" maxlength="2048"')}</div>
 <label class="sc-label">Email footer<textarea name="footer" maxlength="4000" rows="3">${esc(t.footer)}</textarea></label>`;
}
function wireEmojiChoices(form){
 form.addEventListener('change',e=>{
  const pick=e.target.closest?.('[data-emoji-picker]');if(!pick)return;
  const field=pick.parentElement.querySelector('[data-emoji-value]');if(!field)return;
  const custom=pick.value==='__custom';field.hidden=!custom;
  field.value=custom?'':pick.value;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  if(custom)field.focus();
 });
}
function wireEditor(form,update){
 wireEmojiChoices(form);
 const body=form.elements.body;
 let last=body;
 form.addEventListener('focusin',e=>{if(['body','subject','button_label','button_url','footer'].includes(e.target.name))last=e.target});
 function insert(field,start,end){
  const a=field.selectionStart,b=field.selectionEnd,text=field.value.slice(a,b);
  field.setRangeText(start+text+end,a,b,'end');field.focus();
  if(!text)field.setSelectionRange(a+start.length,a+start.length);
  field.dispatchEvent(new Event('input',{bubbles:true}));
 }
 if($('scEmojiInsert'))$('scEmojiInsert').onchange=e=>{if(e.target.value)insert(['button_url'].includes(last.name)?body:last,e.target.value,'');e.target.value=''};
 $('scMerge').onchange=e=>{if(e.target.value)insert(last,'{{'+e.target.value+'}}','');e.target.value=''};
 for(const [op,a,b] of [['bold','**','**'],['italic','*','*'],['link','[','](https://)']]){
  form.querySelector('[data-sc="'+op+'"]').onclick=e=>{e.stopPropagation();insert(body,a,b)};
 }
 form.addEventListener('input',update);update();
}
const identityFields=new Set(['email','recipient_email','mailbox_email']);
const greetingOptions=['Hi','Hello','Good morning','Good afternoon','Good evening','Dear','Hola','Buenos días','Buenas tardes','Buenas noches'];
function fieldBox(k,value='',attrs='',placeholder=''){
 const hint=placeholder?' placeholder="'+esc(placeholder)+'"':'';
 if(k==='emoji'){
  const chosen=emojiValue(value),custom=!!chosen&&!emojiChoices.includes(chosen);
  return `<div class="sc-label">Emoji (optional)<select aria-label="Choose emoji" data-emoji-picker>${opt([['','None'],...emojiChoices.map(v=>[v,v]),['__custom','Custom emoji…']],custom?'__custom':chosen)}</select><input name="merge_${k}" aria-label="Custom emoji" maxlength="64" value="${esc(chosen)}" data-emoji-value ${attrs} ${custom?'':'hidden'}><small>Pick an emoji, choose None, or paste your own.</small></div>`;
 }
 if(k==='greeting')return `<label class="sc-label">Greeting<input name="merge_${k}" value="${esc(value)}" maxlength="2000" list="scGreetingChoices" ${attrs}${hint}><datalist id="scGreetingChoices">${greetingOptions.map(s=>'<option value="'+esc(s)+'"></option>').join('')}</datalist><small>Choose a greeting or type your own.</small></label>`;
 return `<label class="sc-label">${esc(label(k))}<textarea name="merge_${k}" rows="${/information|details|update|notes|reason|steps/.test(k)?3:1}" maxlength="2000" ${attrs}${hint}>${esc(value)}</textarea></label>`;
}
function defaultFields(t,defaults){
 return tokens(t).filter(k=>!identityFields.has(k)).map(k=>fieldBox(k,defaults[k]??'',`data-default="${esc(k)}"`,k==='greeting'?greetingDefault(t.language):nameKeys.includes(k)?nameFallback(t.language):'Enter default or use recipient data')).join('');
}
function validateButton(v,allowFields=false){
 if(!!v.button_label!==!!v.button_url)throw Error('Add both a button label and a secure URL.');
 if(v.button_url&&(!allowFields||!tokens({body:v.button_url}).length)&&!secure(v.button_url))throw Error('Use a secure HTTPS button URL.');
}
function editTemplate(t={},duplicate=false,focusFields=false){
 if(auth(t))throw Error('Authentication templates are managed by the sign-in service.');
 t=editableTemplate(t);
 const defaults={...t.field_defaults};
 const cat=t.category||(isNews?'Marketing':isWelcome?'Welcome letters':'General');
 const fixed=t.preset_key||restricted(t)||isNews||isWelcome;
 const f=modal(duplicate?'Duplicate template':t.id||t.preset_key?'Edit template':'New template',
 `<div class="sc-grid"><div class="sc-stack">
 ${input('Name','name',(duplicate?'Copy of ':'')+(t.name||''),'text','required maxlength="120"')}
 <div class="sc-grid">${fixed?input('Category','category',cat,'text','readonly'):select('Category','category',[...new Set(['General',...categories().map(([v])=>v),cat])].map(v=>[v,v]),cat)}
 ${t.preset_key&&!duplicate?input('Language','language',t.language,'text','readonly'):select('Language','language',langs,t.language||'en')}</div>${contentEditor(t)}<div class="sc-field-panel"><h3>Customizable fields</h3>${help('Save reusable defaults. Names from linked profiles take priority. Leave other fields blank to fill them for each message.')}<div id="scDefaultFields" class="sc-stack"></div></div></div>
 <div class="sc-stack"><h3>Preview</h3><div id="scRendered"></div>${help('Fields in double braces are filled for each recipient. Supabase supplies secure links and codes for authentication messages separately.')}</div></div>`,
 saveFoot('Save template'),async v=>{
  validateButton(v,true);
  const saved=await call('save_template',{...v,field_defaults:Object.fromEntries(tokens(v).filter(k=>optionalField(k)||defaults[k]).map(k=>[k,optionalField(k)?emojiValue(defaults[k]):defaults[k]])),id:duplicate?undefined:t.id,preset_key:duplicate?'':t.preset_key});
  selected=t.preset_key&&!duplicate?key(t):saved.id;term='';category='';libraryMode='all';storePrefs();
  await done('Template saved.');
 },true);
 let signature='';
 wireEditor(f,event=>{
  const target=event?.target,k=target?.dataset?.default;if(k)defaults[k]=optionalField(k)?emojiValue(target.value):target.value;
  const v=Object.fromEntries(new FormData(f)),next=tokens(v).join('|');
  if(next!==signature){signature=next;$('scDefaultFields').innerHTML=defaultFields(v,defaults);}
  $('scRendered').innerHTML=preview({...v,field_defaults:defaults},{first_name:'Alex'});
 });
 if(focusFields)$('scDefaultFields').scrollIntoView({block:'nearest'});
}
async function ensureId(t){
 if(t.id)return t.id;
 const {id}=await call('save_template',editableTemplate(t));
 t.id=id;
 return id;
}
async function archiveTemplate(t){
 if(auth(t))throw Error('Authentication templates are managed by the sign-in service.');
 if(!t.archived&&!confirm('Archive this template? Check any automations that use it before continuing.'))return;
 await call('archive_template',{id:await ensureId(t),archived:!t.archived});
 await done(t.archived?'Template restored.':'Template archived.');
}


function filterTools(){
 return `<div class="sc-tools sc-pad">${search('scQuery','Find a subject or email',query)}
 <label class="sc-label">Created<select id="scPeriod">${window.SHOpsPeriod.options(period)}</select></label>
 <div class="sc-grid" ${period==='custom'?'':'hidden'} id="scCustom">${input('From','from',from,'date','id="scFrom"')}${input('To','to',to,'date','id="scTo"')}</div>${B('search','search','Search')}${B('refresh','refresh-cw','Refresh')}</div>`;
}
function bindQuery(){
 $('scQuery').onkeydown=e=>{if(e.key==='Enter')run(applyQuery)};
 if($('scPeriod'))$('scPeriod').onchange=e=>{$('scCustom').hidden=e.target.value!=='custom';if($('scCustom').hidden)run(applyQuery)};
}
async function applyQuery(){
 query=$('scQuery').value;
 if($('scPeriod')){
  const range=$('scPeriod').value,a=$('scFrom').value,b=$('scTo').value;
  if(!window.SHOpsPeriod.range(range,new Date(),a,b))throw Error('Choose valid start and end dates.');
  period=range;from=a;to=b;
 }else subscriberStatus=$('scStatus').value;
 offset=0;subSelection.clear();await refresh();
}
const jobStatus=j=>j.status==='queued'&&new Date(j.due_at)>new Date()?'scheduled':j.status;
const canForward=j=>!!j&&['draft','sent'].includes(j.status);
function jobs(){
 view.innerHTML=`<section class="sc-panel">${filterTools()}${state.jobs.map(j=>{
  const status=jobStatus(j);
   return row(j.auto_reply?'reply':j.newsletter?'megaphone':'mail',j.subject,j.recipient+' · '+stamp(j.due_at),badge(status,['uncertain','failed'].includes(status)?'sc-bad':status==='sent'?'sc-good':'')+(canForward(j)?B('forward','forward','Forward','sc-small',j.id):'')+B('inspect','eye','Open','sc-small',j.id),j.error?`<small class="sc-danger">${esc(j.error)}</small>`:'');
 }).join('')||empty('No messages match these filters.') }${pager(state.total,offset,state.total>offset+100)}</section>`;
 bindQuery();
}
function previewAttachmentType(a,bytes){
 // Only explicitly safe, browser-native file formats are previewed. Never render HTML or SVG.
 const at=(offset,s)=>[...s].every((c,i)=>bytes[offset+i]===c.charCodeAt(0));
 if(at(0,'%PDF-'))return 'application/pdf';
 if(bytes[0]===0x89&&at(1,'PNG\r\n\x1a\n'))return 'image/png';
 if(bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'image/jpeg';
 if(at(0,'GIF87a')||at(0,'GIF89a'))return 'image/gif';
 if(at(0,'RIFF')&&at(8,'WEBP'))return 'image/webp';
 if(at(4,'ftyp')&&(at(8,'avif')||at(8,'avis')))return 'image/avif';
 if(at(0,'BM')&&bytes.length>=14)return 'image/bmp';
 const mime=String(a.mimeType||'').toLowerCase();
 if(['text/plain','text/csv','text/tab-separated-values','text/markdown','application/json'].includes(mime)||
  (!mime||mime==='application/octet-stream')&&/\.(txt|csv|tsv|md|log|json)$/i.test(a.filename))return 'text/plain';
 return '';
}
const fileSize=n=>n<1024?n+' B':n<1024*1024?(n/1024).toFixed(1)+' KB':(n/(1024*1024)).toFixed(1)+' MB';
function attachmentRow(a){
 const bytes=Uint8Array.from(atob(a.base64),c=>c.charCodeAt(0));
 const type=previewAttachmentType(a,bytes);
 const url=URL.createObjectURL(new Blob([bytes],{type:type||'application/octet-stream'}));
 jobAttachmentURLs.push(url);
 const viewLink=type?`<a class="sc-btn sc-small" href="${esc(url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc('View '+a.filename+' (opens in a new tab)')}">${I('eye')}View</a>`:'';
 const downloadLink=`<a class="sc-btn sc-small" href="${esc(url)}" download="${esc(a.filename)}" aria-label="${esc('Download '+a.filename)}">${I('download')}Download</a>`;
 return row('paperclip',a.filename,fileSize(bytes.length)+(type?'':' · Download to open'),viewLink+downloadLink);
}
async function loadJobAttachments(j){
 const target=$('scJobAttachments');
 if(!target||!canForward(j))return;
 releaseJobAttachmentURLs();
 target.innerHTML=help('Loading attachments…');
 try{
  const {job}=await call('forward_source',{id:j.id});
  if(!dialog.open||$('scJobAttachments')!==target)return;
  if(!canForward(job)||job.id!==j.id||!Array.isArray(job.attachments))throw Error('Message attachments are unavailable.');
  target.innerHTML=job.attachments.length?job.attachments.map(attachmentRow).join(''):help('No attachments.');
 }catch(e){
  if(!dialog.open||$('scJobAttachments')!==target)return;
  releaseJobAttachmentURLs();
  target.innerHTML=`<p class="sc-danger">${esc(e.message||'Could not load attachments.')}</p>${B('retryJobAttachments','refresh-cw','Retry','sc-small',j.id)}`;
 }
 icons();
}
async function inspect(j){
 const editable=['review','queued','draft'].includes(j.status);
 const tools=(editable?B('editJob','pencil','Edit','',j.id)+B('send_now','send','Send now','',j.id)+(['review','draft'].includes(j.status)?B('approve','check','Approve','sc-primary',j.id):''):'')+
  (editable||j.status==='failed'?B('cancel','ban','Cancel message','sc-danger',j.id):'')+(canForward(j)?B('forward','forward','Forward','',j.id):'');
 modal('Message details',`<div>${badge(jobStatus(j))}${help(j.mailbox_email+' → '+j.recipient)}${help('Created '+stamp(j.created_at)+' · Due '+stamp(j.due_at))}${j.error?`<p class="sc-danger">${esc(j.error)}</p>`:''}
 ${j.status==='uncertain'?help('Delivery could not be confirmed. Check Sent mail and the provider before sending another copy.'):''}</div>
  ${canForward(j)?`<section class="sc-stack" aria-labelledby="scJobAttachmentHeading"><h3 id="scJobAttachmentHeading">Attachments</h3><div id="scJobAttachments" aria-live="polite">${help('Loading attachments…')}</div></section>`:''}
  ${j.branded?preview(j,{},j.newsletter):`<h3>${esc(j.subject)}</h3><div>${esc(j.body).replace(/\n/g,'<br>')}</div>`}<div id="shJobClientLink"></div>`,B('close','x','Close')+`<div class="sc-line">${tools}</div>`,null,false,a=>{if(a==='retryJobAttachments')return loadJobAttachments(j)});
 window.SHClientLinks?.mount(document.getElementById('shJobClientLink'),{type:'sh_email_jobs',id:j.id});
 if(canForward(j))await loadJobAttachments(j);
}
function forwardedContent(j){
 const subject=String(j.subject||'(No subject)');
 let body=String(j.body||'');
 if(!body.trim()&&j.html){
  // Parse into an inert template; never insert an original message's HTML into the page.
  const inert=document.createElement('template');inert.innerHTML=j.html;
  inert.content.querySelectorAll('script,style,iframe,object,embed,template').forEach(el=>el.remove());
  inert.content.querySelectorAll('br,p,div,li,tr').forEach(el=>el.after('\n'));
  body=inert.content.textContent.trim();
 }
 const header=[j.status==='draft'?'---------- Forwarded draft ----------':'---------- Forwarded message ----------',
  'From: '+j.mailbox_email,'Date: '+stamp(j.status==='sent'?j.updated_at||j.created_at:j.created_at),
  'Subject: '+subject,'To: '+j.recipient];
 if(j.cc)header.push('Cc: '+j.cc); // Bcc is intentionally never copied.
 const original=[body,j.button_label&&j.button_url?`${j.button_label}: ${j.button_url}`:'',j.footer||''].filter(v=>v.trim()).join('\n\n');
 return {subject:(/^(?:fw|fwd):\s*/i.test(subject)?subject:'Fwd: '+subject).slice(0,500),body:'\n\n'+header.join('\n')+'\n\n'+original,language:j.language||'en'};
}
async function forwardJob(j){
 if(!canForward(j))throw Error('Only drafts and sent messages can be forwarded.');
 const {job}=await call('forward_source',{id:j.id});
 if(!canForward(job)||job.id!==j.id||!Array.isArray(job.attachments))throw Error('The original message is no longer available. Refresh and try again.');
 return compose(forwardedContent(job),[],job);
}
function editJob(j){
 const f=modal('Edit message',input('To','recipient',j.recipient,'email',j.auto_reply||j.newsletter?'readonly':'required')+
 contentEditor(j,false)+input('Due in your local time','due_at',local(j.due_at),'datetime-local','required'),saveFoot(),async v=>{
  if(j.branded)validateButton(v,j.status!=='queued');
  await manageJob(j,'edit',{...v,due_at:iso(v.due_at)});
 });
 if(!j.branded)for(const n of ['button_label','button_url','footer'])f.elements[n].parentElement.hidden=true;
 wireEditor(f,()=>{});
}
async function manageJob(j,operation,other={}){
 if(operation!=='edit'&&!confirm((operation==='cancel'?'Cancel this message to ':operation==='approve'?'Approve delivery at '+stamp(j.due_at)+' to ':'Queue immediate delivery to ')+j.recipient+'?'))return;
 await call('manage_job',{...other,id:j.id,operation,expected_updated_at:j.updated_at});await done('Message updated.');
}
function settings(){
 view.innerHTML=`<section class="sc-panel">${head('Sending mailboxes',B('refresh','refresh-cw','Refresh','sc-small'))}
 ${state.mailboxes.map(m=>row('mail',m.display_name||m.email,m.email+' · '+m.provider,
 badge(m.active?m.connection_status==='imap_verified'?'IMAP verified':'Unverified':'Inactive',m.active&&m.connection_status==='imap_verified'?'sc-good':'sc-warn')+
 B('testMailbox','plug','Test IMAP','sc-small',m.email,m.active?'':'disabled')+B('editMailbox','pencil','Edit','sc-small',m.email),
 m.checked_at?help('Last checked '+stamp(m.checked_at)):'')).join('')||empty('Add a mailbox to start sending.')}
 <div class="sc-foot">${help('IMAP verifies inbox access. To check outgoing delivery, send a test to yourself in the Email Center.')}${A('email-center.html?compose=1','send','Open composer')}</div></section>`;
}
function editMailbox(m={}){
 modal(m.email?'Edit mailbox':'Add mailbox',input('Email address','email',m.email,'email',m.email?'required readonly':'required')+
 input('Display name','display_name',m.display_name,'text','maxlength="100"')+select('Provider','provider',[['hostinger','Hostinger'],['google','Google Workspace'],['other','Other IMAP and SMTP provider']],m.provider||'hostinger')+
 check('Active','active',m.active!==false)+help('Register an existing @steadyhandsop.com mailbox. Set the IMAP and SMTP credentials in Supabase Edge Function Secrets. Saving resets the IMAP verification status.'),saveFoot('Save mailbox'),async v=>{
  await call('save_mailbox',{...v,active:v.active==='on'});await done('Mailbox saved. Test IMAP to verify the connection.');
 });
}
const triggers=[['incoming','Incoming message'],['event','Business event'],['followup','Follow-up'],['scheduled','One-time schedule'],['recurring','Recurring schedule']];
const methods=[['review','Require review'],['draft','Save a draft'],['auto','Send automatically']];
// The shared collector has verified sources for precisely these events.
const connectedEvents=new Set(['request_received','project_completed','booking_confirmed','appointment_tomorrow']);
let ruleSearch='',ruleStatus='all',ruleSort='name',ruleSize=25,rulePage=0;
const eventStatus=r=>r.trigger_type==='event'||r.trigger_type==='followup'?(connectedEvents.has(r.event_type)?badge('Connected event','sc-good'):badge('External producer required','sc-warn')):badge(new Map(triggers).get(r.trigger_type)||'Custom');
function rules(){
 const list=tab==='saved'?state.rules:presets.rules.filter(r=>tab==='incoming'?r.trigger_type==='incoming':r.trigger_type!=='incoming');
 let filtered=list.filter(r=>[r.name,r.description,r.event_type,r.mailbox_email].join(' ').toLowerCase().includes(ruleSearch.toLowerCase())&&(ruleStatus==='all'||(ruleStatus==='enabled'?r.enabled:!r.enabled)));
 filtered.sort((a,b)=>ruleSort==='updated'?String(b.updated_at||'').localeCompare(String(a.updated_at||''))||a.name.localeCompare(b.name):a.name.localeCompare(b.name));
 rulePage=Math.min(rulePage,Math.max(0,Math.ceil(filtered.length/ruleSize)-1));const shown=filtered.slice(rulePage*ruleSize,(rulePage+1)*ruleSize);
 const renderRule=r=>{
  const saved=tab==='saved',status=eventStatus(r),mode=saved?new Map(methods).get(r.delivery_mode):r.description;
  const actions=saved?B('editRule','pencil','Edit','sc-small',r.id)+B('retire','archive','Retire','sc-small sc-danger',r.id)+`<button type="button" class="sc-rule-toggle ${r.enabled?'on':''}" role="switch" aria-checked="${r.enabled===true}" aria-label="${esc(r.name)} enabled" data-sc="toggle" data-value="${esc(r.id)}"><span></span></button>`:
  r.event_type==='marketing'?A('newsletters.html?compose=1&template='+r.preset_key,'megaphone','Prepare newsletter','sc-small'):B('presetRule','settings-2','Set up','sc-small',r.preset_key);
  return `<div class="sc-row sc-automation-row"><span class="sc-symbol">${I(r.trigger_type==='incoming'?'reply':'zap')}</span><div class="sc-grow"><strong>${esc(r.name)}</strong><small>${esc(saved?r.mailbox_email+' · '+mode:r.description)}</small><div class="sc-rule-badges">${status}${saved?badge(r.enabled?'Enabled':'Paused',r.enabled?'sc-good':''):badge('Not set up')}${saved&&r.next_run_at?badge('Next '+stamp(r.next_run_at)):''}</div></div><div class="sc-line">${actions}</div></div>`;
 };
 const title=tab==='saved'?'Automation rules':tab==='incoming'?'Auto reply presets':'Business event presets';
 view.innerHTML=`<section class="sc-panel sc-automation-panel">${head(title,badge(state.rules.filter(r=>r.enabled).length+' enabled')+B('refresh','refresh-cw','Refresh','sc-small'))}
 <div class="sc-pad">${help(tab==='saved'?'New or edited rules start paused.':tab==='incoming'?'Auto-replies exclude mailing lists and automated or internal messages.':'External producers must be connected before their rules can run.')}
 <div class="sc-rule-toolbar">${search('scRuleSearch','Search automation rules',ruleSearch)}<label class="sc-label">Status<select id="scRuleStatus">${opt([['all','All statuses'],['enabled','Enabled'],['disabled','Paused / not set up']],ruleStatus)}</select></label><label class="sc-label">Sort<select id="scRuleSort">${opt([['name','Name A–Z'],['updated','Recently updated']],ruleSort)}</select></label></div>
 ${shown.map(renderRule).join('')||empty(tab==='saved'&&!state.rules.length?'No saved automations yet. Choose a preset or create a rule.':'No matching automation rules.','workflow')}
 <div class="sc-foot"><span class="sc-count">${filtered.length?rulePage*ruleSize+1:0}–${Math.min((rulePage+1)*ruleSize,filtered.length)} of ${filtered.length}</span><div class="sc-line"><label class="sc-line">Rows <select id="scRuleSize">${opt([['25','25'],['50','50'],['100','100']],String(ruleSize))}</select></label>${B('rulePrev','chevron-left','Previous','sc-small','',rulePage?'':'disabled')}${B('ruleNext','chevron-right','Next','sc-small','',(rulePage+1)*ruleSize<filtered.length?'':'disabled')}</div></div>
 </div></section>`;
 $('scRuleSearch').oninput=e=>{ruleSearch=e.target.value;rulePage=0;const pos=e.target.selectionStart;rules();const next=$('scRuleSearch');next.focus?.();next.setSelectionRange?.(pos,pos)};
 $('scRuleStatus').onchange=e=>{ruleStatus=e.target.value;rulePage=0;rules()};$('scRuleSort').onchange=e=>{ruleSort=e.target.value;rulePage=0;rules()};
 $('scRuleSize').onchange=e=>{ruleSize=Number(e.target.value);rulePage=0;rules()};icons()
}
function editRule(r={}){
 senderReady();
 const active=templates.filter(t=>!t.archived&&!restricted(t));
 const groups=languageMenus(active);
 const chosen=active.find(t=>t.id&&t.id===r.template_id)||active.find(t=>r.preset_key===t.preset_key&&r.preset_key&&variantLanguage(t)==='en');
 const selectedGroup=groups.find(f=>chosen&&f.id===familyKey(chosen));
 const number=(title,k,fallback=0,min=0,max=525600)=>input(title,k,r[k]??fallback,'number',`required min="${min}" max="${max}"`);
 const f=modal(r.id?'Edit automation':'Set up automation',
 `${input('Rule name','name',r.name,'text','required maxlength="120"')}<div class="sc-grid">${select('Trigger','trigger_type',triggers,r.trigger_type)}${mailboxOptions('Sending mailbox',r.mailbox_email)}</div>
 <div class="sc-grid">${select('Template','template_family',familyOptions(groups,'Choose a template'),selectedGroup?.id||'','required')}${select('Message language','message_language',languageOptions(selectedGroup),variantLanguage(chosen))}</div>
 <div id="scRuleHelp"></div>
 <div class="sc-stack" data-trigger="incoming"><div class="sc-grid">${input('Sender contains','sender_match',r.sender_match)}${input('Subject contains','subject_match',r.subject_match)}</div>
 ${number('Reply cooldown in hours','cooldown_hours',24,1,8760)}${check('Reply only outside business hours','outside_hours',r.outside_hours)}
 <div class="sc-grid">${number('Opening hour','business_start',9,0,23)}${number('Closing hour','business_end',17,1,24)}</div></div>
 <div data-trigger="event followup">${input('Exact event type','event_type',r.event_type)}${help('The connected service must submit this event with the recipient and any template fields. For follow-ups, it must first check for a reply.')}</div>
 <div class="sc-grid" data-trigger="scheduled recurring">${input('Recipient','recipient',r.recipient,'email')}${input('First send in local time','next_run_at',local(r.next_run_at),'datetime-local')}</div>
 <div data-trigger="recurring">${number('Repeat every (minutes)','recurrence_minutes',1440,60)}</div>
 <div class="sc-grid">${number('Delay in minutes','delay_minutes')}${select('Delivery','delivery_mode',methods,r.delivery_mode)}</div>
 ${input('Business hours timezone','timezone',r.timezone||'America/Los_Angeles','text','required')}
 <div class="sc-grid">${input('Active from','starts_at',local(r.starts_at),'datetime-local')}${input('Active until','ends_at',local(r.ends_at),'datetime-local')}</div>
 ${help('Saving pauses this rule. Enable it separately after checking your settings.') }`,saveFoot('Save disabled rule'),async v=>{
  const group=groups.find(f=>f.id===v.template_family),chosen=inLanguage(group,v.message_language);
  if(!chosen||restricted(chosen))throw Error('Choose an active transactional template.');
  const template_id=await ensureId(chosen);
  const {template_family,message_language,...settings}=v;
  await call('save_rule',{...settings,id:r.id,template_id,outside_hours:v.outside_hours==='on',starts_at:iso(v.starts_at),ends_at:iso(v.ends_at),next_run_at:iso(v.next_run_at)});
  tab='saved';await done('Automation saved disabled.');
 });
 f.elements.trigger_type.onchange=()=>{
  for(const part of f.querySelectorAll('[data-trigger]')){
   part.hidden=!part.dataset.trigger.split(' ').includes(f.elements.trigger_type.value);
   for(const el of part.querySelectorAll('input'))el.disabled=part.hidden;
  }
 };
 f.elements.trigger_type.onchange();
 const updateRuleHelp=()=>{
  const group=groups.find(x=>x.id===f.elements.template_family.value),t=inLanguage(group,f.elements.message_language.value);
  $('scRuleHelp').innerHTML=t?help(t.subject+' · '+(tokens(t).length?'Required fields include '+tokens(t).join(', '):'No extra template fields')):'';
 };
 f.elements.template_family.onchange=()=>{
  const group=groups.find(x=>x.id===f.elements.template_family.value),t=chooseLanguage(group,f.elements.message_language.value);
  f.elements.message_language.innerHTML=opt(languageOptions(group),variantLanguage(t));
  f.elements.message_language.value=variantLanguage(t);updateRuleHelp();
 };
 f.elements.message_language.onchange=updateRuleHelp;
 updateRuleHelp();
}


const subscriberItems=()=>subscribers.filter(s=>s.status==='subscribed');
function subscriberView(total){
 view.innerHTML=`<section class="sc-panel"><div class="sc-tools sc-pad">${search('scQuery','Find a subscriber',query)}
 <select aria-label="Subscriber status" id="scStatus">${opt([['all','All statuses'],['subscribed','Subscribed'],['unsubscribed','Unsubscribed'],['bounced','Bounced']],subscriberStatus)}</select>${B('search','search','Search')}${B('refresh','refresh-cw','Refresh')}</div>
 <div class="sc-foot">${check('Select subscribed on page','all',false,'id="scAll"')}${B('writeSubs','send','Write to selected','sc-primary')}</div>
 ${subscribers.map(s=>`<div class="sc-row ${s.status==='subscribed'?'sc-selectable':''}" data-sub="${esc(s.email)}">
 <input type="checkbox" aria-label="Select ${esc(s.email)}" ${s.status==='subscribed'?'':'disabled'}>
 <div class="sc-grow"><strong>${esc(s.name||s.email)}</strong><small>${esc(s.email)} · ${esc(s.source)} · ${esc(stamp(s.created_at))}</small></div>
 ${badge(s.status,s.status==='subscribed'?'sc-good':'sc-warn')}${s.status==='subscribed'?B('unsubscribe','user-minus','Unsubscribe','sc-small',s.email)+B('bounce','mail-warning','Mark bounced','sc-small',s.email):B('resubscribe','user-plus','Renew consent','sc-small',s.email)}</div>`).join('')||empty('No subscribers match this filter.')}${pager(total,offset,total>offset+100)}</section>`;
 bindQuery();
 $('scStatus').onchange=()=>run(applyQuery);
 const ids=subscriberItems().map(s=>s.email);
 const sync=()=>{
  for(const el of view.querySelectorAll('[data-sub]')){
   const active=subSelection.selected.has(el.dataset.sub);
   el.classList.toggle('sc-selected',active);el.querySelector('input').checked=active;
  }
  $('scAll').checked=ids.length>0&&ids.every(id=>subSelection.selected.has(id));
  $('scAll').indeterminate=!$('scAll').checked&&ids.some(id=>subSelection.selected.has(id));
  view.querySelector('[data-sc="writeSubs"]').disabled=!subSelection.selected.size;
 };
 $('scAll').onchange=e=>{subSelection.setPage(ids,e.target.checked);sync()};
 for(const el of view.querySelectorAll('.sc-selectable'))el.onclick=e=>{if(!e.target.closest('button')){subSelection.click(el.dataset.sub,ids,e);sync()}};
 view.onkeydown=e=>{if(subSelection.key(e,ids))sync()};
 sync();
}
function importSubscribers(){
 modal('Add subscribers',`<label class="sc-label">One email per line, followed by an optional name<textarea name="lines" rows="7" required placeholder="alex@example.com, Alex Rivera"></textarea></label>${input('Consent source','source','','text','maxlength="200" required placeholder="Website sign-up form"')}${check('I have recorded permission to send newsletters to each address.','consent',false,'required')}${help('Add up to 500 at a time. Importing will never reactivate someone who unsubscribed or bounced.') }`,saveFoot('Add subscribers','user-plus'),async v=>{
  const items=v.lines.split(/\r?\n/).filter(x=>x.trim()).map(x=>{const [email,...name]=x.split(',');return {email:normal(email),name:name.join(',').trim(),source:v.source}});
  if(!items.length||items.length>500||items.some(x=>!address(x.email)))throw Error('Check the list. Enter 1–500 valid addresses.');
  const res=await call('save_subscribers',{items,confirm_opt_in:v.consent==='on'});
  resetFilters('subscribers');await done(res.added+' added · '+res.skipped+' skipped.');
 });
}
async function changeSubscriber(email,status){
 if(!confirm(status==='subscribed'?'Do you have documented renewed permission from '+email+'?':'Mark '+email+' as '+status+'?'))return;
 await call('subscriber_status',{email,status,confirm_opt_in:status==='subscribed'});
 subSelection.clear();await refresh('Subscriber updated.');
}
const sources=[['all','All directory contacts'],['users','Users'],['leads','Leads'],['clients','Clients'],['unlinked','Unlinked customers'],['subscribers','Newsletters'],['sales','Sales associates']];
const sourceLabels={auth_user:'User',crm:'Lead',client:'Client',square_customer:'Square customer',square_record:'Square record',subscriber:'Subscriber',manual:'Manual'};
const subscriber=s=>({...s,source:'subscriber',id:s.email});
const recipientKey=p=>personKey(p)+'|'+normal(p.email);
const variableFields=['subject','body','button_label','button_url','footer'];
function compose(initial=null,records=[],forward=null){
 senderReady();
 if(initial)initial=editableTemplate(initial);
 if(auth(initial))throw Error('Authentication messages are managed by the sign-in service.');
 const newsletterOnly=isNews||marketing(initial)||!!forward?.newsletter;
 const selection=window.SHSelection.create(),known=new Map();
 let newsletter=newsletterOnly,source=newsletter?'subscribers':'all',q='',skip=0,rows=[],fetchId=0;
 const activeMailboxes=mailboxes();
 let draft={mailbox_email:activeMailboxes.some(([email])=>email===forward?.mailbox_email)?forward.mailbox_email:activeMailboxes[0][0],language:initial?.language||'en',template:forward?'':initial?key(initial):'',...Object.fromEntries(variableFields.map(k=>[k,initial?.[k]??(k==='footer'?defaultFooter(initial?.language):k==='body'?'{{greeting}} {{first_name}},\n\n':'')]))};
 let recips=[],attachments=(forward?.attachments||[]).map(a=>({...a})),delivery='review',when='',personal={},general={},defaults={...initial?.field_defaults},batchId=crypto.randomUUID(),previewIndex=0,fieldScope='auto';
 // Finance context stays recipient-specific, never a shared variable or an automatic send.
 let issued=null,paymentRequest=null;
 const financeTemplates=new Set(['paid','invoice','payment-reminder','payment-link-only']);
 const financeRecord=records.length===1&&records[0].source==='client'&&records[0].finance_context;
 const financeFields=financeRecord&&financeTemplates.has(financeRecord.template)&&initial?.preset_key===financeRecord.template?
  Object.fromEntries(Object.entries(financeRecord.values||{}).filter(([k,v])=>['amount_paid','reference','amount_due','due_date','invoice_number','payment_link'].includes(k)&&typeof v==='string'&&v.length<=2000)):{};
 if(Object.keys(financeFields).length)fieldScope='personal';
 const supportCode=params.get('support_code');if(/^[0-9A-F]{8}$/.test(supportCode||'')&&records.length===1&&records[0].support_code===supportCode)general.support_code=supportCode;
 let missed=0,duplicates=0;
 for(const p of records){
  const email=addresses(p)[0];
  if(!email){missed++;continue}
  const record={...p,email},k=recipientKey(record);
  selection.selected.add(k);known.set(k,record);
 }
 function chosen(){return [...selection.selected].map(k=>known.get(k)).filter(Boolean)}
 function selectionUI(){
  const items=chosen(),unique=dedup(items),ids=currentIds();
  for(const el of dialog.querySelectorAll('[data-person]')){
   const active=selection.selected.has(el.dataset.person);
   el.classList.toggle('sc-selected',active);el.querySelector('input').checked=active;
  }
  $('scPickAll').checked=ids.length>0&&ids.every(id=>selection.selected.has(id));
  $('scPickAll').indeterminate=!$('scPickAll').checked&&ids.some(id=>selection.selected.has(id));
  $('scPicked').textContent=unique.length+' private '+(unique.length===1?'message':'messages')+(items.length>unique.length?' · '+(items.length-unique.length)+' duplicate addresses excluded':'')+(missed?' · '+missed+' without email skipped':'');
  $('scChosen').innerHTML=items.map(p=>B('remove','x',p.email,'sc-small',recipientKey(p))).join('');
  icons();
 }
 const currentIds=()=>rows.filter(p=>p.email&&p.primary).map(recipientKey);
 async function loadPeople(){
  const token=++fetchId;
  $('scRows').innerHTML=empty('Loading contacts…','loader');
  $('scPaging').innerHTML='';rows=[];selectionUI();
  const filters={offset:skip,limit:100,query:q};
  const data=source==='subscribers'?await call('subscribers',{...filters,status:'subscribed'}):await directory('recipients',{source,...filters,hasEmail:false});
  if(token!==fetchId||!$('scRows'))return;
  const pageItems=source==='subscribers'?data.items.map(subscriber):data.items;
  rows=pageItems.flatMap(p=>{
   const choices=addresses(p);
   return choices.length?choices.map((email,i)=>({...p,email,primary:i===0})):[{...p,email:''}];
  });
  for(const item of rows)known.set(recipientKey(item),item);
  $('scRows').innerHTML=rows.map((p,index)=>{
   const k=recipientKey(p);
   const name=p.name||p.company||p.email||'Unnamed contact';
   const fix=['crm','client'].includes(p.source)?B('addEmail','mail-plus','Add email','sc-small',index):A('client-directory.html?source=all&query='+encodeURIComponent(p.id),'link','Link email','sc-small');
   return `<div class="sc-row ${p.email?'sc-selectable':'sc-danger'}" data-person="${esc(k)}"><input type="checkbox" aria-label="Select ${esc(p.email||name)}" ${p.email?'':'disabled'}><div class="sc-grow"><strong>${esc(name)}</strong><small>${esc(p.email||'No email linked')}${p.email&&!p.primary?' · Secondary':''}</small></div>${badge(sourceLabels[p.source]||p.source)}${p.email?'':fix}</div>`;
  }).join('')||empty('No matching contacts.','search');
  $('scRows').scrollTop=0;
  for(const el of $('scRows').querySelectorAll('.sc-selectable'))el.onclick=e=>{
   selection.click(el.dataset.person,rows.filter(p=>p.email).map(recipientKey),e);selectionUI();
  };
  $('scPaging').innerHTML=pager(data.total,skip,data.more??(skip+100<data.total),'people',pageItems.length);
  selectionUI();
 }
 function switchGroup(next){
  if(next===newsletter)return true;
  if(selection.selected.size&&!confirm('Newsletter sends use subscribed contacts only. Clear the current selection to switch groups?'))return false;
  selection.clear();newsletter=next;missed=0;
   if(!forward&&marketing(template(draft.template))!==newsletter)draft={...draft,template:'',subject:'',body:'',button_url:'',button_label:''};
  return true;
 }
 async function advance(){
   const selected=chosen();
   if(!selected.length)throw Error('Select at least one valid email address.');
   const verified=[],linked=selected.filter(p=>!['manual','subscriber'].includes(p.source));
   const matches=new Map();
   for(let i=0;i<linked.length;i+=100){
    const group=linked.slice(i,i+100).map(({source,id,email})=>({source,id,email}));
    const data=await directory('resolve-recipients',{recipients:group});
    for(const p of data.items)matches.set(personKey(p),p);
   }
   const invalid=[];
   for(const p of selected){
    if(['manual','subscriber'].includes(p.source)){verified.push(p);continue}
    const refreshed=matches.get(personKey(p));
    if(!refreshed||!addresses(refreshed).includes(p.email)){invalid.push(p.email);selection.selected.delete(recipientKey(p))}
    else verified.push({...refreshed,email:p.email});
   }
   if(invalid.length){if($('scPickAll'))selectionUI();throw Error(invalid.length+' changed or unlinked addresses removed. Review recipients again.')}
   recips=dedup(verified);duplicates=selected.length-recips.length;previewIndex=0;
   if(Object.keys(financeFields).length&&draft.template===(initial?key(initial):''))for(const p of recips)if(p.source==='client'&&p.id===records[0].id)personal[p.email]={...financeFields,...personal[p.email]};
   write();
 }
 async function people(){
   const form=modal(forward?'Forward message · Choose recipients':'Choose recipients',
   `${forward?help('Forwarding: '+forward.subject):''}<div class="sc-tools"><select id="scSource" aria-label="Recipient group">${opt(newsletterOnly?[['subscribers','Newsletter subscribers']]:sources,source)}</select>
  ${search('scFind','Search name, email or business',q)}${B('find','search','Search')}</div>
  <div id="scManual" class="sc-tools" ${newsletter?'hidden':''}><input type="text" id="scAddresses" aria-label="Additional email addresses" placeholder="Add addresses separated by commas">${B('manual','plus','Add')}</div>
  <div class="sc-pair">${check('Select page · primary addresses','all',false,'id="scPickAll"')}${B('clear','list-x','Clear selection','sc-small')}</div>
  <div class="sc-people" id="scRows"></div><div id="scPaging"></div>
  <div class="sc-pair"><strong id="scPicked"></strong>${help('Ctrl or ⌘ toggles a row. Shift selects a range.')}</div><div class="sc-chips" id="scChosen"></div>`,
  saveFoot('Write message','arrow-right'),async()=>{
   if(!newsletter&&$('scAddresses').value.trim())addManual();
   await advance();
  },true,async(a,id)=>{
   if(a==='find'){q=$('scFind').value;skip=0;await loadPeople()}
   if(a==='peopleprev'||a==='peoplenext'){skip+=a==='peopleprev'?-100:100;await loadPeople()}
   if(a==='clear'){selection.clear();missed=0;selectionUI()}
   if(a==='remove'){selection.selected.delete(id);selectionUI()}
   if(a==='manual')addManual();
   if(a==='addEmail'){
    const p=rows[Number(id)],email=normal(prompt('Email for '+(p.name||p.company||'this contact')));
    if(!email)return;
    if(!address(email))throw Error('Enter a valid email address.');
    await directory('add-email',{source:p.source,id:p.id,email});await loadPeople();
   }
  });
  function addManual(){
   const input=$('scAddresses'),emails=input.value.split(/[\s,;]+/).map(normal).filter(Boolean);
   if(!emails.length||emails.some(e=>!address(e)))throw Error('Check each address and separate them with commas.');
   for(const email of emails){
    const p={email,source:'manual',id:email},id=recipientKey(p);known.set(id,p);selection.selected.add(id);
   }
   input.value='';selectionUI();
  }
  $('scSource').onchange=e=>run(async()=>{
   const next=e.target.value;
   if(!switchGroup(next==='subscribers')){e.target.value=source;return}
   source=next;skip=0;q='';$('scFind').value='';$('scManual').hidden=newsletter;
   await loadPeople();
  });
  $('scPickAll').onchange=e=>{selection.setPage(currentIds(),e.target.checked);selectionUI()};
  form.onkeydown=e=>{
   if(e.key==='Enter'&&['scFind','scAddresses'].includes(e.target.id)){
    e.preventDefault();form.querySelector(e.target.id==='scFind'?'[data-sc="find"]':'[data-sc="manual"]').click();return
   }
   if((e.ctrlKey||e.metaKey)&&selection.key(e,currentIds()))selectionUI();
  };
  await loadPeople();
 }


 const fieldsFor=(p,v=draft)=>personVars(p,v.mailbox_email,{...general,...personal[p.email]},v.language,defaults);
 const current=()=>recips[previewIndex];
 const previewSelect=()=>select('Preview recipient','preview',recips.map((p,i)=>[i,p.email]),previewIndex,'id="scWho"');
 const back=(action,text)=>B(action,'arrow-left',text);
 const summary=()=>`<div class="sc-pair">${badge(recips.length+' private '+(recips.length===1?'message':'messages'))}${duplicates?badge(duplicates+' duplicate addresses excluded'):''}${newsletter?badge('Subscribed only'):''}</div>`;
 function write(){
  const recipient=recips.length===1?recips[0]:null;
  const clientId=recipient&&(recipient.source==='client'?recipient.id:recipient.client_id);
  const canGenerate=!newsletter&&!!clientId&&!financeFields.payment_link;
  const paymentPanel=canGenerate?`<div class="sc-field-panel"><div class="sc-pair"><strong>${I('link')} Payment link</strong><span id="scPaymentStatus" role="status">${issued?badge('Link created · awaiting payment','sc-good'):''}</span></div><div class="sc-grid">${input('Amount (USD)','payment_amount',paymentRequest?String(paymentRequest.amount_cents/100):'','number','min="0.01" max="10000" step="0.01"'+(paymentRequest?' readonly':''))}${input('Payment for','payment_purpose',paymentRequest?.purpose||'','text','maxlength="120"'+(paymentRequest?' readonly':''))}</div><div class="sc-pair">${B('generatePaymentLink','link',issued?'Insert payment link again':'Generate payment link','sc-primary')}${issued?B('copyPaymentLink','copy','Copy link','sc-small'):''}</div><small>Square checkout · no charge until the client pays.</small></div>`:'';
  const choices=languageMenus(templates.filter(t=>!t.archived&&!auth(t)&&marketing(t)===newsletter));
  let activeGroup=choices.find(f=>f.id===familyKey(template(draft.template)||{}));
   const form=modal(forward?'Forward message':newsletter?'Create newsletter':'Create message',summary()+
  `<div class="sc-grid"><div class="sc-stack">${mailboxOptions('From',draft.mailbox_email)}
  <div class="sc-grid">${select('Template','template_family',familyOptions(choices,'Write your own'),activeGroup?.id||'')}${select('Message language','message_language',languageOptions(activeGroup),draft.language)}</div><div id="scTranslationNotice" class="sc-help" role="status" hidden></div>
  ${paymentPanel}
   <div class="sc-field-panel"><h3>Customize message fields</h3>${help('Each placeholder has its own box. Names and linked details come from the selected profile.')}<div>${select('Apply changes to','field_scope',[['auto','Shared fields and linked profile details'],['personal','Only the preview recipient']],fieldScope,'id="scFieldScope"')}</div><div id="scCustomFields" class="sc-stack"></div></div>
  ${contentEditor(draft)}
  <label class="sc-label">Attachments<input type="file" multiple id="scFiles"></label>
  <div id="scAttached"></div>
  </div><div class="sc-stack">${previewSelect()}<div class="sc-preview-scroll" id="scRendered"></div>
  ${help('Each person receives a separate email. You can fill in the remaining fields before sending.')}</div></div>`,
  saveFoot('Personalize & review','arrow-right',back('people','Recipients')),async()=>{
   capture();validateButton(draft,true);
   if(!draft.subject.trim()||!draft.body.trim())throw Error('Enter a subject and a message.');
   if(paymentRequest&&!issued)throw Error('Retry payment-link generation before continuing.');
   review();
   },true,async (a,id)=>{
   if(a==='people'){if(paymentRequest)throw Error('This payment request is bound to the selected client. Close this draft to start a different recipient.');capture();await people()}
   if(a==='copyPaymentLink'&&issued)await navigator.clipboard.writeText(issued.url);
   if(a==='generatePaymentLink'){
    if(!canGenerate)throw Error('Select one linked client first.');
    capture();
    if(!paymentRequest){
     const amountText=form.elements.payment_amount.value,purpose=form.elements.payment_purpose.value.trim();
     if(!/^\d+(?:\.\d{1,2})?$/.test(amountText)||!purpose||purpose.length>120)throw Error('Enter a payment amount and what it is for.');
     const amount_cents=Math.round(Number(amountText)*100);
     if(!Number.isSafeInteger(amount_cents)||amount_cents<1||amount_cents>1000000)throw Error('Enter an amount from $0.01 to $10,000.00.');
     if(!confirm('Create a Square payment link for '+recipient.email+' for $'+(amount_cents/100).toFixed(2)+'? No email or charge yet.'))return;
     paymentRequest={request_id:crypto.randomUUID(),client_id:clientId,email:recipient.email,amount_cents,purpose};
     form.elements.payment_amount.readOnly=form.elements.payment_purpose.readOnly=true;
    }
    if(!issued){
     const result=await call('create',paymentRequest,'admin-client-payment-link');
     if(!result.url||result.request_id!==paymentRequest.request_id)throw Error('Payment link unavailable. Retry this request.');
     issued={url:result.url,email:recipient.email,clientId,amount:paymentRequest.amount_cents};
    }
    const url=issued.url;
    const payLabel=draft.language==='es'?'Pagar de forma segura':'Pay securely';
    const button=form.elements.button_url.value.trim();
    if(!button||button==='{{payment_link}}'||button===url){
     form.elements.button_url.value=url;form.elements.button_label.value=payLabel;
    }else if(!form.elements.body.value.includes(url)){
     form.elements.body.value=form.elements.body.value.trimEnd()+'\n\n['+payLabel+']('+url+')';
    }
    personal[recipient.email]={...personal[recipient.email],payment_link:url,amount_due:new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(issued.amount/100)};
    fieldSignature='';delivery='now';update();$('scPaymentStatus').innerHTML=badge('Link created · awaiting payment','sc-good');
    form.querySelector('[data-sc="generatePaymentLink"]').innerHTML=I('link')+'Insert payment link again';
    if(!form.querySelector('[data-sc="copyPaymentLink"]'))form.querySelector('[data-sc="generatePaymentLink"]').insertAdjacentHTML('afterend',B('copyPaymentLink','copy','Copy link','sc-small'));icons();
   }
   if(a==='clearFiles'){attachments=[];$('scFiles').value='';attached()}
   if(a==='removeFile'){attachments=attachments.filter((_,i)=>i!==Number(id));$('scFiles').value='';attached()}
  });
  dirty=true;
  function capture(){
   for(const k of [...variableFields,'mailbox_email'])draft[k]=form.elements[k].value;
   previewIndex=Number($('scWho').value);
  }
  let previousFamily=activeGroup?.id||'',fieldSignature='';
  const languageSelect=form.elements.message_language;
  const blankBody=language=>language==='es'?'{{greeting}}, {{first_name}}:\n\n':'{{greeting}} {{first_name}},\n\n';
  function translationNotice(message=''){
   const out=$('scTranslationNotice');out.textContent=message;out.hidden=!message;
  }
  function replaceText(t,language,preserveLink=false){
   const old=template(draft.template),next=t?editableTemplate(t):null;
   const customLink=preserveLink&&draft.button_url!==String(old?.button_url||'')?draft.button_url:null;
   for(const k of variableFields)form.elements[k].value=k==='button_url'&&customLink!==null?customLink:next?.[k]??(k==='footer'?defaultFooter(language):k==='body'?blankBody(language):'');
   draft.language=language;draft.template=t?key(t):'';defaults={...next?.field_defaults};fieldSignature='';
  }
  function edited(){
   const t=template(draft.template);
   const original=t?editableTemplate(t):null;
   return variableFields.some(k=>String(draft[k]??'')!==String(original?.[k]??(k==='footer'?defaultFooter(draft.language):k==='body'?blankBody(draft.language):'')));
  }
  form.elements.template_family.onchange=e=>{
   capture();
   if(previousFamily===e.target.value)return;
   const group=choices.find(f=>f.id===e.target.value),t=chooseLanguage(group,draft.language);
   if((draft.subject.trim()||edited())&&!confirm('Replace the current subject, message and button?')){
    e.target.value=previousFamily;return;
   }
   previousFamily=group?.id||'';activeGroup=group;
   const language=t?variantLanguage(t):draft.language;
   languageSelect.innerHTML=opt(languageOptions(group),language);languageSelect.value=language;
   replaceText(t,language);general={};personal={};translationNotice();update();
  };
  languageSelect.onchange=e=>{
   capture();
   const language=e.target.value,previousLanguage=draft.language;
   if(language===previousLanguage)return;
   const t=inLanguage(activeGroup,language);
   if(activeGroup&&!t){e.target.value=previousLanguage;return;}
   if(t){
    // Saved translation replaces template prose, not personalized recipient details.
    // Warn on unsaved text edits; no automatic translation of arbitrary custom text.
    if(edited()&&!confirm('Load the '+languageName(language)+' template? Edited message text will be replaced; recipient fields and custom button URL will be kept.')){
     e.target.value=previousLanguage;return;
    }
    replaceText(t,language,true);translationNotice();
   }else{
    if(draft.body===blankBody(previousLanguage))form.elements.body.value=blankBody(language);
    if(draft.footer===defaultFooter(previousLanguage))form.elements.footer.value=defaultFooter(language);
    draft.language=language;fieldSignature='';
    translationNotice('Write or paste your '+languageName(language)+' message. Custom text is not automatically translated.');
   }
   // User-provided data (names, codes, amounts, URLs, attachment list) is not translated.
   update();
  };
  function attached(){
   $('scAttached').innerHTML=attachments.length?attachments.map((a,i)=>row('paperclip',a.filename,'',B('removeFile','x','Remove','sc-small',i,'aria-label="'+esc('Remove '+a.filename)+'"'))).join('')+B('clearFiles','x','Remove all files','sc-small'):help('Up to 20 files, 10 MB total.');
   icons();
  }
  $('scFiles').onchange=e=>run(async()=>{
   const files=[...e.target.files];if(!files.length)return;
   const existing=forward?attachments:[];
   const bytes=existing.reduce((total,a)=>total+a.base64.length*3/4-(a.base64.endsWith('==')?2:a.base64.endsWith('=')?1:0),0);
   if(existing.length+files.length>20||bytes+files.reduce((total,f)=>total+f.size,0)>10*1024*1024||files.some(f=>!f.size)){
    e.target.value='';throw Error('Choose up to 20 non-empty files totaling 10 MB or less.');
   }
   const added=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve({filename:file.name,mimeType:file.type||'application/octet-stream',base64:reader.result.split(',')[1]});
    reader.onerror=()=>reject(Error('Could not read '+file.name));reader.readAsDataURL(file);
   })));
   attachments=[...existing,...added];e.target.value='';attached();
  });
  function update(event){
   capture();
   const el=event?.target,k=el?.dataset?.mergeField;
   if(k){
    if(el.dataset.scope==='shared'){if(optionalField(k)||el.value.trim())general[k]=optionalField(k)?emojiValue(el.value):el.value;else delete general[k]}
    else {personal[current().email]??={};if(optionalField(k)||el.value.trim())personal[current().email][k]=optionalField(k)?emojiValue(el.value):el.value;else delete personal[current().email][k]}
   }
   fieldScope=$('scFieldScope').value;
   const merge=tokens(draft),next=merge.join('|')+'|'+previewIndex+'|'+fieldScope;
   if(next!==fieldSignature){
    fieldSignature=next;
    const vars=fieldsFor(current());
    $('scCustomFields').innerHTML=merge.length?merge.map(k=>{
     if(identityFields.has(k))return `<label class="sc-label">${esc(label(k))}<input readonly value="${esc(vars[k])}"><small>Linked to the selected address or sending mailbox.</small></label>`;
     const profile=(nameKeys.includes(k)||['company_name','phone','domain','website_url','preview_url'].includes(k));
     const scope=profile||fieldScope==='personal'?'personal':'shared';
     const currentValue=scope==='personal'?vars[k]:(general[k]??defaults[k]??(k==='greeting'?vars[k]:''));
     return fieldBox(k,currentValue,`data-merge-field="${esc(k)}" data-scope="${scope}"`,vars[k]||'Enter a value')+
      help(scope==='personal'?'For '+current().email:'Applies to all recipients; individual overrides are available in Review.');
    }).join(''):help('Insert a field to customize its value.');
   }
   $('scRendered').innerHTML=preview(draft,fieldsFor(current()),newsletter);
  }
  $('scWho').onchange=()=>update();
  $('scFieldScope').onchange=()=>update();
  attached();wireEditor(form,update);
 }
 const missing=p=>tokens(draft).filter(k=>!optionalField(k)&&!String(fieldsFor(p)[k]||'').trim());
 const me=window.steadyHandsAdminSession.user.email;
 function review(){
  const merge=tokens(draft),shared=merge.filter(k=>!optionalField(k)&&!identityFields.has(k)&&!(nameKeys.includes(k)||['company_name','phone','domain','website_url','preview_url'].includes(k)));
  const form=modal('Review private messages',summary()+
  `<div class="sc-grid"><div class="sc-stack"><div><h3>Delivery</h3>${help('From '+draft.mailbox_email)}${attachments.length?help('Files · '+attachments.map(a=>a.filename).join(', ')):''}</div>
  ${select('Action','delivery',[['review','Submit for approval'],['draft','Save drafts'],['now','Send now'],['later','Schedule delivery']],delivery)}
  <div id="scTime">${input('Send in local time · '+Intl.DateTimeFormat().resolvedOptions().timeZone,'when',when,'datetime-local')}</div>
  ${shared.length?`<h3>Shared fields</h3>${shared.map(k=>input(label(k),'global_'+k,general[k]??defaults[k]??(k==='greeting'?greetingDefault(draft.language):''),'text','maxlength="2000"')).join('')}`:''}
  <div id="scOutstanding"></div>
  ${previewSelect()}<div id="scPersonal" class="sc-stack"></div>
  </div><div class="sc-stack"><h3>Final preview</h3><div id="scRendered" class="sc-preview-scroll"></div>
  ${help('Addresses are checked again at delivery. Unsubscribed, blocked or unlinked recipients may be skipped.')}
  ${issued?'':B('test','flask-conical','Send a test to '+me)}</div></div>`,
  saveFoot('Continue','check',back('write','Edit message')),()=>deliver(false),true,async a=>{
   if(a==='write')write();
   if(a==='test')await deliver(true);
   if(a==='missing'){previewIndex=recips.findIndex(p=>missing(p).length);$('scWho').value=previewIndex;renderFields()}
  });
  dirty=true;
  function draw(){
   $('scRendered').innerHTML=preview(draft,fieldsFor(current()),newsletter);
   const count=recips.filter(p=>missing(p).length).length;
   $('scOutstanding').innerHTML=count?badge(count+' with missing fields','sc-warn')+' '+B('missing','arrow-right','Find missing','sc-small'):badge('All fields filled','sc-good');
   icons();
  }
  function renderFields(){
   const p=current();
   const vars=fieldsFor(p);
   const custom=merge.filter(k=>!identityFields.has(k));
   $('scPersonal').innerHTML=custom.length?`<h3>For this recipient</h3>${custom.map((k,i)=>fieldBox(k,vars[k]||'',`data-variable="${esc(k)}"`)).join('')}`:'';
   draw();
  }
  function method(){
   delivery=form.elements.delivery.value;when=form.elements.when.value;
   $('scTime').hidden=delivery!=='later';form.elements.when.required=delivery==='later';
   const [icon,title]=({now:['send','Queue delivery'],later:['calendar-clock','Schedule'],review:['list-checks','Submit for approval'],draft:['save','Save drafts']})[delivery];
   form.querySelector('[type="submit"]').innerHTML=I(icon)+esc(title);icons();
  }
  form.elements.delivery.onchange=method;
  form.elements.when.oninput=method;
  $('scWho').onchange=e=>{previewIndex=Number(e.target.value);renderFields()};
  form.addEventListener('input',e=>{
   const k=e.target.dataset.variable;
   if(k){personal[current().email]??={};if(optionalField(k)||e.target.value.trim())personal[current().email][k]=optionalField(k)?emojiValue(e.target.value):e.target.value;else delete personal[current().email][k];draw()}
   if(e.target.name.startsWith('global_')){const k=e.target.name.slice(7);if(e.target.value.trim())general[k]=e.target.value;else delete general[k];renderFields()}
  });
  wireEmojiChoices(form);method();renderFields();
 }
 async function deliver(test){
  if(issued){
   if(test||recips.length!==1||recips[0].email!==issued.email||(recips[0].source==='client'?recips[0].id:recips[0].client_id)!==issued.clientId)throw Error('Payment links can only be sent to their verified client recipient.');
   const v=fieldsFor(recips[0]);
   if(![fill(draft.body,v),fill(draft.button_url,v)].some(s=>s.includes(issued.url)))throw Error('Reinsert the generated payment link into the message before sending.');
  }
  const audience=test?[current()]:recips;
  const status=test||delivery==='later'||delivery==='now'?'queued':delivery;
  const due_at=!test&&delivery==='later'?iso(when):null;
  if(!test&&delivery==='later'&&(!due_at||new Date(due_at)<=new Date()))throw Error('Choose a future date and time.');
  const recipients=audience.map(p=>{
   const vars=fieldsFor(p);
   if(status!=='draft'&&missing(p).length)throw Error('Fill in '+missing(p).map(label).join(', ')+' for '+p.email+'.');
   validateButton({button_label:fill(draft.button_label,vars),button_url:fill(draft.button_url,vars)},status==='draft');
   const variables=Object.fromEntries(tokens(draft).filter(k=>optionalField(k)||Object.hasOwn(vars,k)&&vars[k]).map(k=>[k,vars[k]]));
   return test?{email:me,source:'test',variables}:{email:p.email,source:p.source,id:p.id,variables};
  });
  const operation={now:'Queue immediate delivery',later:'Schedule delivery for '+stamp(due_at),draft:'Save drafts',review:'Submit for approval'}[delivery];
  if(!confirm(test?'Send one private test to '+me+' using the selected preview?':operation+' for '+recipients.length+' unique addresses from '+draft.mailbox_email+'?'))return;
  const size=chunkSize(draft,attachments,recipients);
  const payload={...draft,batch_id:test?crypto.randomUUID():batchId,template_id:template(draft.template)?.id,status,due_at,newsletter,test,attachments};
  delete payload.template;
  let queued=0,skipped=0;
  for(let start=0;start<recipients.length;start+=size){
   try{
    const result=await call('queue_batch',{...payload,recipients:recipients.slice(start,start+size)});
    queued+=result.queued;skipped+=result.skipped;
   }catch(e){
    throw Error(e.message+' '+queued+' confirmed saved so far. Check All messages before retrying. Existing copies in this batch will be skipped.');
   }
  }
  if(test){alert(queued?'Test queued for '+me+'. Check Sent for final delivery.':'Test skipped. Check the recipient status.');return}
  subSelection.clear();
  resetFilters(status==='queued'?'all':status);
  if(isWelcome)tab='templates';
  await done(queued+' '+(status==='queued'?'queued':status==='draft'?'drafts saved':'submitted for review')+' · '+skipped+' skipped. Check All messages for individual results.');
 }
 if(params.get('draft')==='1'&&records.length===1&&chosen().length===1&&!newsletter)return advance().catch(()=>people());
 return people();
}
function resetFilters(next){
 tab=next;offset=0;query='';ruleSearch='';ruleStatus='all';rulePage=0;period='all';from=to='';subscriberStatus='all';subSelection.clear();view.onkeydown=null;
}
async function handle(a,id){
 const t=template(selected),r=state.rules.find(x=>x.id===id),j=state.jobs.find(x=>x.id===id);
 switch(a){
  case 'tab':hideTemplate();resetFilters(id);return refresh();
  case 'refresh':return refresh();
  case 'search':return applyQuery();
  case 'prev':case 'next':offset+=a==='prev'?-100:100;subSelection.clear();return refresh();
  case 'rulePrev':rulePage=Math.max(0,rulePage-1);return rules();
  case 'ruleNext':rulePage++;return rules();
  case 'newTemplate':return editTemplate();
  case 'editTemplate':return editTemplate(t);
  case 'duplicate':return editTemplate(t,true);
  case 'archive':return archiveTemplate(t);
  case 'reset':
   if(!confirm('Replace your saved edits with the original template?'))return;
   await call('save_template',{...presets.templates.find(x=>key(x)===selected),id:t.id});return done('Original template restored.');
  case 'pick':return showTemplate(template(id));
  case 'closePreview':return hideTemplate();
  case 'previewTab':previewTab=id;return showTemplate(t,false);
  case 'libraryMode':libraryMode=id;category='';term='';libraryPage=0;hideTemplate();storePrefs();return libraryView();
  case 'folder':category=id;term='';libraryPage=0;hideTemplate();storePrefs();return libraryView();
  case 'favorite':prefs.favorites=prefs.favorites.includes(id)?prefs.favorites.filter(x=>x!==id):[id,...prefs.favorites];storePrefs();return listTemplates();
  case 'templatePage':libraryPage+=Number(id);hideTemplate();return listTemplates();
  case 'syncLibrary':return pullPrefs();
  case 'createFolder':{
   const name=String(prompt('Folder name')||'').trim().slice(0,65);
   if(!name||availableFolders(libraryFamilies()).some(k=>normal(folderName(k))===normal(name)))return;
   prefs.folders.push(name);category=name;term='';libraryMode='all';libraryPage=0;hideTemplate();storePrefs();return libraryView();
  }
  case 'saveOrganize':{
   const id=familyKey(t),folder=$('scOrganizeFolder').value;if(folder===t.category)delete prefs.placements[id];else prefs.placements[id]=folder;
   prefs.tags[id]=$('scOrganizeTags').value.split(',').map(v=>v.trim().slice(0,32)).filter(Boolean).slice(0,8);
   storePrefs();return listTemplates();
  }
  case 'editFields':return editTemplate(t,false,true);
  case 'use':return compose(t);
  case 'compose':return compose();
  case 'newMailbox':return editMailbox();
  case 'editMailbox':return editMailbox(state.mailboxes.find(m=>m.email===id));
  case 'testMailbox':await call('test_mailbox',{mailbox_email:id});return refresh('IMAP connection verified.');
  case 'newRule':return editRule();
  case 'editRule':return editRule(r);
  case 'presetRule':return editRule(presets.rules.find(x=>x.preset_key===id));
  case 'toggle':
   if(!confirm((r.enabled?'Pause ':'Enable ')+r.name+'? '+(!r.enabled&&r.delivery_mode==='auto'?'This may send messages automatically.':'')))return;
   if(!r.enabled){
    const b=state.mailboxes.find(m=>m.email===r.mailbox_email&&m.active);
    if(!b)throw Error('Choose an active mailbox before enabling.');
    const external=['event','followup'].includes(r.trigger_type)&&!connectedEvents.has(r.event_type);
    if(external&&!confirm('This event has no verified built-in producer. Enable only if your authorized integration emits this exact event. Continue?'))return;
    if(r.delivery_mode==='auto'&&!confirm('Automatically send future eligible messages without manual review? The existing queue and recipient checks still apply.'))return;
   }
   await call('toggle_rule',{id,enabled:!r.enabled});return refresh('Automation updated.');
  case 'retire':
   if(!confirm('Retire this rule and cancel pending messages generated by it?'))return;
   await call('delete_rule',{id});return refresh('Rule retired.');
  case 'inspect':return inspect(j);
   case 'forward':return forwardJob(j);
  case 'editJob':return editJob(j);
  case 'cancel':case 'approve':case 'send_now':return manageJob(j,a);
  case 'import':return importSubscribers();
  case 'writeSubs':return compose(null,subscriberItems().filter(s=>subSelection.selected.has(s.email)).map(subscriber));
  case 'unsubscribe':case 'bounce':case 'resubscribe':return changeSubscriber(id,{unsubscribe:'unsubscribed',bounce:'bounced',resubscribe:'subscribed'}[a]);
  default:if(dialog.open&&localClick)return localClick(a,id);
 }
}
function click(e){
 const el=e.target.closest('button[data-sc]');
 if(!el||el.disabled)return;
 e.preventDefault();
 if(el.dataset.sc==='close')return close();
 run(()=>handle(el.dataset.sc,el.dataset.value));
}
document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&!dialog.open&&selected&&$('scPreview')&&!$('scPreview').hidden)hideTemplate()});
actions.addEventListener('click',click);
$('scRoot').addEventListener('click',click);
function init(){
 run(async()=>{
  try{await refresh()}catch(e){
   if(!view.innerHTML)view.innerHTML=`<section class="sc-panel">${head('Could not load communications',B('refresh','refresh-cw','Retry'))}</section>`;
   icons();throw e;
  }
 });
}
if(window.steadyHandsAdminSession)init();else window.addEventListener('steadyhands:admin-ready',init,{once:true});
})();

