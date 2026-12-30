(()=>{
const e=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const $=id=>document.getElementById(id);
const fmt=s=>s?new Date(s).toLocaleString():'—';
let profiles=[],leads=[],locks=[],scheduled=[],matches=[];
let allProfiles=[];
let requestedLead=new URLSearchParams(location.search).get('lead')||'';
const suppressed=l=>!l||l.do_not_call===true||l.admin_archived===true||['dnc','donotcall','donotcontact','sold','closed','converted','archived'].includes(String(l.stage||'').toLowerCase().replace(/[^a-z]/g,''))||['dnc','donotcall','donotcontact'].includes(String(l.outcome||'').toLowerCase().replace(/[^a-z]/g,''));
const eligible=p=>p?.active===true&&p.listed!==false&&(p.role==='SALES'||(p.sales_enabled===true&&!['ADMIN','MOD'].includes(p.role)));
async function verifiedLead(c,id){
 const {data,error}=await c.from('crm').select('id,company,name,phone,stage,outcome,do_not_call,admin_archived,callback_owner_id,assigned_user_id').eq('id',id).maybeSingle();
 if(error)throw error;if(suppressed(data))throw Error('This lead is unavailable, archived, closed, or suppressed.');return data;
}
async function preselect(c){
 if(!requestedLead)return;const id=requestedLead;requestedLead='';
 if(!/^[0-9a-f-]{36}$/i.test(id)){msg('Invalid lead reference.');return;}
 try{const item=await verifiedLead(c,id);matches=[item];$('newFollowupSearch').value=item.company||item.name||item.phone||'';$('newFollowupLeadId').value=item.id;$('newFollowupSelected').textContent='Selected: '+(item.company||item.name||item.phone||item.id);const o=item.callback_owner_id||item.assigned_user_id;if(profiles.some(p=>p.user_id===o))$('newFollowupOwner').value=o;render();$('newFollowupSearch').scrollIntoView({block:'center'});}catch(err){msg(err.message);}
}
function msg(s){$('callManageMessage').textContent=s;}
function render(){
 const people=new Map(allProfiles.map(p=>[String(p.user_id),p]));
 $('activeLocks').innerHTML=locks.length?locks.map(l=>{const p=people.get(String(l.user_id));return '<div class="admin-user-card" style="display:flex;justify-content:space-between;gap:12px;align-items:center"><div><strong>Lead '+e(l.lead_id)+'</strong><small style="display:block">'+e(p?.display_name||p?.email||l.user_id)+'</small><small>Expires '+e(fmt(l.expires_at))+'</small></div><button type="button" data-release="'+e(l.lead_id)+'">Release</button></div>'}).join(''):'<div class="cc-empty">No active calls reserved.</div>';
 const query=($('callbackSearch')?.value||'').toLowerCase();
 const visible=leads.filter(l=>[l.company,l.name,l.phone].some(v=>String(v||'').toLowerCase().includes(query)));
 $('callbackList').innerHTML=visible.length?visible.map(l=>'<div class="admin-user-card" style="display:block"><strong>'+e(l.company||l.name||'Unnamed business')+'</strong><small style="display:block">'+e((window.SHPhone?.format||String)(l.phone)||'No phone')+' · '+e(l.state_code||'State unknown')+' · '+e(fmt(l.callbackdate))+'</small><label style="display:block;margin:10px 0 5px">Assigned salesperson</label><select style="max-width:100%;padding:9px;border-radius:8px" data-owner="'+e(l.id)+'"><option value="">Unassigned</option>'+profiles.map(p=>'<option value="'+e(p.user_id)+'" '+(String(l.callback_owner_id||'')===String(p.user_id)?'selected':'')+'>'+e(p.display_name||p.email)+'</option>').join('')+'</select><button type="button" style="margin-left:8px;padding:9px" data-save="'+e(l.id)+'">Save owner</button><button type="button" style="margin-left:8px;padding:9px" data-transfer-lead="'+e(l.id)+'">Transfer lead + schedules</button></div>').join(''):'<div class="cc-empty">No matching callbacks.</div>';
 const opts=(selected='')=>'<option value="">Choose salesperson</option>'+profiles.map(p=>'<option value="'+e(p.user_id)+'" '+(String(selected)===String(p.user_id)?'selected':'')+'>'+e(p.display_name||p.email)+'</option>').join('');
 $('scheduleList').innerHTML=scheduled.length?scheduled.map(item=>'<div class="admin-user-card" style="display:block"><strong>'+e(item.company||'Unnamed business')+'</strong><small style="display:block">'+e((window.SHPhone?.format||String)(item.phone))+' · '+e(fmt(item.starts_at))+'</small><label style="display:block;margin:8px 0 4px">Assigned salesperson</label><select data-schedule-owner="'+e(item.id)+'" style="padding:9px;max-width:100%">'+opts(item.user_id)+'</select> <button type="button" data-transfer-schedule="'+e(item.id)+'">Transfer schedule</button></div>').join(''):'<div class="cc-empty">No upcoming schedules.</div>';
 $('newFollowupOwner').innerHTML=opts($('newFollowupOwner').value);
 $('newFollowupResults').innerHTML=matches.map(item=>'<button class="admin-user-card" type="button" data-pick-lead="'+e(item.id)+'" style="display:block;text-align:left"><strong>'+e(item.company||item.name||'Unnamed business')+'</strong><small style="display:block">'+e((window.SHPhone?.format||String)(item.phone))+'</small></button>').join('')||'<div class="cc-empty">Search for a lead by company or phone.</div>';
 window.lucide?.createIcons();
}
async function load(){
 const c=window.steadyHandsCRMClient;if(!c)return;
 msg('Loading…');
 const {data,error}=await c.rpc('callcenter_admin_management_snapshot');
 if(error){msg('Unable to load: '+error.message);return;}
 allProfiles=data?.profiles||[];locks=data?.locks||[];leads=data?.callbacks||[];
 const ids=allProfiles.map(p=>p.user_id);profiles=[];
 try{for(let i=0;i<ids.length;i+=100){const chunk=ids.slice(i,i+100);const [perms,people]=await Promise.all([c.from('team_permissions').select('user_id,role,active,listed,sales_enabled').in('user_id',chunk),c.from('callcenter_profiles').select('user_id,disabled_at').in('user_id',chunk)]);if(perms.error||people.error)throw perms.error||people.error;const allowed=new Set(perms.data.filter(eligible).map(p=>p.user_id));const enabled=new Set(people.data.filter(p=>!p.disabled_at).map(p=>p.user_id));profiles.push(...allProfiles.filter(p=>allowed.has(p.user_id)&&enabled.has(p.user_id)));}}catch(err){profiles=[];msg('Sales associate records unavailable: '+err.message);}
 const scheduleR=await c.rpc('admin_outreach_schedules');
 if(scheduleR.error){msg('Callback data loaded. Schedule data needs the provided SQL: '+scheduleR.error.message);scheduled=[];}
 else scheduled=scheduleR.data||[];
 msg(scheduleR.error?'SQL required for schedule transfers':!profiles.length?'No eligible sales associates loaded.':'Updated '+new Date().toLocaleTimeString());render();await preselect(c);
}
document.addEventListener('click',async ev=>{
 const btn=ev.target.closest('[data-release],[data-save],[data-transfer-schedule],[data-transfer-lead],[data-pick-lead]');if(!btn)return;
 const c=window.steadyHandsCRMClient;
 if(btn.dataset.pickLead){$('newFollowupLeadId').value=btn.dataset.pickLead;const item=matches.find(x=>String(x.id)===btn.dataset.pickLead);$('newFollowupSelected').textContent='Selected: '+(item?.company||item?.name||item?.phone||btn.dataset.pickLead);return;}
 if(btn.dataset.transferSchedule){const id=btn.dataset.transferSchedule;const sel=[...document.querySelectorAll('[data-schedule-owner]')].find(x=>x.dataset.scheduleOwner===id);if(!sel?.value){msg('Choose a salesperson first.');return;}if(!confirm('Transfer this scheduled call to the selected salesperson?'))return;btn.disabled=true;const {error}=await c.rpc('admin_transfer_outreach_schedule',{p_schedule_id:id,p_user_id:sel.value});if(error){msg(error.message);btn.disabled=false;return;}await load();return;}
 if(btn.dataset.transferLead){const id=btn.dataset.transferLead;const sel=[...document.querySelectorAll('[data-owner]')].find(x=>x.dataset.owner===id);if(!sel?.value){msg('Choose a salesperson first.');return;}if(!confirm('Transfer this lead, its callback ownership, and future schedules? Past call history will not change.'))return;btn.disabled=true;const {error}=await c.rpc('admin_transfer_outreach_lead',{p_lead_id:id,p_user_id:sel.value});if(error){msg(error.message);btn.disabled=false;return;}await load();return;}
 if(btn.dataset.release){const id=btn.dataset.release;if(!confirm('Release reservation for lead '+id+'? Only do this if the caller is no longer actively on the call.'))return;
 btn.disabled=true;const {error}=await c.rpc('callcenter_admin_release_lock',{p_lead_id:id});if(error){msg(error.message);btn.disabled=false;return}await load();return;}
 if(btn.dataset.save){const id=btn.dataset.save;const owner=document.querySelectorAll('[data-owner]');const sel=Array.from(owner).find(x=>x.dataset.owner===id);if(!sel)return;
 const userId=sel.value||null;if(!confirm('Update callback owner for this business?'))return;
 btn.disabled=true;const {error}=await c.rpc('callcenter_admin_assign_callback',{p_lead_id:id,p_user_id:userId});if(error){msg(error.message);btn.disabled=false;return}await load();}
});
$('refreshCalls')?.addEventListener('click',load);
$('callbackSearch')?.addEventListener('input',render);

let searchTimer;
$('newFollowupSearch')?.addEventListener('input',()=>{
 clearTimeout(searchTimer);
 const text=$('newFollowupSearch').value.trim();
 $('newFollowupLeadId').value='';
 $('newFollowupSelected').textContent='';
 if(text.length<2){matches=[];render();return;}
 searchTimer=setTimeout(async()=>{
  const c=window.steadyHandsCRMClient;
  const {data,error}=await c.rpc('admin_outreach_find_leads',{p_search:text});
  if(error){msg(error.message);return;}
  if($('newFollowupSearch').value.trim()!==text)return;
  matches=data||[];render();
 },300);
});
$('newFollowupCreate')?.addEventListener('click',async()=>{
 const id=$('newFollowupLeadId').value,user=$('newFollowupOwner').value,date=$('newFollowupWhen').value;
 if(!id||!user||!date){msg('Select a lead, salesperson, and date/time.');return;}
 if(new Date(date).getTime()<=Date.now()){msg('Choose a future follow-up time.');return;}
 if(!confirm('Assign this follow-up to the selected salesperson?'))return;
 const btn=$('newFollowupCreate');btn.disabled=true;
 try{
 const c=window.steadyHandsCRMClient;await verifiedLead(c,id);
 const [p,cp,existing]=await Promise.all([c.from('team_permissions').select('role,active,listed,sales_enabled').eq('user_id',user).maybeSingle(),c.from('callcenter_profiles').select('disabled_at').eq('user_id',user).maybeSingle(),c.from('callcenter_scheduled_calls').select('id').eq('crm_id',id).eq('active',true).gt('starts_at',new Date().toISOString()).limit(1)]);
 if(p.error||cp.error||existing.error)throw p.error||cp.error||existing.error;
 if(!eligible(p.data)||!cp.data||cp.data.disabled_at)throw Error('Pick an active sales associate.');
 if(existing.data?.length)throw Error('This lead already has an upcoming active schedule. Review or transfer it under Upcoming scheduled calls instead.');
 const {error}=await c.rpc('admin_assign_outreach_followup',{p_lead_id:id,p_user_id:user,p_starts_at:new Date(date).toISOString(),p_note:$('newFollowupNote').value||''});
 if(error)throw error;
 }catch(err){msg(err.message);btn.disabled=false;return;}btn.disabled=false;
 $('newFollowupLeadId').value='';$('newFollowupSearch').value='';$('newFollowupWhen').value='';$('newFollowupNote').value='';$('newFollowupSelected').textContent='';matches=[];
 await load();
 msg('Follow-up assigned successfully.');
});

if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',load,{once:true});
})();