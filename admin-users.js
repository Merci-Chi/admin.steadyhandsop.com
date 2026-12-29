/* Sales Associates: directory -> in-place master/detail. No account creation or
   permission changes happen merely by selecting an associate. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fd=d=>d?new Date(d).toLocaleString([], {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'—';
const initial=new URLSearchParams(location.search);
const state={users:[],filter:['all','active','disabled'].includes(initial.get('filter'))?initial.get('filter'):'all',q:'',selected:null,loading:false,directoryGeneration:0,detailGeneration:0};
const dis=u=>!!u.disabled_at||u.permission_active===false;
// A login/profile is not sales membership. Preserve explicit SALES tags on
// dual-role administrators as supported by the existing permission model.
const isSales=p=>!!p&&(String(p.role||'').toUpperCase()==='SALES'||p.sales_enabled===true)&&p.listed!==false;
const matches=(u,filter,q)=>isSales(u)&&(filter==='all'||(filter==='active'&&!dis(u))||(filter==='disabled'&&dis(u)))&&(!q||[u.display_name,u.email,u.phone,u.country,u.state,u.province,u.region].some(v=>String(v||'').toLowerCase().includes(q.toLowerCase())));
const fullName=u=>u.display_name||u.email||'Sales associate';
const initials=u=>String(fullName(u)).trim().split(/\s+/).map(s=>s.charAt(0).toUpperCase()).slice(0,2).join('');
const agreement=u=>u.agreement_basis==='hourly'?'Hourly':u.agreement_basis==='commission'?'Commission':u.agreement_unavailable?'Unavailable':'Not assigned';
const activeBadge=u=>'<span class="admin-user-state '+(dis(u)?'disabled':'active')+'">'+(dis(u)?'Disabled':'Active')+'</span>';
const avatar=u=>'<span class="admin-user-avatar" aria-hidden="true">'+e(initials(u))+'</span>';
const icons=()=>window.lucide?.createIcons();
const notice=(message='')=>{const n=$('adminDirectoryNotice');n.textContent=message;n.hidden=!message;};
function render(){
  const users=state.users.filter(isSales);
  const rows=users.filter(u=>matches(u,state.filter,state.q));
  const split=state.selected!==null;
  $('adminAssociateLayout').classList.toggle('is-split',split);
  $('adminBackToDirectory').hidden=!split;
  $('adminUserSummary').hidden=split;
  $('adminUserDrawer').hidden=!split;
  $('adminUserSummary').innerHTML=[['Total',users.length],['Active',users.filter(u=>!dis(u)).length],['Disabled',users.filter(dis).length]].map(([label,n])=>'<div><span>'+label+'</span><strong>'+n+'</strong></div>').join('');
  const list=$('adminUserList');
  list.setAttribute('aria-busy',String(state.loading));
  if(split){
    list.innerHTML=rows.map(u=>'<button type="button" class="associate-list-item" data-id="'+e(u.user_id)+'" aria-pressed="'+(String(u.user_id)===state.selected)+'">'+avatar(u)+'<span class="associate-person-text"><strong>'+e(fullName(u))+'</strong><small>'+e(u.email||'Sales Associate')+'</small></span>'+activeBadge(u)+'</button>').join('')||'<div class="cc-empty">No matching sales associates.</div>';
  }else{
    list.innerHTML=rows.length?'<div class="associate-table-scroll"><table class="associate-directory-table"><thead><tr><th scope="col">Associate</th><th scope="col">Agreement</th><th scope="col">Status</th><th scope="col">Last call</th><th scope="col">Manage</th></tr></thead><tbody>'+rows.map(u=>'<tr data-row-id="'+e(u.user_id)+'"><td><button type="button" class="associate-name-button" data-id="'+e(u.user_id)+'">'+avatar(u)+'<span class="associate-person-text"><strong>'+e(fullName(u))+'</strong><small>'+e(u.email||'Sales Associate')+'</small></span></button></td><td>'+e(agreement(u))+'</td><td>'+activeBadge(u)+'</td><td>'+e(fd(u.last_call_at))+'</td><td><button type="button" class="associate-manage-button" data-id="'+e(u.user_id)+'" aria-label="Manage '+e(fullName(u))+'">Manage <i data-lucide="chevron-right" aria-hidden="true"></i></button></td></tr>').join('')+'</tbody></table></div><footer class="associate-directory-count">'+rows.length+' of '+users.length+' sales associates</footer>':'<div class="cc-empty">'+(state.loading?'Loading sales associates…':'No matching sales associates.')+'</div>';
  }
  icons();
}
function closeUser(){
  state.selected=null;++state.detailGeneration;
  const dr=$('adminUserDrawer');dr.replaceChildren();delete dr.dataset.userId;delete dr.dataset.email;
  render();
  $('adminUserSearch').focus({preventScroll:true});
}
function current(u,request,slot){return request===state.detailGeneration&&state.selected===String(u.user_id)&&slot.isConnected;}
async function readRows(client,table,columns,apply,order='id'){
  const output=[];let offset=0;
  for(;;){
    const {data,error}=await apply(client.from(table).select(columns)).order(order,{ascending:true}).range(offset,offset+499);
    if(error)throw error;
    if(!data?.length)break;
    output.push(...data);offset+=data.length;
  }
  return output;
}
async function readMembers(client,table,columns,ids){
  const output=[];
  for(let i=0;i<ids.length;i+=100){
    const batch=ids.slice(i,i+100);
    output.push(...await readRows(client,table,columns,q=>q.in('user_id',batch),'user_id'));
  }
  return output;
}
async function selectedStats(u,slot,request){
  const c=window.steadyHandsCRMClient,id=u.user_id;
  try{
    const [calls,commissions,phone]=await Promise.allSettled([
      readRows(c,'callcenter_call_activity','duration_seconds,created_at',q=>q.eq('user_id',id)),
      readRows(c,'callcenter_commissions','commission_amount_cents',q=>q.eq('user_id',id)),
      (async()=>{const a=await c.from('callcenter_phone_assignments').select('phone_number_id').eq('user_id',id).maybeSingle();if(a.error)throw a.error;if(!a.data?.phone_number_id)return '';const p=await c.from('callcenter_phone_numbers').select('phone_number').eq('id',a.data.phone_number_id).maybeSingle();if(p.error)throw p.error;return p.data?.phone_number||'';})()
    ]);
    if(!current(u,request,slot))return;
    if(calls.status==='fulfilled'){
      u.call_count=calls.value.length;u.total_duration=calls.value.reduce((sum,r)=>sum+(Number(r.duration_seconds)||0),0);
      const latest=calls.value.reduce((max,r)=>r.created_at&&(!max||new Date(r.created_at)>new Date(max))?r.created_at:max,null);
      if(latest&&(!u.last_call_at||new Date(latest)>new Date(u.last_call_at)))u.last_call_at=latest;
    }
    if(commissions.status==='fulfilled')u.commission_cents=commissions.value.reduce((sum,r)=>sum+(Number(r.commission_amount_cents)||0),0);
    if(phone.status==='fulfilled')u.outbound_number=phone.value;
    slot.innerHTML=window.SalesAssociateData.summary(u)+([calls,commissions,phone].some(r=>r.status==='rejected')?'<p role="status">Some activity or earnings details are unavailable.</p>':'');
    $('associateSelectedLastCall').textContent=fd(u.last_call_at);render();
  }catch(err){if(current(u,request,slot))slot.textContent='Unable to load account activity: '+(err.message||String(err));}
}
function openUser(id){
  const u=state.users.find(x=>String(x.user_id)===String(id)&&isSales(x));if(!u)return;
  state.selected=String(u.user_id);
  const request=++state.detailGeneration,dr=$('adminUserDrawer'),uid=encodeURIComponent(u.user_id);
  dr.dataset.userId=String(u.user_id);dr.dataset.email=String(u.email||'');
  dr.innerHTML='<header class="admin-user-drawer-head associate-profile-head">'+avatar(u)+'<div><h2>'+e(fullName(u))+'</h2><p>Sales Associate'+(String(u.role).toUpperCase()!=='SALES'?' · '+e(u.role):'')+'</p></div>'+activeBadge(u)+'<button type="button" id="adminCloseUser" aria-label="Back to directory"><i data-lucide="x"></i></button></header>'+
  '<dl class="associate-profile-fields"><div><dt>Email</dt><dd>'+e(u.email||'—')+'</dd></div><div><dt>Role</dt><dd>Sales Associate'+(String(u.role).toUpperCase()!=='SALES'?' · '+e(u.role):'')+'</dd></div><div><dt>Agreement</dt><dd>'+e(agreement(u))+'</dd></div><div><dt>Last call</dt><dd id="associateSelectedLastCall">'+e(fd(u.last_call_at))+'</dd></div></dl>'+
  '<div class="associate-profile-actions"><button type="button" id="associateManageAccount" class="associate-primary"><i data-lucide="settings"></i> Account management</button><a href="onboarding.html?user='+uid+'"><i data-lucide="clipboard-check"></i> Onboarding</a></div>'+
  '<section id="associateAccountManagement" class="associate-account-section" hidden><h3>Account management</h3><label class="admin-user-field">Role<select id="adminUserRole"><option>USER</option><option>SALES</option><option>BUILDER</option><option>MOD</option><option>ADMIN</option></select></label><div class="admin-user-field"><label for="adminTerritoryState">Assigned state (2-letter code)</label><input id="adminTerritoryState" maxlength="2" placeholder="MI" value="'+e(u.assigned_state||'')+'"></div><label class="admin-user-field">IANA timezone<select id="adminTerritoryZone"><option value="">Not assigned</option><option value="America/Detroit">Eastern — Michigan</option><option value="America/New_York">Eastern — Maryland</option><option value="America/Chicago">Central</option><option value="America/Denver">Mountain</option><option value="America/Los_Angeles">Pacific</option><option value="America/Phoenix">Arizona</option><option value="America/Anchorage">Alaska</option><option value="Pacific/Honolulu">Hawaii</option></select></label><div class="admin-user-admin-actions"><button type="button" id="adminSaveTerritory"><i data-lucide="map-pin"></i> Save Territory</button></div><div class="admin-user-admin-actions"><button type="button" id="adminSaveRole"><i data-lucide="shield-check"></i> Save Role</button><button type="button" id="adminToggleAccess" class="'+(dis(u)?'enable':'disable')+'"><i data-lucide="'+(dis(u)?'user-check':'user-x')+'"></i> '+(dis(u)?'Enable Account':'Disable Account')+'</button></div><p id="adminUserActionMessage" role="status"></p></section>'+
  '<div id="associateActivitySummary"><p role="status">Loading account activity…</p></div><div class="admin-user-quick-links"><a href="activity.html?user='+uid+'"><i data-lucide="history"></i> Performance</a><a href="skills.html?user='+uid+'"><i data-lucide="chart-no-axes-column-increasing"></i> Skills</a></div><details class="associate-records"><summary>Associate profile &amp; onboarding information</summary><div id="associateAvailableDetails" class="sa-available-profile"></div></details>';
  const management=dr.querySelector('#associateAccountManagement');
  dr.querySelector('#associateManageAccount').setAttribute('aria-expanded','false');
  dr.querySelector('#associateManageAccount').onclick=()=>{management.hidden=!management.hidden;dr.querySelector('#associateManageAccount').setAttribute('aria-expanded',String(!management.hidden));};
  dr.querySelector('#adminCloseUser').onclick=closeUser;
  dr.querySelector('#adminUserRole').value=String(u.role||'USER').toUpperCase();
  dr.querySelector('#adminTerritoryZone').value=u.assigned_timezone||'';
  const msg=dr.querySelector('#adminUserActionMessage');
  const client=()=>window.steadyHandsCRMClient;
  dr.querySelector('#adminSaveTerritory').onclick=async()=>{
    const assigned_state=dr.querySelector('#adminTerritoryState').value.trim().toUpperCase(),assigned_timezone=dr.querySelector('#adminTerritoryZone').value;
    if(assigned_state&&!/^[A-Z]{2}$/.test(assigned_state)){msg.textContent='Use a two-letter state code.';return}
    if(Boolean(assigned_state)!==Boolean(assigned_timezone)){msg.textContent='Assign both state and timezone, or leave both blank.';return}
    const {error}=await client().rpc('callcenter_admin_set_territory',{p_user_id:u.user_id,p_state:assigned_state||null,p_timezone:assigned_timezone||null});
    msg.textContent=error?error.message:'Territory saved.';if(!error){u.assigned_state=assigned_state;u.assigned_timezone=assigned_timezone;}
  };
  dr.querySelector('#adminSaveRole').onclick=async()=>{
    const role=dr.querySelector('#adminUserRole').value;
    const r=await client().from('team_permissions').upsert({user_id:u.user_id,role,active:!dis(u)},{onConflict:'user_id'});
    msg.textContent=r.error?r.error.message:'Role saved.';
    if(!r.error){u.role=role;if(!isSales(u)){state.users=state.users.filter(x=>x!==u);if(state.selected===String(u.user_id))closeUser();notice('Role saved. This account is no longer listed as a sales associate.');}else if(state.selected===String(u.user_id)){openUser(u.user_id);notice('Role saved.');}else render();}
  };
  dr.querySelector('#adminToggleAccess').onclick=async()=>{
    const next=dis(u),now=new Date().toISOString();if(!confirm((next?'Enable ':'Disable ')+fullName(u)+'?'))return;
    const a=await client().from('team_permissions').upsert({user_id:u.user_id,role:u.role||'USER',active:next},{onConflict:'user_id'});
    if(a.error){msg.textContent=a.error.message;return;}
    const b=await client().from('callcenter_profiles').update({disabled_at:next?null:now,updated_at:now}).eq('user_id',u.user_id);
    if(b.error){msg.textContent=b.error.message+' Permission may already have changed; refresh to verify.';return;}
    u.permission_active=next;u.disabled_at=next?null:now;
    if(state.selected===String(u.user_id)){openUser(u.user_id);notice('Account '+(next?'enabled.':'disabled.'));}else render();
  };
  if(String(u.role).toUpperCase()==='SALES'){
    const remove=document.createElement('button');remove.type='button';remove.id='adminRemoveSalesperson';remove.className='associate-danger';remove.textContent='Permanently Remove Associate';
    management.querySelector('.admin-user-admin-actions:last-of-type')?.append(remove);
    remove.onclick=async()=>{
      if(!confirm('Permanently remove '+fullName(u)+' from the team and delete their login? Assigned leads become unassigned. Call history and commissions are preserved. This action cannot be undone.'))return;
      const typed=prompt('Type the salesperson email to confirm removal:');if(typed===null)return;
      if(typed.trim().toLowerCase()!==String(u.email||'').trim().toLowerCase()){msg.textContent='Email did not match. No changes made.';return;}
      remove.disabled=true;msg.textContent='Removing salesperson…';let result=null;
      try{
        const response=await client().functions.invoke('admin-remove-associate',{body:{user_id:u.user_id,confirm_email:typed.trim()}});
        result=response.data;
        if(response.error){let failure='';try{failure=(await response.error.context?.json())?.error||'';}catch{}throw Error(failure||response.error.message);}
        if(!result?.ok)throw Error(result?.error||'Removal not confirmed');
      }catch(error){msg.textContent='Removal not completed: '+(error.message||'Unknown error')+(result?.partial?' Team access may already have been revoked.':'');remove.disabled=false;return;}
      state.users=state.users.filter(x=>x!==u);if(state.selected===String(u.user_id))closeUser();else render();notice('Sales associate removed.');
    };
  }
  render();
  window.dispatchEvent(new CustomEvent('steadyhands:associate-open',{detail:{userId:String(u.user_id),user:u}}));
  selectedStats(u,dr.querySelector('#associateActivitySummary'),request);
  icons();
}
async function load(){
  const c=window.steadyHandsCRMClient;if(!c)return;
  const request=++state.directoryGeneration;state.loading=true;notice('');$('adminUserRefresh').disabled=true;render();
  try{
    const permissions=(await readRows(c,'team_permissions','user_id,role,active,listed,sales_enabled',q=>q.or('role.eq.SALES,sales_enabled.eq.true'),'user_id')).filter(isSales);
    const byId=new Map(permissions.map(p=>[String(p.user_id),p])),ids=[...byId.keys()];
    const [profiles,agreements]=await Promise.all([readMembers(c,'callcenter_profiles','*',ids),readMembers(c,'outreach_associates','user_id,current_basis',ids).then(data=>({data})).catch(error=>({error}))]);
    if(request!==state.directoryGeneration)return;
    const basis=new Map((agreements.data||[]).map(a=>[String(a.user_id),a.current_basis]));
    state.users=profiles.filter(p=>byId.has(String(p.user_id))).map(p=>{const permission=byId.get(String(p.user_id));return {...p,role:permission.role,sales_enabled:permission.sales_enabled===true,listed:permission.listed,permission_active:permission.active!==false,agreement_basis:basis.get(String(p.user_id)),agreement_unavailable:!!agreements.error};}).filter(isSales).sort((a,b)=>fullName(a).localeCompare(fullName(b)));
    state.loading=false;const target=state.selected||initial.get('user');
    if(target&&state.users.some(u=>String(u.user_id)===target)){openUser(target);}else if(state.selected)closeUser();else render();
    initial.delete('user');if(agreements.error)notice('Agreement information is temporarily unavailable.');else if(target&&!state.users.some(u=>String(u.user_id)===target))notice('This account is not a listed sales associate.');
  }catch(err){if(request!==state.directoryGeneration)return;state.users=[];state.loading=false;if(state.selected)closeUser();else render();notice('Unable to load sales associates: '+(err.message||'Please refresh.'));}
  finally{if(request===state.directoryGeneration)$('adminUserRefresh').disabled=false;}
}
$('adminUserSearch').addEventListener('input',x=>{state.q=x.target.value||'';render();});
$('adminUserFilters').value=state.filter;
$('adminUserFilters').addEventListener('change',x=>{state.filter=x.target.value;render();});
$('adminUserRefresh').addEventListener('click',load);
$('adminBackToDirectory').addEventListener('click',closeUser);
$('adminUserList').addEventListener('click',event=>{const btn=event.target.closest('[data-id]'),row=event.target.closest('[data-row-id]');const id=btn?.dataset.id||row?.dataset.rowId;if(id)openUser(id);});
window.addEventListener('steadyhands:associate-directory-refresh',load);
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',load,{once:true});
})();
