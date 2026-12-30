/* Selected sales-associate profile. Shared caller-ID assignment is authoritative.
   Existing admin authorization, RLS and protected RPCs remain in force. */
(()=>{
'use strict';
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=v=>v?new Date(v).toLocaleString([],{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Not recorded';
const label=v=>String(v??'').replace(/_/g,' ').replace(/^./,v=>v.toUpperCase());
const client=()=>window.steadyHandsCRMClient;
const name=u=>u.display_name||u.email||'Sales associate';
const disabled=u=>!!u.disabled_at||u.permission_active===false;
const role=u=>String(u.role).toUpperCase()==='SALES'?'Sales Associate':label(String(u.role||'USER').toLowerCase())+' + Sales';
const agreement=u=>u.agreement_basis==='hourly'?'Hourly':u.agreement_basis==='commission'?'Commission':u.agreement_unavailable?'Unavailable':'Not assigned';
const i=n=>'<i data-lucide="'+n+'" aria-hidden="true"></i>';
const button=(title,action,kind='',icon='')=>'<button type="button" class="ap-button '+kind+'" data-action="'+action+'">'+(icon?i(icon):'')+e(title)+'</button>';
const badge=(v,kind='')=>'<span class="ap-badge '+kind+'">'+e(v)+'</span>';
const copy=(value,labelText='value')=>value===null||value===undefined||value===''?'':'<button type="button" class="ap-copy" data-copy="'+e(value)+'" aria-label="Copy '+e(labelText)+'" title="Copy '+e(labelText)+'">'+i('copy')+'<span>Copy</span></button>';
const field=(key,val,kind='',canCopy=true)=>'<div class="ap-row"><span>'+e(key)+'</span><div class="ap-value">'+(kind?badge(val,kind):'<strong>'+e(val)+'</strong>')+(canCopy?copy(typeof canCopy==='string'?canCopy:val,key):'')+'</div></div>';
const metric=(key,val)=>'<div class="ap-metric"><span>'+e(key)+'</span><div><strong>'+e(val)+'</strong>'+copy(val,key)+'</div></div>';
const section=(title,body,action='')=>'<section class="ap-section"><div class="ap-section-head"><h3>'+e(title)+'</h3>'+action+'</div>'+body+'</section>';
const options=(items,selected)=>items.map(([v,t])=>'<option value="'+e(v)+'"'+(String(v)===String(selected??'')?' selected':'')+'>'+e(t)+'</option>').join('');
const pending=()=>'<p class="ap-muted" role="status">Loading…</p>';
const unavailable=()=>'<p class="ap-muted" role="status">Could not load this information. Refresh to try again.</p>';
const tabs=[['overview','Overview','user-round'],['account','Account','shield-check'],['calling','Calling','phone'],['onboarding','Onboarding','clipboard-check'],['tasks','Tasks','list-checks']];
let active=null;
const check=(ctx)=>active===ctx&&ctx.host.current()&&ctx.root.isConnected;
const viewCurrent=(ctx,version)=>check(ctx)&&ctx.version===version;
const icons=()=>window.lucide?.createIcons();
const result=async p=>{const r=await p;if(r.error)throw r.error;return r.data;};
const one=(table,fields,id)=>result(client().from(table).select(fields).eq('user_id',id).maybeSingle());
const rows=(ctx,table,fields,key='user_id',order='id')=>ctx.host.readRows(client(),table,fields,q=>q.eq(key,ctx.u.user_id),order);
const latest=(list,key)=>list.reduce((a,r)=>r[key]&&(!a||new Date(r[key])>new Date(a[key]))?r:a,null);
const done=t=>['done','completed'].includes(t.status);
const phoneLabel=p=>p?.number?.phone_number?((window.SHPhone?.format||String)(p.number.phone_number)+(p.number.active===false?' · Inactive':'')):p?.assignment?'Assigned number unavailable':'Unassigned';
const callingLabel=p=>p?.mode==='restricted'?'Blocked':p?.mode==='delayed'?'Allowed · preparation delay':'Allowed';
const onboardLabel=r=>r?.completed_at||['complete','completed'].includes(r?.status)?'Complete':r?label(r.status||'Incomplete'):'Not started';
const time=n=>Math.floor(n/3600)+'h '+Math.floor(n%3600/60)+'m';
async function phone(id){
  const assignment=await one('callcenter_phone_assignments','phone_number_id',id);
  const number=assignment?.phone_number_id?await result(client().from('callcenter_phone_numbers').select('id,phone_number,label,active').eq('id',assignment.phone_number_id).maybeSingle()):null;
  return {assignment,number};
}
async function policy(id){return one('associate_calling_policies','mode,delay_min,delay_max,slow_bias',id);}
async function onboarding(id){return one('sh_employee_onboarding','status,agreement_status,signature_name,agreed_at,completed_at,submitted_at,step',id);}
async function tasks(ctx){return rows(ctx,'outreach_tasks','id,title,notes,status,priority,due_at,created_at','assigned_to');}
async function copyText(v){
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(v);return;}}catch{}
  const area=document.createElement('textarea');area.value=v;area.style.cssText='position:fixed;opacity:0;top:0;left:0;';document.body.append(area);area.select();
  try{if(!document.execCommand('copy'))throw Error('Clipboard unavailable');}finally{area.remove();}
}
async function invoke(action,body){
  const r=await client().functions.invoke('admin-salesperson-accounts',{body:{action,...body}});
  if(r.error){let msg='';try{msg=(await r.error.context?.json())?.error||'';}catch{}throw Error(msg||r.error.message);}
  if(!r.data?.ok)throw Error(r.data?.error||'Account service did not confirm success.');
  return r.data;
}
function header(ctx){
  const u=ctx.u, initials=name(u).trim().split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase();
  ctx.root.querySelector('.ap-header').innerHTML='<span class="admin-user-avatar">'+e(initials)+'</span><div class="ap-person"><div class="ap-name"><h2>'+e(name(u))+'</h2>'+copy(name(u),'name')+'</div><p>'+e(role(u))+'</p><div class="ap-email">'+e(u.email||'')+copy(u.email,'email')+'</div></div>'+badge(disabled(u)?'Disabled':'Active',disabled(u)?'gray':'good')+button('Close','close','','x');
  icons();
}
function status(ctx,msg,error=false){if(!check(ctx))return;const out=ctx.root.querySelector('.ap-status');out.textContent=msg;out.classList.toggle('ap-error',error);}
function view(ctx,tab){
  if(!check(ctx))return;
  ctx.tab=tab;const version=++ctx.version;
  for(const el of ctx.root.querySelectorAll('[data-tab]')){const chosen=el.dataset.tab===tab;el.setAttribute('aria-selected',String(chosen));el.tabIndex=chosen?0:-1;}
  const slot=ctx.root.querySelector('.ap-body');slot.innerHTML=pending();slot.setAttribute('aria-labelledby','ap-tab-'+tab);
  status(ctx,'');
  const update=html=>{if(viewCurrent(ctx,version)){slot.innerHTML=html;icons();}};
  const renderers={overview,account,calling,onboardingView,tasksView};
  Promise.resolve(renderers[tab==='onboarding'?'onboardingView':tab==='tasks'?'tasksView':tab](ctx,update,version)).catch(err=>{if(viewCurrent(ctx,version)){update(unavailable());status(ctx,err.message||String(err),true);}});
}
async function overview(ctx,update,version){
  const u=ctx.u,id=u.user_id;
  const info=section('Associate information',field('Email',u.email||'Not recorded','',!!u.email)+(u.phone?field('Contact phone',(window.SHPhone?.format||String)(u.phone)):'')+field('Role',role(u))+field('Work agreement',agreement(u)))+section('Sales & payouts','<div class="ap-actions"><a class="ap-button" href="deals.html?user='+encodeURIComponent(id)+'">'+i('handshake')+' Deals</a><a class="ap-button" href="payouts.html?user='+encodeURIComponent(id)+'">'+i('circle-dollar-sign')+' Payouts</a></div>');
  update(info+section('Activity',pending())+section('Work setup',pending()));
  const [calls,logins,assigned,access,onb,taskList]=await Promise.allSettled([
    rows(ctx,'callcenter_call_activity','duration_seconds,created_at'),
    rows(ctx,'callcenter_login_activity','signed_in_at','user_id','id'),
    phone(id),policy(id),onboarding(id),tasks(ctx)
  ]);
  if(!viewCurrent(ctx,version))return;
  const val=(r,f)=>r.status==='fulfilled'?f(r.value):'Unavailable';
  const latestCall=val(calls,r=>[latest(r,'created_at')?.created_at,u.last_call_at].filter(Boolean).sort((a,b)=>new Date(b)-new Date(a))[0]);
  if(calls.status==='fulfilled'&&latestCall){u.last_call_at=latestCall;ctx.host.change();}
  update(info+section('Activity','<div class="ap-metrics">'+metric('Last sign-in',val(logins,r=>fmt(latest(r,'signed_in_at')?.signed_in_at)))+metric('Last call',calls.status==='fulfilled'?fmt(latestCall):'Unavailable')+metric('Recorded calls',val(calls,r=>r.length))+metric('Connected time',val(calls,r=>time(r.reduce((sum,c)=>sum+Math.max(0,Number(c.duration_seconds)||0),0))))+'</div>')+
    section('Work setup',field('Assigned outbound number',val(assigned,phoneLabel),'',assigned.status==='fulfilled'&&(assigned.value.number?.phone_number||false))+field('Calling access',val(access,callingLabel),access.status==='fulfilled'?(callingLabel(access.value)==='Blocked'?'warn':'good'):'gray')+field('Onboarding',val(onb,onboardLabel),onb.status==='fulfilled'&&onboardLabel(onb.value)==='Complete'?'good':'gray')+field('Open tasks',val(taskList,r=>r.filter(t=>!done(t)).length)) ));
}
async function account(ctx,update){
  const u=ctx.u;
  const permission=await Promise.allSettled([result(client().rpc('team_performance_access',{p_user_id:u.user_id}))]);
  const available=permission[0].status==='fulfilled';
  update(section('Access & security',field('Account status',disabled(u)?'Disabled':'Active',disabled(u)?'gray':'good')+field('Permission role',role(u))+'<div class="ap-actions">'+button(disabled(u)?'Enable account':'Disable account','toggle-account',disabled(u)?'primary':'danger')+button('Reset password','reset-password','','key-round')+'</div><div class="ap-password" hidden></div>')+
  section('Permissions','<label class="ap-switch"><span><strong>Team performance access</strong><small>Allow viewing the team’s read-only performance report.</small></span><input type="checkbox" data-change="team-permission" '+(available&&permission[0].value===true?'checked ':'')+(!available?'disabled':'')+'></label>'+(!available?unavailable():''))+
  '<details class="ap-advanced"><summary>Advanced account actions</summary><p class="ap-muted">Manage the authorization role or remove the associate’s login.</p><form class="ap-form" data-form="role"><label>Authorization role<select name="role">'+options(['USER','SALES','BUILDER','MOD','ADMIN'].map(v=>[v,v]),u.role)+'</select></label><button type="submit" class="ap-button">Save role</button></form>'+(String(u.role).toUpperCase()==='SALES'?'<div class="ap-actions">'+button('Remove associate','remove','danger')+'</div>':'')+'</details>');
}
async function calling(ctx,update,version){
  const id=ctx.u.user_id,u=ctx.u;
  const [p,a,nums,assignments]=await Promise.allSettled([policy(id),phone(id),result(client().from('callcenter_phone_numbers').select('id,phone_number,label,active').eq('active',true).order('phone_number')),result(client().from('callcenter_phone_assignments').select('phone_number_id,user_id'))]);
  if(!viewCurrent(ctx,version))return;
  const ok=p.status==='fulfilled',phoneOK=a.status==='fulfilled',editable=phoneOK&&nums.status==='fulfilled'&&assignments.status==='fulfilled';
  ctx.callPolicy=ok?p.value:null;
  ctx.phone=phoneOK?a.value:null;
  const assignedId=phoneOK?String(a.value.assignment?.phone_number_id||''):'';
  // Only offer unassigned numbers and this associate's own number; do not silently take another person's caller ID.
  const occupied=new Set(assignments.status==='fulfilled'?assignments.value.filter(x=>String(x.user_id)!==String(id)).map(x=>String(x.phone_number_id)):[]);
  const available=nums.status==='fulfilled'?nums.value.filter(n=>!occupied.has(String(n.id))):[];
  if(phoneOK&&a.value.number&&!available.some(n=>String(n.id)===assignedId))available.push(a.value.number);
  const items=[['','Unassigned'],...available.map(n=>[n.id,(window.SHPhone?.format||String)(n.phone_number)+(n.label?' — '+n.label:'')+(n.active===false?' (inactive)':'')])];
  if(assignedId&&!items.some(([v])=>String(v)===assignedId))items.push([assignedId,'Assigned number unavailable']);
  const zones=['America/Detroit','America/New_York','America/Chicago','America/Denver','America/Los_Angeles','America/Phoenix','America/Anchorage','Pacific/Honolulu'];
  if(u.assigned_timezone&&!zones.includes(u.assigned_timezone))zones.push(u.assigned_timezone);
  update(section('Calling access',field('Current status',ok?callingLabel(p.value):'Unavailable',ok?(p.value?.mode==='restricted'?'warn':'good'):'gray')+'<label class="ap-switch"><span><strong>Enable outbound calling</strong><small>Blocking calling also blocks access to leads.</small></span><input type="checkbox" data-change="calling" '+(ok&&p.value?.mode!=='restricted'?'checked ':'')+(!ok?'disabled':'')+'></label>')+
    section('Outbound phone assignment',field('Connected calling number',phoneOK?phoneLabel(a.value):'Unavailable','',phoneOK&&(a.value.number?.phone_number||false))+'<form class="ap-form" data-form="phone"><label>Assigned phone number<select name="number" '+(!editable?'disabled':'')+'>'+options(items,assignedId)+'</select></label><button class="ap-button primary" type="submit" '+(!editable?'disabled':'')+'>Save phone assignment</button></form><p class="ap-muted">Synced with Phone Numbers. Only available numbers are listed.</p>'+(!editable?unavailable():''),button('Refresh','refresh','','refresh-cw'))+
    '<details class="ap-advanced"><summary>Advanced territory settings</summary><form class="ap-form" data-form="territory"><label>Assigned state<input name="state" maxlength="2" placeholder="Not assigned" value="'+e(u.assigned_state||'')+'"></label><label>Time zone<select name="timezone">'+options([['','Not assigned'],...zones.map(z=>[z,z.replaceAll('_',' ')])],u.assigned_timezone)+'</select></label><button class="ap-button" type="submit">Save settings</button></form></details>');
}
async function onboardingView(ctx,update,version){
  const u=ctx.u,id=u.user_id;
  const [onb,training,questionnaire,signatures]=await Promise.allSettled([
    onboarding(id),rows(ctx,'training_progress','lesson_id,completed','user_id','lesson_id'),
    rows(ctx,'outreach_action_assignments','id,action_key,status,assigned_at,completed_at'),
    rows(ctx,'sh_individual_agreement_actions','document_key,status,signed_at,signature_name','user_id','code')
  ]);
  if(!viewCurrent(ctx,version))return;
  const val=(r,f)=>r.status==='fulfilled'?f(r.value):'Unavailable';
  const onbStatus=val(onb,onboardLabel);
  const actions=questionnaire.status==='fulfilled'?questionnaire.value:[];
  const signed=signatures.status==='fulfilled'?latest(signatures.value,'signed_at'):null;
  const signature=signed?.signed_at||(onb.status==='fulfilled'?onb.value?.agreed_at:null);
  const submitted=actions.filter(a=>a.completed_at||a.status==='completed'||a.status==='done'||a.status==='submitted');
  const questionnaireStatus=questionnaire.status==='rejected'?'Unavailable':!actions.length?'Not assigned':submitted.length===actions.length?'Submitted':submitted.length+' of '+actions.length+' completed';
  const records=(onb.status==='fulfilled'&&onb.value?field('Onboarding status',onbStatus)+field('Last submitted',fmt(onb.value.submitted_at))+(onb.value.signature_name?field('Signature name',onb.value.signature_name):''):'')+
    (signatures.status==='fulfilled'?signatures.value.map(r=>'<div class="ap-history"><div><strong>'+e(label(r.document_key))+'</strong><small>'+e(label(r.status))+' · '+e(fmt(r.signed_at))+'</small></div>'+copy([label(r.document_key),label(r.status),r.signed_at?fmt(r.signed_at):'',r.signature_name||''].filter(Boolean).join(' · '),'agreement record')+'</div>').join(''):unavailable())+
    (questionnaire.status==='fulfilled'?actions.map(r=>'<div class="ap-history"><div><strong>'+e(label(r.action_key))+'</strong><small>'+e(label(r.status))+' · '+e(fmt(r.completed_at||r.assigned_at))+'</small></div>'+copy([label(r.action_key),label(r.status),fmt(r.completed_at||r.assigned_at)].join(' · '),'questionnaire record')+'</div>').join(''):unavailable());
  update(section('Onboarding record',field('Current status',onbStatus,onbStatus==='Complete'?'good':'gray')+field('Training',val(training,r=>r.length?r.filter(t=>t.completed).length+' of '+r.length+' recorded lessons completed':'No records'))+field('Questionnaire',questionnaireStatus))+
   section('Agreement',field('Current arrangement',agreement(u))+field('Signature',signature?fmt(signature):signatures.status==='rejected'||onb.status==='rejected'?'Unavailable':'Not signed',signature?'good':'gray')+'<details class="ap-records"><summary>Review record details</summary>'+(records||'<p class="ap-muted">No records available.</p>')+'</details>')+
   '<details class="ap-advanced"><summary>Onboarding actions</summary><div class="ap-actions">'+button('Reset onboarding','reset-onboarding','danger')+'</div></details>');
}
async function tasksView(ctx,update){
  const list=await tasks(ctx);
  list.sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
  update(section('Assigned tasks',list.length?list.map(t=>'<div class="ap-history ap-task">'+i(done(t)?'check-circle-2':'circle')+'<div><strong>'+e(t.title)+'</strong><small>Due: '+e(t.due_at?fmt(t.due_at):'Not set')+' · '+e(label(t.priority||'normal'))+' priority</small>'+(t.notes?'<p>'+e(t.notes)+'</p>':'')+'</div>'+badge(done(t)?'Completed':'Open',done(t)?'good':'warn')+copy([t.title,t.notes,'Due: '+(t.due_at?fmt(t.due_at):'Not set'),'Priority: '+label(t.priority||'normal'),'Status: '+label(t.status)].filter(Boolean).join('\n'),'task')+'</div>').join(''):'<p class="ap-empty">No assigned tasks.</p>',button('Assign task','add-task','primary','plus'))+
    '<section class="ap-section" data-task-form hidden><h3>Assign task</h3><form class="ap-form" data-form="task"><label>Task title<input name="title" required maxlength="150" placeholder="Next step"></label><label>Due date<input name="due" type="datetime-local"></label><label>Priority<select name="priority">'+options([['normal','Normal'],['high','High'],['low','Low']],'normal')+'</select></label><label>Instructions<textarea name="notes" maxlength="4000" rows="3" placeholder="Optional instructions"></textarea></label><div class="ap-actions"><button type="submit" class="ap-button primary">Assign task</button>'+button('Cancel','cancel-task')+'</div></form></section>');
}
async function operation(ctx,el,fn,success,refresh=true){
  const version=ctx.version;el.disabled=true;status(ctx,'Saving…');
  try{await fn();if(viewCurrent(ctx,version)){if(refresh){view(ctx,ctx.tab);status(ctx,success);}else status(ctx,success);}}
  catch(err){if(viewCurrent(ctx,version))status(ctx,err.message||String(err),true);}
  finally{if(el.isConnected)el.disabled=false;}
}
function open(root,u,host){
  const ctx={root,u,host,version:0,tab:'overview'};active=ctx;
  root.innerHTML='<header class="ap-header"></header><nav class="ap-tabs" role="tablist" aria-label="Associate profile">'+tabs.map(([id,t,n])=>'<button type="button" id="ap-tab-'+id+'" role="tab" data-tab="'+id+'" aria-controls="ap-content" aria-selected="false" tabindex="-1">'+i(n)+e(t)+'</button>').join('')+'</nav><p class="ap-status" role="status" aria-live="polite"></p><div class="ap-body" id="ap-content" role="tabpanel"></div>';
  header(ctx);
  root.onclick=async ev=>{
    const el=ev.target.closest('button');if(!el||!check(ctx))return;
    if(el.dataset.copy!==undefined){try{await copyText(el.dataset.copy);if(el.isConnected){el.querySelector('span').textContent='Copied';status(ctx,'Copied to clipboard.');setTimeout(()=>{if(el.isConnected)el.querySelector('span').textContent='Copy';},1500);}}catch{status(ctx,'Clipboard not available. Select and copy the displayed value manually.',true);}return;}
    if(el.dataset.tab){if(ctx.tab!==el.dataset.tab)view(ctx,el.dataset.tab);return;}
    const action=el.dataset.action,id=u.user_id;
    if(action==='close'){host.close();return;}
    if(action==='refresh'){view(ctx,ctx.tab);return;}
    if(action==='add-task'||action==='cancel-task'){const f=root.querySelector('[data-task-form]');f.hidden=action==='cancel-task';if(!f.hidden)f.querySelector('input').focus();return;}
    if(action==='toggle-account'){
      const next=disabled(u),now=new Date().toISOString();
      if(!confirm((next?'Enable ':'Disable ')+name(u)+'?'))return;
      await operation(ctx,el,async()=>{
        await result(client().from('team_permissions').upsert({user_id:id,role:u.role||'USER',active:next},{onConflict:'user_id'}));
        try{await result(client().from('callcenter_profiles').update({disabled_at:next?null:now,updated_at:now}).eq('user_id',id));}catch(err){throw Error((err.message||err)+' — permission may already have changed. Refresh to verify.');}
        u.permission_active=next;u.disabled_at=next?null:now;if(check(ctx)){header(ctx);host.change();}
      },next?'Account enabled.':'Account disabled.');
    }
    if(action==='reset-password'&&confirm('Generate a new temporary password for '+u.email+'?')){
      const version=ctx.version;
      await operation(ctx,el,async()=>{const r=await invoke('reset_password',{user_id:id});if(viewCurrent(ctx,version)){const box=root.querySelector('.ap-password');box.hidden=false;box.innerHTML=field('Temporary password',r.temporary_password||'Password reset; no temporary password returned.','',!!r.temporary_password);icons();}},'Password reset.',false);
    }
    if(action==='reset-onboarding'&&confirm('Require '+u.email+' to complete onboarding again?')){
      await operation(ctx,el,()=>invoke('reset_onboarding',{user_id:id}),'Onboarding reset.');
    }
    if(action==='remove'&&String(u.role).toUpperCase()==='SALES'){
      if(!confirm('Permanently remove '+name(u)+' and delete their login? Assigned leads become unassigned. Call history and commissions are preserved. This cannot be undone.'))return;
      const typed=prompt('Type the salesperson email to confirm removal:');if(typed===null)return;
      if(typed.trim().toLowerCase()!==String(u.email||'').trim().toLowerCase()){status(ctx,'Email did not match. No changes made.',true);return;}
      await operation(ctx,el,async()=>{const r=await client().functions.invoke('admin-remove-associate',{body:{user_id:id,confirm_email:typed.trim()}});if(r.error||!r.data?.ok)throw Error(r.data?.error||r.error?.message||'Removal not confirmed');host.removed();},'Sales associate removed.',false);
    }
  };
  root.onkeydown=ev=>{const t=ev.target.closest('[data-tab]');if(!t||!['ArrowLeft','ArrowRight','Home','End'].includes(ev.key))return;ev.preventDefault();const index=tabs.findIndex(([id])=>id===t.dataset.tab);const next=ev.key==='Home'?0:ev.key==='End'?tabs.length-1:(index+(ev.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;view(ctx,tabs[next][0]);root.querySelector('#ap-tab-'+tabs[next][0]).focus();};
  root.onchange=async ev=>{
    const el=ev.target,type=el.dataset.change;if(!type||!check(ctx))return;const desired=el.checked,version=ctx.version;
    await operation(ctx,el,async()=>{
      try{
        if(type==='team-permission'){const r=await result(client().rpc('team_performance_set_access',{p_user_id:u.user_id,p_allowed:desired}));if(r!==true)throw Error('Permission update not confirmed.');}
        if(type==='calling'){const p=ctx.callPolicy;await result(client().rpc('admin_set_calling_policy',{p_user_id:u.user_id,p_mode:desired?'normal':'restricted',p_min:p?.delay_min??7,p_max:p?.delay_max??45,p_bias:p?.slow_bias||'high'}));}
      }catch(err){if(viewCurrent(ctx,version))el.checked=!desired;throw err;}
    },type==='calling'?'Calling access updated.':'Team performance permission updated.');
  };
  root.onsubmit=async ev=>{
    const form=ev.target,type=form.dataset.form;if(!type||!check(ctx))return;ev.preventDefault();
    const el=form.querySelector('[type="submit"]'),fields=new FormData(form),id=u.user_id;
    await operation(ctx,el,async()=>{
      if(type==='role'){
        const next=fields.get('role');
        await result(client().from('team_permissions').upsert({user_id:id,role:next,active:!disabled(u)},{onConflict:'user_id'}));u.role=next;
        if(check(ctx)){header(ctx);host.change();}
      }
      if(type==='territory'){
        const state=String(fields.get('state')).trim().toUpperCase(),zone=String(fields.get('timezone'));
        if(state&&!/^[A-Z]{2}$/.test(state))throw Error('Use a two-letter state code.');
        if(Boolean(state)!==Boolean(zone))throw Error('Assign both state and timezone, or leave both blank.');
        await result(client().rpc('callcenter_admin_set_territory',{p_user_id:id,p_state:state||null,p_timezone:zone||null}));u.assigned_state=state;u.assigned_timezone=zone;
      }
      if(type==='phone'){
        const next=String(fields.get('number')||''),previous=String(ctx.phone?.assignment?.phone_number_id||'');
        const live=await phone(id);
        if(String(live.assignment?.phone_number_id||'')!==previous)throw Error('Assignment changed in another session. Refresh and try again.');
        if(next!==previous){
          if(next&&disabled(u))throw Error('Enable this account before assigning a phone number.');
          // Same transactional RPC as Phone Numbers, with expected ownership.
          await result(client().rpc('admin_assign_outbound_phone',{p_phone_number_id:next||previous,p_user_id:next?id:null,p_expected_user_id:next?null:id}));
        }
        const verified=await phone(id);
        if(String(verified.assignment?.phone_number_id||'')!==next)throw Error('Assignment could not be verified. Refresh to check the current number.');
        ctx.phone=verified;
      }
      if(type==='task'){
        const title=String(fields.get('title')||'').trim(),due=String(fields.get('due')||'');if(!title)throw Error('Enter a task title.');
        const {data,error}=await client().auth.getUser();if(error||!data?.user)throw Error('Admin session required.');
        await result(client().from('outreach_tasks').insert({assigned_to:id,created_by:data.user.id,title,notes:String(fields.get('notes')||'').trim(),priority:fields.get('priority'),status:'open',due_at:due?new Date(due).toISOString():null}));
      }
    },{role:'Role saved.',territory:'Territory saved.',phone:'Phone assignment saved and verified.',task:'Task assigned.'}[type]);
  };
  view(ctx,'overview');
}
window.AssociateProfile={open,close(){active=null;}};
})();
