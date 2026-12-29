(()=>{
'use strict';
const $=id=>document.getElementById(id),D=window.TeamLearningData;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const duration=s=>Number.isFinite(Number(s))&&s!=null?Math.floor(Number(s)/60)+'m '+Math.floor(Number(s)%60)+'s':'Not recorded';
const state={users:[],records:[],ready:false,loading:false,selected:'',query:'',filter:'all'};
const statuses={'not-started':'Not started',progress:'In progress',complete:'Complete'};
const badge=s=>'<span class="ops-badge '+(s==='complete'?'good':s==='progress'?'blue':'')+'">'+statuses[s]+'</span>';
const person=u=>'<span class="ops-person"><span class="ops-avatar">'+esc(D.name(u).slice(0,2).toUpperCase())+'</span><span><strong>'+esc(D.name(u))+'</strong><small>'+esc(u.email||'')+(D.inactive(u)?' · Disabled':'')+'</small></span></span>';
const progress=u=>D.lessonProgress(state.records.filter(r=>String(r.user_id)===u.user_id));
const bar=n=>'<div class="ops-training-bar" role="progressbar" aria-label="Lessons completed" aria-valuenow="'+n+'" aria-valuemin="0" aria-valuemax="'+D.lessons.length+'"><span style="width:'+n/D.lessons.length*100+'%"></span></div>';
const metric=(label,value)=>'<div class="ops-metric"><span>'+label+'</span><strong>'+value+'</strong></div>';
function render(){
 if(!state.ready)return;
 const entries=state.users.filter(u=>$('trainingAccount').value==='all'||D.inactive(u)===($('trainingAccount').value==='disabled')).map(u=>({u,p:progress(u)}));
 $('trainingMetrics').innerHTML=metric('Sales associates',entries.length)+metric('Not started',entries.filter(x=>x.p.status==='not-started').length)+metric('In progress',entries.filter(x=>x.p.status==='progress').length)+metric('Training complete',entries.filter(x=>x.p.status==='complete').length);
 const matches=entries.filter(({u,p})=>(state.filter==='all'||p.status===state.filter)&&[D.name(u),u.email].some(v=>String(v||'').toLowerCase().includes(state.query)));
 const selected=entries.find(x=>x.u.user_id===state.selected);
 $('trainingDirectory').hidden=!!selected;$('trainingDetail').hidden=!selected;
 $('trainingRecords').innerHTML=matches.map(({u,p})=>'<tr><td>'+person(u)+'</td><td>'+badge(p.status)+'</td><td>'+p.completed+' / '+D.lessons.length+bar(p.completed)+'</td><td><button type="button" class="ops-btn" data-training-person="'+esc(u.user_id)+'">View lessons</button></td></tr>').join('')||'<tr><td colspan="4" class="ops-empty">No matching sales associates.</td></tr>';
 $('trainingPeople').innerHTML=matches.map(({u,p})=>'<button class="ops-list-person" type="button" data-training-person="'+esc(u.user_id)+'" aria-pressed="'+(state.selected===u.user_id)+'">'+person(u)+'<span class="ops-badge">'+p.completed+'/'+D.lessons.length+'</span></button>').join('');
 if(selected){const {u,p}=selected;$('trainingPerson').innerHTML=person(u)+badge(p.status);$('trainingLessons').innerHTML=p.rows.map(({name,record:r},i)=>'<article class="ops-lesson"><div><small class="ops-muted">Lesson '+(i+1)+'</small><h3>'+esc(name)+'</h3></div>'+badge(r?.completed===true?'complete':r?'progress':'not-started')+(r?'<div class="ops-lesson-meta"><span>Watched: '+esc(duration(r.seconds_watched))+'</span><span>Playback: '+esc(duration(r.last_position_seconds))+(r.duration_seconds!=null?' / '+esc(duration(r.duration_seconds)):'')+'</span>'+(r.updated_at?'<span>Updated: '+esc(new Date(r.updated_at).toLocaleString())+'</span>':'')+'</div>':'<small class="ops-muted">No playback record</small>')+'</article>').join('');}
}
async function load(){
 if(state.loading||!window.steadyHandsAdminSession||!window.steadyHandsCRMClient)return;
 state.loading=true;state.ready=false;$('trainingRefresh').disabled=true;$('trainingNotice').textContent='Loading training records…';$('trainingMetrics').innerHTML='';$('trainingRecords').innerHTML='';$('trainingLessons').innerHTML='';$('trainingPeople').innerHTML='';
 try{
  const client=window.steadyHandsCRMClient;state.users=await D.directory(client);
  state.records=await D.forMembers(client,'training_progress','user_id,lesson_id,completed,seconds_watched,duration_seconds,last_position_seconds,updated_at','user_id',state.users.map(u=>u.user_id),q=>q,'user_id');
  const requested=state.selected||new URLSearchParams(location.search).get('user');const target=state.users.find(u=>u.user_id===requested);
  state.selected=target?requested:'';if(target&&D.inactive(target))$('trainingAccount').value='all';
  state.ready=true;$('trainingNotice').textContent='Progress from recorded training lessons.';render();
 }catch(e){$('trainingNotice').textContent='Training records unavailable: '+(e.message||e);$('trainingRecords').innerHTML='<tr><td colspan="4">No completion status assumed.</td></tr>';}
 finally{state.loading=false;$('trainingRefresh').disabled=false;}
}
$('trainingSearch').addEventListener('input',e=>{state.query=e.target.value.trim().toLowerCase();render();});
$('trainingFilter').addEventListener('change',e=>{state.filter=e.target.value;render();});
$('trainingAccount').addEventListener('change',()=>{state.selected='';render();});
$('trainingRefresh').addEventListener('click',load);
$('trainingBack').addEventListener('click',()=>{state.selected='';render();});
$('trainingBoard').addEventListener('click',e=>{const b=e.target.closest('[data-training-person]');if(b&&state.ready){state.selected=b.dataset.trainingPerson;render();}});
window.loadTeamTraining=()=>{if(!state.ready)load();};
window.addEventListener('steadyhands:training-invalidated',()=>{state.ready=false;if(location.hash==='#training')load();});
})();
