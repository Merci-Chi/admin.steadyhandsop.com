((root)=>{'use strict';
const origin=(t,people)=>{
 const creator=people.get(t.created_by),role=String(creator?.role||'').toUpperCase();
 if(!creator||!role)return 'unknown';
 if(['ADMIN','MOD'].includes(role))return t.created_by!==t.assigned_to?'assigned':'personal';
 if(role==='SALES'||creator.sales_enabled===true)return 'associate';
 return 'other';
};
const isSales=p=>!!p&&(String(p.role).toUpperCase()==='SALES'||(p.sales_enabled===true&&!['ADMIN','MOD'].includes(String(p.role).toUpperCase())));
const status=(t,now=new Date())=>t.status==='done'?'done':t.due_at&&Date.parse(t.due_at)<+now?'overdue':'open';
const scope=(t,p,actor,people)=>p==='all'||(p==='mine'?t.assigned_to===actor:p==='sales'?isSales(people.get(t.assigned_to)):t.assigned_to===p);
const personLabel=(id,people)=>people.get(id)?.name||(id?'Unknown account':'Unknown creator');
const origins={assigned:'Management assigned',associate:'Associate-created',personal:'Self-created',other:'Other-created',unknown:'Unknown creator'};
const nameSort=(a,b)=>a.localeCompare(b,undefined,{sensitivity:'base'});
const dueValue=t=>t.due_at?Date.parse(t.due_at):Infinity;
function filtered(rows,f,actor,people,period,now=new Date()){
 const word=String(f.search||'').trim().toLowerCase();
 return rows.filter(t=>{
  if(!scope(t,f.person,actor,people))return false;
  const o=origin(t,people),s=status(t,now);
  if(!['all','trash'].includes(f.origin)&&(f.origin==='other'?!['other','personal','unknown'].includes(o):f.origin!==o))return false;
  if(f.status!=='all'&&(f.status==='open'?s==='done':f.status==='upcoming'?s!=='open':s!==f.status))return false;
  if(f.priority!=='all'&&t.priority!==f.priority)return false;
  if(!root.SHOpsPeriod.includes(t[f.dateField],period))return false;
  return !word||[t.title,t.notes,t.lead_id,personLabel(t.assigned_to,people),personLabel(t.created_by,people),people.get(t.assigned_to)?.email,people.get(t.created_by)?.email].some(v=>String(v||'').toLowerCase().includes(word));
 });
}
function sorted(rows,sort,people,now=new Date()){
 const rank={high:0,normal:1,low:2};
 return [...rows].sort((a,b)=>{
  let n=0;
  if(sort==='newest'||sort==='oldest')n=(Date.parse(a.created_at)-Date.parse(b.created_at))*(sort==='newest'?-1:1);
  else if(sort==='assignee')n=nameSort(personLabel(a.assigned_to,people),personLabel(b.assigned_to,people));
  else if(sort==='priority')n=(rank[a.priority]??3)-(rank[b.priority]??3);
  return n||Number(status(a,now)==='done')-Number(status(b,now)==='done')||dueValue(a)-dueValue(b)||nameSort(a.title,b.title)||String(a.id).localeCompare(String(b.id));
 });
}
const ownOverdue=(rows,actor,now)=>rows.filter(t=>t.assigned_to===actor&&status(t,now)==='overdue').length;
if(!root.document){root.SHAdminTasksCore={origin,isSales,status,scope,filtered,sorted,ownOverdue};return;}
const doc=root.document,$=id=>doc.getElementById(id),db=()=>root.steadyHandsCRMClient;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=n=>'<i data-lucide="'+n+'"></i>';
const icons=()=>root.lucide?.createIcons?.();
const defaults={person:'all',origin:'all',search:'',status:'all',priority:'all',dateField:'due_at',period:'all',from:'',to:'',sort:'due',size:'50'};
const controls={person:'taskPerson',search:'taskSearch',status:'taskStatus',priority:'taskPriority',dateField:'taskDateField',period:'taskPeriod',from:'taskFrom',to:'taskTo',sort:'taskSort',size:'taskSize'};
const state={rows:[],trash:[],people:new Map(),f:{...defaults},page:0,ready:false,busy:false,error:'',message:'',actor:'',trashAvailable:false,loaded:false,gen:0};
const selection=root.SHSelection.create(),dialog=$('taskDialog');
const fields='id,assigned_to,created_by,title,notes,lead_id,due_at,priority,status,completed_at,created_at,updated_at';
const txt=(v)=>esc(v);
const label=id=>personLabel(id,state.people);
const datetime=v=>v?new Date(v).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}):'No due date';
const localTime=v=>v?new Date(+new Date(v)-new Date(v).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
const storeKey=()=> 'sh.tasks.filters.'+state.actor;
function remember(){try{const {search,...prefs}=state.f;localStorage.setItem(storeKey(),JSON.stringify(prefs))}catch{}}
function readPrefs(){try{const raw=JSON.parse(localStorage.getItem(storeKey())||'{}');for(const k of Object.keys(defaults))if(typeof raw[k]==='string')state.f[k]=raw[k]}catch{}const q=new URLSearchParams(location.search);if(q.get('user'))state.f.person=q.get('user');if(q.get('task')){state.f.origin='all';state.f.status='all';state.f.period='all';state.f.priority='all';}}
function options(entries,value){return entries.map(([id,n])=>'<option value="'+esc(id)+'" '+(id===value?'selected':'')+'>'+esc(n)+'</option>').join('')}
function peopleList(active=false){return [...state.people.values()].filter(p=>!active||p.active===true||p.id===state.actor).sort((a,b)=>nameSort(a.name,b.name));}
function populatePeople(){
 const prev=state.f.person;const personChoices=[['all','All users'],['mine','My tasks'],['sales','Sales associates'],...peopleList().map(p=>[p.id,p.name+(p.active===false?' (inactive)':'')])];
 if(!personChoices.some(([id])=>id===prev))state.f.person='all';
 $('taskPerson').innerHTML=options(personChoices,state.f.person);
}
function syncControls(){for(const [k,id] of Object.entries(controls)){const e=$(id);e.value=state.f[k];if(e.tagName==='SELECT'&&!e.value){state.f[k]=defaults[k];e.value=state.f[k]}}if(!['all','assigned','associate','other','trash'].includes(state.f.origin))state.f.origin='all';$('taskCustom').hidden=state.f.period!=='custom';}
function period(){return root.SHOpsPeriod.range(state.f.period,new Date(),state.f.from,state.f.to)}
function matches(){return sorted(filtered(state.f.origin==='trash'?state.trash:state.rows,state.f,state.actor,state.people,period()),state.f.sort,state.people)}
function currentPage(rows=matches()){const size=Number(state.f.size)||50;return rows.slice(state.page*size,(state.page+1)*size)}
function badge(text,kind=''){return '<span class="task-badge '+kind+'">'+esc(text)+'</span>'}
function metric(label,num,style=''){return '<div class="task-metric '+style+'"><span>'+esc(label)+'</span><strong>'+num.toLocaleString()+'</strong></div>'}
function button(action,title,ico,id,kind=''){return '<button type="button" class="task-icon '+kind+'" data-action="'+action+'" data-id="'+esc(id)+'" title="'+esc(title)+'" aria-label="'+esc(title)+'">'+icon(ico)+'</button>'}
function renderSelection(){
 const ids=currentPage().map(t=>t.id),selected=selection.selected;
 $('taskBulk').hidden=!selected.size;
 $('taskSelected').textContent=selected.size+' selected';
 $('taskPageCheck').checked=ids.length>0&&ids.every(id=>selected.has(id));
 $('taskPageCheck').indeterminate=ids.some(id=>selected.has(id))&&!$('taskPageCheck').checked;
 for(const row of $('taskRows').querySelectorAll('tr[data-id]')){const checked=selected.has(row.dataset.id);row.classList.toggle('is-selected',checked);row.querySelector('input').checked=checked;}
 const trash=state.f.origin==='trash';
 $('taskBulkComplete').hidden=$('taskBulkAssign').hidden=$('taskBulkTrash').hidden=trash;
 $('taskBulkRestore').hidden=!trash;
 for(const id of ['taskBulkComplete','taskBulkAssign','taskBulkTrash','taskBulkRestore'])$(id).disabled=state.busy||!state.ready;
 $('taskBulkTrash').disabled||=!state.trashAvailable;$('taskBulkRestore').disabled||=!state.trashAvailable;
}
function render(){
 const now=new Date(),scoped=state.rows.filter(t=>scope(t,state.f.person,state.actor,state.people));
 const counts={all:scoped.length,assigned:0,associate:0,other:0,trash:state.trash.filter(t=>scope(t,state.f.person,state.actor,state.people)).length};
 for(const t of scoped){const o=origin(t,state.people);counts[o==='assigned'||o==='associate'?o:'other']++}
 for(const b of $('taskScope').parentElement.querySelectorAll('[data-origin]')){b.setAttribute('aria-pressed',String(b.dataset.origin===state.f.origin));b.querySelector('[data-count]').textContent=state.loaded?counts[b.dataset.origin]:'—'}
 const rows=matches(),size=Number(state.f.size)||50,pages=Math.max(1,Math.ceil(rows.length/size));
 state.page=Math.min(state.page,pages-1);
 const visible=currentPage(rows),trash=state.f.origin==='trash';
 $('taskMetrics').innerHTML=state.loaded?metric('Open',scoped.filter(t=>t.status==='open').length)+metric('Overdue',scoped.filter(t=>status(t,now)==='overdue').length,'task-overdue')+metric('Completed',scoped.filter(t=>t.status==='done').length)+metric('My overdue alerts',ownOverdue(state.rows,state.actor,now),'task-own'):'';
 $('taskNotice').textContent=state.error||state.message||(!period()?'Choose a valid custom date range.':state.loaded?'':'Loading tasks…');
 $('taskNotice').classList.toggle('task-error',!!state.error);
 $('taskRows').innerHTML=visible.map(t=>{
  const o=origin(t,state.people),s=status(t,now);
  return '<tr data-id="'+esc(t.id)+'"><td data-label="Select"><input type="checkbox" data-pick aria-label="Select '+esc(t.title)+'"></td><td data-label="Task"><button type="button" class="task-title" data-action="edit" data-id="'+esc(t.id)+'">'+esc(t.title)+'</button>'+ (t.notes?'<small class="task-notes">'+esc(t.notes)+'</small>':'')+(t.lead_id?'<small>'+icon('link')+' Linked CRM record</small>':'')+'</td><td data-label="Assigned to"><strong>'+esc(label(t.assigned_to))+'</strong></td><td data-label="Created by">'+esc(label(t.created_by))+'<small>'+esc(origins[o])+'</small></td><td data-label="Due date">'+esc(datetime(t.due_at))+(trash?'<small>Deleted '+esc(datetime(t.deleted_at))+'</small>':'')+'</td><td data-label="Status / priority">'+badge(s==='done'?'Completed':s==='overdue'?'Overdue':'Open',s==='done'?'good':s==='overdue'?'warn':'')+'<small>'+esc(t.priority==='high'?'High priority':t.priority==='low'?'Low priority':'Normal priority')+'</small></td><td data-label="Actions"><div class="task-row-actions">'+(trash?button('restore','Restore task','undo-2',t.id):button('toggle',s==='done'?'Reopen task':'Complete task',s==='done'?'rotate-ccw':'check-circle-2',t.id)+button('edit','Edit / reassign / reschedule','pencil',t.id)+button('trash','Move to Trash','trash-2',t.id,'task-danger'))+'</div></td></tr>';
 }).join('')||'<tr><td colspan="7" class="task-empty">'+(state.loaded?'No matching '+(trash?'deleted tasks':'tasks')+'.':'Loading tasks…')+'</td></tr>';
 $('taskPage').textContent=rows.length?(state.page*size+1)+'–'+(state.page*size+visible.length)+' of '+rows.length+' tasks':'0 tasks';
 $('taskPrev').disabled=!state.page;$('taskNext').disabled=state.page>=pages-1;$('taskPageCheck').disabled=!visible.length||!state.ready;
 $('taskNew').disabled=!state.ready||state.busy;$('taskRefresh').disabled=state.busy;
 $('taskRows').querySelectorAll('[data-action]').forEach(b=>{b.disabled=!state.ready||state.busy||(['trash','restore'].includes(b.dataset.action)&&!state.trashAvailable)});
 renderSelection();icons();
}
async function result(q){const r=await q;if(r.error)throw Error(r.error.message);return r.data}
async function all(factory,key){const out=[];for(let offset=0;;){const rows=await result(factory().order(key).range(offset,offset+499));if(!rows?.length)break;out.push(...rows);offset+=rows.length;if(rows.length<500)break}return out}
async function load(message=''){
 const gen=++state.gen;state.ready=false;state.busy=true;state.error='';state.message='Loading tasks…';render();
 try{
  const [tasks,permissions,profiles,trash]=await Promise.allSettled([
   all(()=>db().from('outreach_tasks').select(fields),'id'),
   all(()=>db().from('team_permissions').select('user_id,role,active,listed,sales_enabled'),'user_id'),
   all(()=>db().from('callcenter_profiles').select('user_id,display_name,email'),'user_id'),
   all(()=>db().rpc('sh_admin_task_trash_list'),'id')
  ]);
  if(gen!==state.gen)return;
  state.trashAvailable=trash.status==='fulfilled';
  if(tasks.status!=='fulfilled'||permissions.status!=='fulfilled'||profiles.status!=='fulfilled')throw Error('Tasks or team directory unavailable. '+[tasks,permissions,profiles].filter(x=>x.status==='rejected').map(x=>x.reason.message).join(' · '));
  const people=new Map(profiles.value.map(p=>[p.user_id,{id:p.user_id,name:p.display_name||p.email||'Unnamed account',email:p.email}]));
  for(const p of permissions.value)people.set(p.user_id,{id:p.user_id,name:'Unnamed team member',...people.get(p.user_id),...p});
  state.rows=tasks.value;state.trash=state.trashAvailable?trash.value:[];
  for(const t of [...state.rows,...state.trash])for(const id of [t.assigned_to,t.created_by])if(id&&!people.has(id))people.set(id,{id,name:'Unknown account ('+id.slice(0,8)+')'});
  if(!people.has(state.actor))people.set(state.actor,{id:state.actor,name:'My account',role:'ADMIN',active:true});
  state.people=people;state.loaded=true;state.ready=true;state.message=message;
  if(!state.trashAvailable)state.error='Tasks loaded; Trash is unavailable. '+trash.reason.message;
  populatePeople();syncControls();const valid=new Set(matches().map(t=>t.id));for(const id of selection.selected)if(!valid.has(id))selection.selected.delete(id);
 }catch(e){state.error=e.message;state.message='';state.ready=false}finally{if(gen===state.gen){state.busy=false;render()}}
}
function changed(){state.page=0;selection.clear();state.message='';remember();render()}
function show(title,body){$('taskDialogBody').innerHTML='<header><h2>'+esc(title)+'</h2><button class="task-icon" type="button" id="taskClose" aria-label="Close">'+icon('x')+'</button></header>'+body;$('taskClose').onclick=()=>dialog.close();if(!dialog.open)dialog.showModal();icons()}
const formFooter=(label,kind='task-primary')=>'<p id="taskFormNotice" role="status"></p><footer><button type="button" class="task-btn" id="taskCancel">Cancel</button><button type="submit" class="task-btn '+kind+'">'+esc(label)+'</button></footer>';
function bindForm(fn){$('taskCancel').onclick=()=>dialog.close();const f=$('taskEditForm');f.onsubmit=async e=>{e.preventDefault();if(state.busy)return;const submit=f.querySelector('[type=submit]');submit.disabled=true;try{await fn(new FormData(f));dialog.close()}catch(err){$('taskFormNotice').textContent='Not saved: '+err.message;submit.disabled=false}}}
async function mutate(fn,message){if(!state.ready||state.busy)throw Error('Refresh tasks before making changes.');state.busy=true;render();try{await fn();selection.clear();root.SHNotifyAlerts?.();await load(message)}catch(err){state.error=err.message;throw err}finally{state.busy=false;render()}}
function staffChoices(current){let staff=peopleList(true).map(p=>[p.id,p.name]);if(current&&!staff.some(([id])=>id===current))staff.push([current,label(current)+' (existing assignee)']);return staff}
function selectField(label,name,entries,value){return '<label>'+esc(label)+'<select name="'+name+'" required>'+options(entries,value)+'</select></label>'}
function edit(t={}){if(!state.ready)return;const trash=state.f.origin==='trash';const assigned=t.assigned_to||(state.f.person!=='all'&&state.f.person!=='mine'&&state.f.person!=='sales'&&state.people.get(state.f.person)?.active?state.f.person:state.actor);
 const info=t.id?'<div class="task-detail-info">Created by <strong>'+esc(label(t.created_by))+'</strong> · '+esc(datetime(t.created_at))+' · '+esc(origins[origin(t,state.people)])+'</div>':'';
 show(trash?'Deleted task':t.id?'Edit task':'New task',info+'<form id="taskEditForm"><label>Task title<input name="title" maxlength="160" value="'+esc(t.title||'')+'" required></label><div class="task-form-grid">'+selectField('Assigned to','assigned_to',staffChoices(assigned),assigned)+selectField('Status','status',[['open','Open'],['done','Completed']],t.status||'open')+selectField('Priority','priority',[['normal','Normal'],['high','High'],['low','Low']],t.priority||'normal')+'<label>Due date and time<input name="due_at" type="datetime-local" value="'+esc(localTime(t.due_at))+'"></label></div><label>Notes<textarea name="notes" rows="5">'+esc(t.notes||'')+'</textarea></label>'+(t.lead_id?'<div class="task-detail-info" id="taskLead">Linked CRM record: '+esc(t.lead_id)+'</div>':'')+formFooter(trash?'Restore task':'Save task')+'</form>');
 if(t.id&&!trash)root.SHClientLinks?.mount($('taskDialogBody'),{type:'outreach_tasks',id:t.id});
 if(t.lead_id)result(db().from('crm').select('id,company,name').eq('id',t.lead_id).maybeSingle()).then(r=>{if(r&&$('taskLead')&&dialog.open){$('taskLead').innerHTML='Linked CRM record: <strong>'+esc(r.company||r.name||r.id)+'</strong> · <a href="leads.html?record='+encodeURIComponent(r.id)+'">Open lead</a>'}}).catch(()=>{});
 if(trash){for(const el of $('taskEditForm').querySelectorAll('input,select,textarea'))el.disabled=true;bindForm(()=>trashAction([t.id],true));return}
 bindForm(async f=>{const title=String(f.get('title')).trim();if(!title)throw Error('Enter a task title.');const status=f.get('status'),payload={title,notes:String(f.get('notes')||''),assigned_to:f.get('assigned_to'),priority:f.get('priority'),status,due_at:f.get('due_at')?new Date(f.get('due_at')).toISOString():null,completed_at:status==='done'?(t.completed_at||new Date().toISOString()):null,updated_at:new Date().toISOString()};
 await mutate(async()=>{const q=t.id?db().from('outreach_tasks').update(payload).eq('id',t.id):db().from('outreach_tasks').insert({...payload,created_by:state.actor});await result(q.select('id').single())},t.id?'Task updated.':'Task created.');});
}
async function update(ids,payload,message){await mutate(async()=>{for(let i=0;i<ids.length;i+=100){const batch=ids.slice(i,i+100),r=await result(db().from('outreach_tasks').update({...payload,updated_at:new Date().toISOString()}).in('id',batch).select('id'));if(r.length!==batch.length)throw Error('Some records changed or are unavailable. Refresh to verify saved changes.')}},message)}
async function trashAction(ids,restore){await mutate(async()=>{const count=await result(db().rpc(restore?'sh_admin_task_restore':'sh_admin_task_move_to_trash',{p_ids:ids}));if(Number(count)!==ids.length)throw Error('Unexpected task count. Refresh before trying again.')},ids.length+' task'+(ids.length===1?'':'s')+(restore?' restored.':' moved to Trash.'))}
function confirmTrash(ids,restore=false){if(!ids.length||!state.trashAvailable)return;show(restore?'Restore tasks?':'Move tasks to Trash?','<form id="taskEditForm"><p>'+ids.length+' task'+(ids.length===1?'':'s')+(restore?' will return to the active task list.':' will be removed from the active task list, including Outreach. You can restore them from Trash.')+'</p>'+formFooter(restore?'Restore':'Move to Trash',restore?'task-primary':'task-danger-fill')+'</form>');bindForm(()=>trashAction(ids,restore))}
function assign(ids){if(!ids.length)return;show('Reassign tasks','<form id="taskEditForm"><p>Reassign '+ids.length+' selected task'+(ids.length===1?'':'s')+'. The original creator stays unchanged.</p>'+selectField('Assigned to','assigned_to',staffChoices(),state.actor)+formFooter('Reassign')+'</form>');bindForm(f=>update(ids,{assigned_to:f.get('assigned_to')},ids.length+' tasks reassigned.'))}
function handleError(err){state.error=err.message;render()}
$('taskRows').addEventListener('click',e=>{const row=e.target.closest('tr[data-id]');if(!row||!state.ready||state.busy)return;const id=row.dataset.id,action=e.target.closest('[data-action]')?.dataset.action,t=(state.f.origin==='trash'?state.trash:state.rows).find(x=>x.id===id);if(!t)return;
 if(action){if(action==='edit')edit(t);else if(action==='trash'||action==='restore')confirmTrash([id],action==='restore');else if(action==='toggle')update([id],{status:t.status==='done'?'open':'done',completed_at:t.status==='done'?null:new Date().toISOString()},'Task updated.').catch(handleError);return}
 if(e.target.matches('[data-pick]')||e.target.closest('td')&&!e.target.closest('a,button')){selection.click(id,matches().map(t=>t.id),e);renderSelection()}
});
$('taskPageCheck').onchange=e=>{selection.setPage(currentPage().map(t=>t.id),e.target.checked);renderSelection()};
$('taskSelectAll').onclick=()=>{selection.setPage(matches().map(t=>t.id));renderSelection()};$('taskClear').onclick=()=>{selection.clear();renderSelection()};
$('taskBulkComplete').onclick=()=>{const ids=state.rows.filter(t=>selection.selected.has(t.id)&&t.status==='open').map(t=>t.id);if(ids.length)update(ids,{status:'done',completed_at:new Date().toISOString()},ids.length+' tasks completed.').catch(handleError);else handleError(Error('Selected tasks are already completed.'))};
$('taskBulkAssign').onclick=()=>assign([...selection.selected]);$('taskBulkTrash').onclick=()=>confirmTrash([...selection.selected]);$('taskBulkRestore').onclick=()=>confirmTrash([...selection.selected],true);
$('taskRefresh').onclick=()=>load();$('taskNew').onclick=()=>edit();$('taskPrev').onclick=()=>{state.page--;render()};$('taskNext').onclick=()=>{state.page++;render()};
$('taskPeriod').innerHTML=root.SHOpsPeriod.options('all');
for(const [k,id] of Object.entries(controls))$(id).addEventListener(k==='search'?'input':'change',()=>{state.f[k]=$(id).value;$('taskCustom').hidden=state.f.period!=='custom';changed()});
doc.querySelectorAll('[data-origin]').forEach(b=>b.onclick=()=>{state.f.origin=b.dataset.origin;changed()});
$('taskReset').onclick=()=>{state.f={...defaults,person:state.f.person,origin:state.f.origin};syncControls();changed()};
doc.addEventListener('keydown',e=>{if(state.ready&&!state.busy&&!dialog.open&&selection.key(e,currentPage().map(t=>t.id)))renderSelection()});
dialog.addEventListener('cancel',e=>{if(state.busy)e.preventDefault()});
async function start(){if(state.actor)return;state.actor=root.steadyHandsAdminSession?.user?.id;if(!state.actor)return;readPrefs();await load();const id=new URLSearchParams(location.search).get('task');if(id){const t=state.rows.find(x=>x.id===id);if(t)edit(t)}}
if(root.steadyHandsAdminSession)start();else root.addEventListener('steadyhands:admin-ready',start,{once:true});
})(typeof window==='undefined'?globalThis:window);
