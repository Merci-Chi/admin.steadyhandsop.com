/* Shared explicit client linking. Never infer a relationship from a name/email. */
(function(root){'use strict';
const d=root.document;if(!d)return;
const db=()=>root.steadyHandsCRMClient;
const routes={agreements:'client-documents',portal_agreement_signatures:'client-documents',portal_project_agreements:'client-documents',payments:'finance-payments',portal_manual_payments:'finance-payments',square:'finance-payments',resource_orders:'finance-payments',subscription:'finance-subscriptions',crm:'leads',requests:'requests',website_requests:'requests',portal_service_requests:'requests',preview_developer_requests:'developer-requests',preview_requests:'requests',development_requests:'develop',sh_email_support_tickets:'support-tickets',sh_consultation_bookings:'bookings',outreach_tasks:'tasks',callcenter_scheduled_calls:'company-calendar',sh_pipeline_records:'pipeline',portal_website_projects:'clients',contact_requests:'requests',sh_email_jobs:'email-center',admin_client_websites:'client-websites',callcenter_commissions:'payouts'};
const labels={agreements:'CRM agreement',portal_agreement_signatures:'Portal signature',portal_project_agreements:'Project signature',payments:'Payment',portal_manual_payments:'Manual payment',square:'Checkout',resource_orders:'Shop order',subscription:'Subscription',crm:'Lead',requests:'Request',website_requests:'Website request',portal_service_requests:'Portal request',preview_developer_requests:'Developer request',preview_requests:'Preview request',development_requests:'Development request',sh_email_support_tickets:'Support ticket',sh_consultation_bookings:'Booking',outreach_tasks:'Task',callcenter_scheduled_calls:'Scheduled call',sh_pipeline_records:'Pipeline record',portal_website_projects:'Portal project',contact_requests:'Contact request',sh_email_jobs:'Email job',admin_client_websites:'Website',callcenter_commissions:'Commission',square_customer:'Square customer'};
const node=(tag,cls,text)=>{const e=d.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
const btn=(label,fn,cls='ops-btn')=>{const b=node('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;};
const anchor=(label,href)=>{const a=node('a','ops-btn',label);a.href=href;return a;};
const clientUrl=id=>'clients.html?client='+encodeURIComponent(id);
const recordUrl=(type,id)=>routes[type]?routes[type]+'.html?'+(type==='outreach_tasks'?'task':'record')+'='+encodeURIComponent(type==='website_requests'?'website:'+id:type==='portal_service_requests'?'portal:'+id:id):null;
const name=c=>c.company_name||c.contact_name||c.email||'Unnamed client';
async function call(fn,body){const {data,error}=await db().functions.invoke(fn,{body});if(error){let message;try{message=(await error.context?.json())?.error}catch{}throw Error(message||'Request could not be confirmed. Try again.');}if(!data||data.error)throw Error(data?.error||'Request could not be confirmed.');return data;}
const directory=(action,extra)=>call('admin-client-directory',{action,...extra});
async function clients(){let all=[];for(let off=0;;off+=200){const {data,error}=await db().from('admin_client_records').select('id,company_name,contact_name,email').is('deleted_at',null).order('id').range(off,off+199);if(error)throw error;all.push(...data);if(data.length<200)return all.sort((a,b)=>name(a).localeCompare(name(b)));}}
function dialog(title){const dlg=node('dialog','sh-link-dialog'),panel=node('div','sh-link-panel'),head=node('header','sh-link-header'),content=node('div','sh-link-body'),status=node('p','sh-link-status');status.setAttribute('role','status');head.append(node('h2','',title),btn('Close',()=>dlg.close()));panel.append(head,content,status);dlg.append(panel);d.body.append(dlg);dlg.addEventListener('close',()=>dlg.remove(),{once:true});dlg.showModal();return {dlg,content,status};}
const identityType=t=>['crm','square_customer'].includes(t);
async function open({type,id,onChange}){
 if(!type||!id)return;
 if(type==='sh_pipeline_records'&&root.document.documentElement.dataset.adminPage!=='pipeline'){const href=recordUrl(type,id);if(root.steadyHandsWorkspaceHost)root.steadyHandsWorkspaceHost.navigateFrom(root,href);else root.location.href=href;return;}
 const {dlg,content,status}=dialog('Link to client');status.textContent='Checking record and existing links…';
 try{
  const [res,people]=await Promise.all([directory('record-context',{type,id:String(id)}),clients()]);if(!dlg.open)return;
  const c=res.context;if(!c)throw Error('Record could not be verified.');
  status.textContent='';content.append(node('strong','sh-link-record',c.title),node('small','ops-muted',labels[type]||type));
  const current=(c.client_ids||[]).map(x=>people.find(p=>p.id===x)).filter(Boolean);
  if(current.length){const list=node('div','sh-link-current');list.append(node('strong','',current.length>1?'Conflicting verified links':'Current client'));for(const p of current)list.append(anchor(name(p),clientUrl(p.id)));content.append(list);}
  if(c.trashed){status.textContent='Restore this record before linking it.';return;}
  if(c.explicit_client_id){content.append(btn('Unlink record',async()=>{if(!root.confirm('Remove this manual association? The original record and any verified account relationships are preserved.'))return;await save('record-unlink',c.explicit_client_id);},'ops-btn ops-red'));}
  if(current.length>1){status.textContent='Resolve the conflicting existing links before assigning another client.';return;}
  if(current.length===1&&!c.explicit_client_id&&identityType(type)){status.textContent='Already linked. Manage the verified identity in the client profile.';return;}
  let picked=current[0]?.id||'';
  const label=node('label','','Find existing client'),search=node('input');search.type='search';search.placeholder='Search company, contact or email';label.append(search);
  const select=node('select');select.size=5;select.setAttribute('aria-label','Select client');
  const draw=()=>{const q=search.value.trim().toLowerCase();select.replaceChildren();for(const p of people.filter(x=>[name(x),x.contact_name,x.email].join(' ').toLowerCase().includes(q))){const o=node('option','',name(p)+(p.contact_name&&p.contact_name!==name(p)?' · '+p.contact_name:'')+(p.email?' · '+p.email:''));o.value=p.id;o.selected=p.id===picked;select.append(o);}};
  search.oninput=draw;select.onchange=()=>{picked=select.value;link.disabled=!picked;};draw();
  const link=btn(current.length?'Confirm client link':'Link record',()=>save('record-link',picked),'ops-btn primary');link.disabled=!picked;content.append(label,select,link);
  if(!people.length)status.textContent='Create a client in All Clients first.';
  async function save(action,clientId){if(!clientId)return;const buttons=[...content.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);status.textContent='Saving…';try{
    if(action==='record-link'&&identityType(type)){await directory('attach',{source:type,id:String(id),clientId});}
    else await directory(action,{type,id:String(id),clientId});
    if(dlg.open)dlg.close();if(onChange)await onChange();
   }catch(e){status.textContent=e.message;buttons.forEach(b=>b.disabled=false);}}
 }catch(e){status.textContent=e.message||'Unable to load client relationships.';}
}
function mount(host,options){if(!host||!options?.id||!options?.type)return;const holder=node('div','sh-link-inline');const b=btn('Link to client',()=>open({...options,onChange:async()=>{b.lastChild.textContent='Manage client link';if(options.onChange)await options.onChange();}}));const i=node('i');i.setAttribute('data-lucide','link');b.prepend(i);holder.append(b);host.append(holder);root.lucide?.createIcons();}
async function recordsFor(clientId,host,types=null){if(!host)return;host.replaceChildren(node('p','ops-muted','Loading linked records…'));try{
 const rows=[];for(let off=0;;off+=100){const {data,error}=await db().from('admin_client_record_links').select('record_type,record_id,linked_at').eq('client_id',clientId).order('record_type').order('record_id').range(off,off+99);if(error)throw error;rows.push(...data);if(data.length<100)break;}
 if(types)rows.splice(0,rows.length,...rows.filter(r=>types.includes(r.record_type)));if(!host.isConnected)return;host.replaceChildren();const title=node('h3','','Manually linked records');host.append(title);
 if(!rows.length){host.append(node('p','ops-muted','No manually linked records. Use Link to client on a selected record.'));return;}
 const filter=node('input');filter.type='search';filter.placeholder='Search connected records';const list=node('div','sh-linked-list');host.append(filter,list);
 const details=[];for(let i=0;i<rows.length;i+=12){const batch=await Promise.all(rows.slice(i,i+12).map(async r=>{try{return {...r,context:(await directory('record-context',{type:r.record_type,id:r.record_id})).context};}catch{return {...r,unavailable:true};}}));details.push(...batch);}
 const draw=()=>{if(!host.isConnected)return;list.replaceChildren();const q=filter.value.toLowerCase();for(const r of details.filter(r=>!r.context?.trashed&&[r.context?.title,labels[r.record_type],r.record_id].join(' ').toLowerCase().includes(q))){const line=node('div','ops-row'),info=node('div');info.append(node('strong','',r.context?.title||'Source unavailable'),node('small','',labels[r.record_type]||r.record_type));line.append(info);const actions=node('div','ops-actions');const url=recordUrl(r.record_type,r.record_id);if(url)actions.append(anchor('Open',url));actions.append(btn('Manage link',()=>open({type:r.record_type,id:r.record_id,onChange:()=>recordsFor(clientId,host,types)})));line.append(actions);list.append(line);}if(!list.children.length)list.append(node('p','ops-muted','No matching active records.'));};filter.oninput=draw;draw();
 }catch(e){host.replaceChildren(node('p','ops-muted','Linked records unavailable. Refresh and retry.'));}}
function agreementTrash(records,restore,onChange){if(!records.length||records.length>100){root.alert('Select 1–100 agreements.');return;}const {dlg,content,status}=dialog(restore?'Restore agreements':'Move agreements to Trash');const form=node('form','sh-link-password');form.append(node('p','',records.length+' agreement'+(records.length===1?'':'s')+(restore?' will return to the document library.':' will be removed from the active admin library. Stored signatures and billing history remain intact.')));const label=node('label','','Existing master password'),password=node('input');password.type='password';password.autocomplete='current-password';password.required=true;password.maxLength=256;label.append(password);const submit=node('button',restore?'ops-btn primary':'ops-btn ops-red',restore?'Restore':'Move to Trash');submit.type='submit';form.append(label,submit);content.append(form);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;status.textContent='Verifying…';const secret=password.value;password.value='';try{const res=await call('admin-secret-vault',{action:restore?'agreement-restore':'agreement-trash',masterPassword:secret,records});if(res.count!==records.length)throw Error('Change not confirmed. Refresh the library.');dlg.close();await onChange?.();}catch(e){status.textContent=e.message;submit.disabled=false;password.focus();}};password.focus();}
root.SHClientLinks={mount,open,recordsFor,agreementTrash};
})(window);
