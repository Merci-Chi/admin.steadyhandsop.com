(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmtMin=n=>Math.floor(n/60)+'h '+String(Math.floor(n%60)).padStart(2,'0')+'m';
  const time=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  const dayLabel=ms=>new Date(ms).toLocaleDateString([],{weekday:'short',month:'short',day:'numeric',year:'numeric'});
  const state={calls:[],users:[],loading:false};

  function compute(calls,thresholdMinutes) {
    const groups=new Map();
    for(const r of calls) {
      if(!r.user_id||/didn.t call|did not call/i.test(r.outcome||''))continue;
      const start=Date.parse(r.connected_at||r.created_at||'');
      if(!Number.isFinite(start))continue;
      const providedEnd=Date.parse(r.ended_at||'');
      const duration=Math.max(0,Number(r.duration_seconds)||0)*1000;
      const end=Number.isFinite(providedEnd)&&providedEnd>=start?providedEnd:start+duration;
      const date=new Date(start),key=String(r.user_id)+'|'+date.getFullYear()+'-'+(date.getMonth()+1)+'-'+date.getDate();
      if(!groups.has(key))groups.set(key,{user:String(r.user_id),day:date,start,end,intervals:[],calls:0});
      const group=groups.get(key);group.start=Math.min(group.start,start);group.end=Math.max(group.end,end);
      group.intervals.push([start,end]);group.calls++;
    }
    return [...groups.values()].map(g=>{
      const intervals=g.intervals.sort((a,b)=>a[0]-b[0]);
      let lastEnd=intervals[0][1],excluded=0,recorded=lastEnd-intervals[0][0];
      for(let i=1;i<intervals.length;i++){
        const gap=Math.max(0,intervals[i][0]-lastEnd);
        if(gap>thresholdMinutes*60000)excluded+=gap;
        recorded+=Math.max(0,intervals[i][1]-Math.max(lastEnd,intervals[i][0]));
        lastEnd=Math.max(lastEnd,intervals[i][1]);
      }
      g.span=Math.max(0,g.end-g.start)/60000;g.excluded=excluded/60000;
      g.active=Math.max(0,g.span-g.excluded);g.recorded=recorded/60000;
      return g;
    }).sort((a,b)=>b.start-a.start||a.user.localeCompare(b.user));
  }

  function dateKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function rangeFor(period,now=new Date(),from='',to=''){
    const end=new Date(now);end.setHours(0,0,0,0);const start=new Date(end);
    if(period==='all')return {start:null,end:null};
    if(period==='week'||period==='last-week')start.setDate(start.getDate()-start.getDay()-(period==='last-week'?7:0));
    if(period==='last-week'){const b=new Date(start);b.setDate(b.getDate()+7);return {start,end:b};}
    if(period==='last-month'){const a=new Date(start.getFullYear(),start.getMonth()-1,1),b=new Date(start.getFullYear(),start.getMonth(),1);return {start:a,end:b};}
    if(period==='7'||period==='30')start.setDate(start.getDate()-Number(period)+1);
    if(period==='month')start.setDate(1);
    if(period==='custom'){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)return null;
      const a=new Date(from+'T00:00:00'),b=new Date(to+'T00:00:00');if(!Number.isFinite(+a)||!Number.isFinite(+b)||dateKey(a)!==from||dateKey(b)!==to)return null;b.setDate(b.getDate()+1);return {start:a,end:b};
    }
    end.setDate(end.getDate()+1);return {start,end};
  }
  window.SteadyHandsWorkHours={compute,rangeFor};
  const D=window.TeamLearningData;
  let ready=false,gen=0,selected='',query='',account='active';
  const period=()=>$('hoursPeriod').value;
  const range=()=>rangeFor(period(),new Date(),$('hoursFrom').value,$('hoursTo').value);
  const sum=(rows,k)=>rows.reduce((n,r)=>n+r[k],0);
  const person=u=>'<span class="ops-person"><span class="ops-avatar">'+esc(D.name(u).slice(0,2).toUpperCase())+'</span><span><strong>'+esc(D.name(u))+'</strong><small>'+esc(u.email||'')+(D.inactive(u)?' · Disabled':'')+'</small></span></span>';
  const metric=(label,value,sub)=>'<div class="ops-metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong><small>'+esc(sub)+'</small></div>';
  function render(){
    if(!ready)return;
    const threshold=Number($('hoursGap').value),r=range();
    if(!r)return;
    const all=compute(state.calls,threshold).filter(g=>!r.start||(g.start>=+r.start&&g.start<+r.end));
    const people=state.users.filter(u=>account==='all'||D.inactive(u)===(account==='disabled'));
    const scoped=people.filter(u=>!selected||u.user_id===selected);
    const ids=new Set(scoped.map(u=>u.user_id)),data=all.filter(g=>ids.has(g.user));
    $('hoursMetrics').innerHTML=metric('Estimated active',fmtMin(sum(data,'active')),'From call activity')+metric(selected?'Days with calls':'Associate-days with calls',data.length,'Recorded activity only')+metric('Calls logged',sum(data,'calls'),'Qualifying call records')+metric('Recorded call time',fmtMin(sum(data,'recorded')),'Overlapping intervals counted once');
    const matches=people.filter(u=>[D.name(u),u.email].some(v=>String(v||'').toLowerCase().includes(query)));
    const rows=u=>all.filter(g=>g.user===u.user_id);
    const sorted=matches.sort((a,b)=>sum(rows(b),'active')-sum(rows(a),'active')||D.name(a).localeCompare(D.name(b)));
    const p=people.find(u=>u.user_id===selected);
    $('hoursDirectory').hidden=!!p;$('hoursDetail').hidden=!p;
    $('hoursAssociates').innerHTML=sorted.map(u=>{const g=rows(u);return '<tr><td>'+person(u)+'</td><td>'+g.length+'</td><td>'+sum(g,'calls')+'</td><td>'+fmtMin(sum(g,'recorded'))+'</td><td><strong>'+fmtMin(sum(g,'active'))+'</strong></td><td><button class="ops-btn" data-person="'+esc(u.user_id)+'">View breakdown</button></td></tr>';}).join('')||'<tr><td colspan="6" class="ops-empty">No matching sales associates.</td></tr>';
    $('hoursDetailList').innerHTML=sorted.map(u=>'<button type="button" class="ops-list-person" data-person="'+esc(u.user_id)+'" aria-pressed="'+(u.user_id===selected)+'">'+person(u)+'<span class="ops-badge">'+fmtMin(sum(rows(u),'active'))+'</span></button>').join('');
    if(p){
      $('hoursPerson').innerHTML=person(p)+'<a class="ops-btn" href="admin.html?user='+encodeURIComponent(p.user_id)+'">Associate profile</a>';
      $('hoursRows').innerHTML=data.map(g=>'<tr><td>'+esc(dayLabel(g.start))+'</td><td>'+esc(time(g.start))+'</td><td>'+esc(time(g.end))+'</td><td>'+g.calls+'</td><td>'+fmtMin(g.recorded)+'</td><td>'+fmtMin(g.span)+'</td><td>'+fmtMin(g.excluded)+'</td><td><strong>'+fmtMin(g.active)+'</strong></td></tr>').join('')||'<tr><td colspan="8" class="ops-empty">No qualifying call records for this period.</td></tr>';
    }
    $('hoursNotice').textContent=(r.start?dateKey(r.start)+' – '+dateKey(new Date(+r.end-1)):'All time')+' · '+people.length+' listed sales associates · '+(all.length?'Call activity loaded.':'No qualifying calls in this period.');
  }
  function select(id){selected=id;const url=new URL(location.href);if(id)url.searchParams.set('user',id);else url.searchParams.delete('user');history.replaceState(null,'',url);render();}
  async function load(){
    if(!window.steadyHandsAdminSession||!window.steadyHandsCRMClient)return;
    const generation=++gen;const r=range();ready=false;
    $('hoursMetrics').innerHTML='';$('hoursAssociates').innerHTML='';$('hoursDetailList').innerHTML='';$('hoursRows').innerHTML='';$('hoursNotice').textContent=r?'Loading call records…':'Choose a valid start and end date.';
    if(!r){$('hoursRefresh').disabled=false;return;}
    $('hoursRefresh').disabled=true;
    try{
      const client=window.steadyHandsCRMClient;
      const users=await D.directory(client);
      const a=r.start?.toISOString(),b=r.end?.toISOString();
      const calls=await D.forMembers(client,'callcenter_call_activity','id,user_id,created_at,connected_at,ended_at,duration_seconds,outcome','user_id',users.map(u=>u.user_id),q=>a?q.or('and(connected_at.gte.'+a+',connected_at.lt.'+b+'),and(connected_at.is.null,created_at.gte.'+a+',created_at.lt.'+b+')'):q,'id');
      if(generation!==gen)return;
      state.calls=calls;state.users=users;
      const requested=selected||new URLSearchParams(location.search).get('user');
      if(users.some(u=>u.user_id===requested)){selected=requested;if(D.inactive(users.find(u=>u.user_id===selected))&&account==='active'){account='all';$('hoursAccount').value='all';}}else selected='';
      ready=true;render();
    }catch(error){if(generation!==gen)return;$('hoursNotice').textContent='Unable to load work hours: '+(error?.message||'Please try again.');$('hoursAssociates').innerHTML='<tr><td colspan="6">Data unavailable; no zero-hours assumption was made.</td></tr>';}
    finally{if(generation===gen)$('hoursRefresh').disabled=false;}
  }
  const today=dateKey(new Date());$('hoursFrom').value=today;$('hoursTo').value=today;
  $('hoursPeriod').addEventListener('change',()=>{$('hoursCustom').hidden=period()!=='custom';load();});
  ['hoursFrom','hoursTo'].forEach(id=>$(id).addEventListener('change',()=>{if(period()==='custom')load();}));
  $('hoursGap').addEventListener('change',render);
  $('hoursSearch').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();render();});
  $('hoursAccount').addEventListener('change',e=>{account=e.target.value;selected='';select('');});
  $('hoursRefresh').addEventListener('click',load);
  $('hoursBack').addEventListener('click',()=>select(''));
  $('hoursBoard').addEventListener('click',e=>{const b=e.target.closest('[data-person]');if(b&&ready)select(b.dataset.person);});
  if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',load,{once:true});
})();
