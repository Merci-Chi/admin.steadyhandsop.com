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
  const dr=$('adminUserDrawer');window.AssociateProfile.close();dr.replaceChildren();delete dr.dataset.userId;delete dr.dataset.email;
  render();
  $('adminUserSearch').focus({preventScroll:true});
}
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
function openUser(id){
  const u=state.users.find(x=>String(x.user_id)===String(id)&&isSales(x));if(!u)return;
  state.selected=String(u.user_id);
  ++state.detailGeneration;
  const dr=$('adminUserDrawer');dr.dataset.userId=String(u.user_id);dr.dataset.email=String(u.email||'');
  render();
  window.AssociateProfile.open(dr,u,{
    close:closeUser,
    current:()=>state.selected===String(u.user_id)&&dr.dataset.userId===String(u.user_id),
    change:()=>{if(!isSales(u)){state.users=state.users.filter(x=>x!==u);closeUser();notice('Role saved. This account is no longer listed as a sales associate.');}else render();},
    removed:()=>{state.users=state.users.filter(x=>x!==u);if(state.selected===String(u.user_id))closeUser();else render();notice('Sales associate removed.');},
    readRows
  });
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
