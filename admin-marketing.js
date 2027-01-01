(()=>{'use strict';
const $=id=>document.getElementById(id);
const TZ='America/Los_Angeles',URL='https://glonbvrcudwuzjundrii.supabase.co/functions/v1/admin-marketing',KEY='sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr';
const names={facebook:'Facebook',instagram:'Instagram',google_business:'Google Business'};
const icons={facebook:'facebook',instagram:'instagram',google_business:'store'};
const state={posts:[],accounts:[],configured:false,canWrite:false,selectedDay:null,tab:'queue',page:1,detail:null,busy:false};
const localDate=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)).replace(' ','T');
const dayKey=t=>localDate(t).slice(0,10);
const format=(t,options)=>Number.isFinite(Date.parse(t))?new Intl.DateTimeFormat('en-US',{timeZone:TZ,...options}).format(new Date(t)):'Unknown';
const today=()=>dayKey(Date.now()), padded=n=>String(n).padStart(2,'0');
let [year,month]=today().split('-').map(Number);month--;
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=String(txt);return e};
const icon=n=>{let e=el('i');e.dataset.lucide=n;e.setAttribute('aria-hidden','true');return e};
const updateIcons=()=>window.lucide?.createIcons();
const status=(id,msg,kind='')=>{const node=$(id);node.textContent=msg;node.dataset.state=kind;};
const empty=(container,msg)=>container.replaceChildren(el('p','mk-empty',msg));
function tags(platforms){const wrap=el('div','mk-tags');for(const p of platforms||[]){const tag=el('span','mk-tag',names[p]||p);tag.dataset.platform=p;wrap.append(tag)}return wrap;}
function secureLink(url,label){try{const u=new window.URL(url);if(u.protocol!=='https:')return null;const a=el('a','task-btn',label);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a}catch{return null}}
async function api(body){
 const session=(await window.steadyHandsCRMClient.auth.getSession()).data?.session;
 if(!session)throw Error('Your session expired. Sign in again.');
 const multipart=body instanceof FormData,headers={apikey:KEY,Authorization:'Bearer '+session.access_token};
 if(!multipart)headers['Content-Type']='application/json';
 const r=await fetch(URL,{method:'POST',headers,body:multipart?body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(multipart?110000:60000)});
 let d;try{d=await r.json()}catch{throw Error('The marketing service is unavailable. Try refreshing.')}
 if(!r.ok||d.error)throw Error(d.error||'Marketing request failed ('+r.status+').');
 return d;
}
function calendar(){
 $('mkMonth').textContent=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',year:'numeric'}).format(new Date(Date.UTC(year,month,1)));
 const out=$('mkDays');out.replaceChildren();const start=new Date(Date.UTC(year,month,1)).getUTCDay(),n=new Date(Date.UTC(year,month+1,0)).getUTCDate();
 for(let i=0;i<start;i++)out.append(el('span'));
 const counts=new Map();for(const p of state.posts){if(!Number.isFinite(Date.parse(p.scheduled_date)))continue;const k=dayKey(p.scheduled_date);counts.set(k,(counts.get(k)||0)+1)}
 for(let d=1;d<=n;d++){const k=year+'-'+padded(month+1)+'-'+padded(d),count=counts.get(k)||0,b=el('button','mk-day'+(k===today()?' mk-today':''));b.type='button';b.setAttribute('aria-pressed',String(state.selectedDay===k));b.setAttribute('aria-label',k+', '+count+' scheduled posts');b.append(el('span','',d));if(count)b.append(el('span','mk-dot',count));b.addEventListener('click',()=>{state.selectedDay=state.selectedDay===k?null:k;calendar();posts()});out.append(b)}
}
function stats(){
 $('mkCount').textContent=state.configured?state.posts.length:'—';
 const next=state.posts.find(p=>Date.parse(p.scheduled_date)>=Date.now());$('mkNext').textContent=state.configured?(next?format(next.scheduled_date,{month:'short',day:'numeric'}):'None'):'—';$('mkNextTime').textContent=next?format(next.scheduled_date,{hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'Pacific time';
 $('mkConnected').textContent=state.configured?state.accounts.filter(a=>a.connected).length:'—';
 $('mkNew').disabled=!state.configured||!state.canWrite||state.busy||!state.accounts.some(a=>a.connected&&['facebook','instagram'].includes(a.network));
}
function posts(){
 const container=$('mkPosts'),q=$('mkSearch').value.trim().toLowerCase(),platform=$('mkPlatform').value;
 const rows=state.posts.filter(p=>(!state.selectedDay||(Number.isFinite(Date.parse(p.scheduled_date))&&dayKey(p.scheduled_date)===state.selectedDay))&&(!platform||p.platforms.includes(platform))&&(!q||((p.title||'')+' '+(p.caption||'')).toLowerCase().includes(q)));
 $('mkListTitle').textContent=state.selectedDay?format(state.selectedDay+'T12:00:00-08:00',{month:'long',day:'numeric',year:'numeric'}):'Upcoming posts';
 $('mkListSubtitle').textContent=state.configured?rows.length+' scheduled '+(rows.length===1?'post':'posts'):'Live queue not available';$('mkClearDay').hidden=!state.selectedDay;
 if(!rows.length){empty(container,state.configured?'No scheduled posts match this view.':'Connect Upload-Post to see the live schedule.');return}
 container.replaceChildren();
 for(const p of rows){
 const btn=el('button','mk-post');btn.type='button';const thumb=el('span','mk-thumb');
 if(p.thumbnail_url){const img=el('img');img.src=p.thumbnail_url;img.alt='';img.loading='lazy';img.addEventListener('error',()=>{thumb.replaceChildren(icon(p.post_type==='video'?'film':'images'));updateIcons()});thumb.append(img)}else thumb.append(icon(p.post_type==='video'?'film':'images'));
 const body=el('div');body.append(el('time','',format(p.scheduled_date,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})),el('strong','',p.title||p.caption||'Untitled post'),tags(p.platforms));
 btn.append(thumb,body,icon('chevron-right'));btn.addEventListener('click',()=>openDetail(p));container.append(btn)}
 updateIcons();
}
function accountIcon(network){
 if(network==='instagram'||network==='facebook'){const img=el('img','mk-social-icon');img.src='assets/social-'+network+'.svg';img.alt=names[network]||'';img.width=34;img.height=34;return img}
 return icon(icons[network]||'link');
}
function accounts(){
 const out=$('mkAccountRows');if(!state.configured){empty(out,'Account status is not verified yet.');return}
 out.replaceChildren(...state.accounts.map(a=>{const card=el('div','mk-account');card.append(accountIcon(a.network),el('strong','',names[a.network]||a.network),el('span','',a.name),el('small','',a.connected?'Connected'+(a.network==='google_business'?' · read only here':''):a.needs_reconnect?'Reconnect required':'Not connected'));return card}));updateIcons();
}
async function refresh(){
 if(state.busy)return;state.busy=true;$('mkRefresh').disabled=true;stats();status('mkStatus','Checking live schedule…');
 try{
 const d=await api({action:'overview'});
 state.configured=d.configured===true;state.canWrite=d.can_write===true;state.posts=(d.posts||[]).sort((a,b)=>Date.parse(a.scheduled_date)-Date.parse(b.scheduled_date));state.accounts=d.accounts||[];
 $('mkSetup').hidden=state.configured;
 status('mkStatus',state.configured?'Synced '+format(d.synced_at,{hour:'numeric',minute:'2-digit',timeZoneName:'short'})+' · Upload-Post profile default':d.message||'Setup required.',state.configured?'ok':'');
 }catch(e){state.configured=false;state.canWrite=false;state.posts=[];state.accounts=[];status('mkStatus',e.message,'error');}
 finally{state.busy=false;$('mkRefresh').disabled=false;stats();calendar();posts();accounts();if(state.tab==='history')loadHistory()}
}
let historyVersion=0;
async function loadHistory(){
 const v=++historyVersion,out=$('mkHistoryRows');$('mkHistoryPrev').disabled=true;$('mkHistoryNext').disabled=true;$('mkHistoryPage').textContent='Page '+state.page;
 if(!state.configured){empty(out,'Connect Upload-Post to view publishing results.');return}
 empty(out,'Loading publication results…');
 try{const d=await api({action:'history',page:state.page});if(v!==historyVersion)return;
 if(!d.history.length)empty(out,'No completed uploads on this page. Scheduled content is listed separately.');
 else{out.replaceChildren();for(const h of d.history){const row=el('div','mk-history-row'),time=el('div');time.append(el('strong','',names[h.platform]||h.platform),el('small','',format(h.upload_timestamp,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})));const caption=el('div');caption.append(el('strong','',h.post_title||h.media_type||'Post'));if(h.error_message)caption.append(el('small','',h.error_message));const tag=el('span','mk-tag',h.success?'Published':'Failed');tag.dataset.status=h.success?'success':'failed';row.append(time,caption,tag);const link=secureLink(h.post_url,'View post');if(link)row.append(link);out.append(row)}}
 $('mkHistoryPrev').disabled=state.page<=1;$('mkHistoryNext').disabled=state.page*20>=d.total;
 }catch(e){if(v===historyVersion)empty(out,e.message)}
}
function changeTab(tab){state.tab=tab;document.querySelectorAll('.mk-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));$('mkQueue').hidden=tab!=='queue';$('mkHistory').hidden=tab!=='history';$('mkAccounts').hidden=tab!=='accounts';if(tab==='history')loadHistory()}
let detailVersion=0,detailBusy=false;
async function openDetail(p){
 const v=++detailVersion;state.detail=p;detailBusy=false;$('mkEditTools').hidden=true;$('mkDetailInfo').replaceChildren(el('strong','',format(p.scheduled_date,{dateStyle:'full',timeStyle:'short'})),tags(p.platforms));$('mkDetailCaption').textContent=p.title||p.caption||'';$('mkDetailMedia').replaceChildren();status('mkDetailStatus','Loading media preview…');$('mkDetail').showModal();
 try{const d=await api({action:'detail',job_id:p.job_id});if(v!==detailVersion)return;
 for(const url of d.media_urls||[]){const node=el(d.post_type==='video'?'video':'img');node.src=url;node.setAttribute('referrerpolicy','no-referrer');if(d.post_type==='video'){node.controls=true;node.preload='metadata'}else{node.alt='Scheduled flyer';node.loading='lazy'}$('mkDetailMedia').append(node)}
 if(!d.media_urls.length)status('mkDetailStatus','Media preview unavailable.');else status('mkDetailStatus','');
 const editable=state.canWrite&&d.editable&&p.platforms.every(n=>['facebook','instagram'].includes(n));
 $('mkEditTools').hidden=!editable;
 if(editable&&Number.isFinite(Date.parse(p.scheduled_date)))$('mkEditDate').value=localDate(p.scheduled_date);
 }catch(e){if(v===detailVersion)status('mkDetailStatus',e.message,'error')}
}
async function mutate(action){
 if(detailBusy||!state.detail)return;const p=state.detail,b={action,job_id:p.job_id};
 if(action==='cancel'){if(!confirm('Cancel this scheduled post on ALL selected platforms? Its stored media will be deleted.'))return;b.confirm=p.job_id}
 else{b.date=$('mkEditDate').value;if(!b.date){status('mkDetailStatus','Choose a date and time.','error');return}if(!confirm('Move this post to '+b.date.replace('T',' ')+' Pacific time?'))return}
 detailBusy=true;$('mkReschedule').disabled=$('mkCancel').disabled=true;status('mkDetailStatus','Saving…');
 try{await api(b);$('mkDetail').close();await refresh();status('mkStatus',action==='cancel'?'Scheduled post cancelled.':'Scheduled time updated.','ok')}
 catch(e){status('mkDetailStatus',e.message,'error')}
 finally{detailBusy=false;$('mkReschedule').disabled=$('mkCancel').disabled=false}
}
let files=[],previewUrls=[],pendingId=null,submitting=false;
function clearPreview(){for(const u of previewUrls)window.URL.revokeObjectURL(u);previewUrls=[];$('mkFilePreview').replaceChildren()}
function preview(){
 clearPreview();files=Array.from($('mkFiles').files||[]);for(const f of files){const div=el('div'),url=window.URL.createObjectURL(f);previewUrls.push(url);const media=el(f.type.startsWith('video/')?'video':'img');media.src=url;if(media.tagName==='VIDEO'){media.controls=true;media.preload='metadata'}else media.alt=f.name;div.append(media,el('p','mk-file-name',f.name));$('mkFilePreview').append(div)}
}
function openComposer(){
 if(!state.canWrite||!state.configured)return;pendingId=null;$('mkForm').reset();$('mkType').value='photo';setType();$('mkDate').value=localDate(Date.now()+86400000).slice(0,10)+'T11:00';
 document.querySelectorAll('#mkForm input[name=platform]').forEach(b=>{b.disabled=!state.accounts.some(a=>a.network===b.value&&a.connected);b.checked=!b.disabled});status('mkFormStatus','');$('mkComposer').showModal();
}
function setType(){const video=$('mkType').value==='video';$('mkFiles').value='';$('mkFiles').accept=video?'video/mp4,video/quicktime':'image/png,image/jpeg';$('mkFiles').multiple=!video;$('mkFileHelp').textContent=video?'One MP4 or MOV reel. Maximum 20 MB.':'Up to 10 JPG/PNG images, in selection order. Maximum 20 MB total.';preview()}
async function submit(event){
 event.preventDefault();if(submitting)return;
 const chosen=Array.from(document.querySelectorAll('#mkForm input[name=platform]:checked:not(:disabled)')).map(b=>b.value),type=$('mkType').value,date=$('mkDate').value;
 if(!chosen.length||!files.length||files.length>(type==='photo'?10:1)||files.reduce((n,f)=>n+f.size,0)>20*1024*1024){status('mkFormStatus','Select connected accounts and valid media (20 MB max).','error');return}
 if(!confirm('Schedule this '+type+' post for '+date.replace('T',' ')+' Pacific time on '+chosen.map(p=>names[p]).join(' and ')+'?'))return;
 pendingId=pendingId||crypto.randomUUID();const f=new FormData();f.set('action','schedule');f.set('type',type);f.set('date',date);f.set('caption',$('mkCaption').value);f.set('idempotency',pendingId);for(const p of chosen)f.append('platform',p);for(const file of files)f.append('media',file,file.name);
 submitting=true;$('mkSubmit').disabled=true;$('mkCloseComposer').disabled=true;status('mkFormStatus','Uploading and scheduling…');
 try{const d=await api(f);pendingId=null;$('mkComposer').close();clearPreview();const [y,m]=date.split('-').map(Number);year=y;month=m-1;state.selectedDay=null;changeTab('queue');await refresh();status('mkStatus',state.posts.some(p=>p.job_id===d.job_id)?'Scheduled and verified in the queue.':'Job accepted. Refresh to verify it in the queue.','ok')}
 catch(e){status('mkFormStatus',e.message+' If the outcome is uncertain, check Upload-Post before sending again. The same request ID is retained while this composer is open.','error')}
 finally{submitting=false;$('mkSubmit').disabled=false;$('mkCloseComposer').disabled=false}
}
document.querySelectorAll('.mk-tabs button').forEach(b=>b.addEventListener('click',()=>changeTab(b.dataset.tab)));
$('mkRefresh').addEventListener('click',refresh);$('mkNew').addEventListener('click',openComposer);
function moveMonth(delta){const d=new Date(Date.UTC(year,month+delta,1));year=d.getUTCFullYear();month=d.getUTCMonth();state.selectedDay=null;calendar();posts()}
$('mkPrev').addEventListener('click',()=>moveMonth(-1));$('mkForward').addEventListener('click',()=>moveMonth(1));$('mkToday').addEventListener('click',()=>{[year,month]=today().split('-').map(Number);month--;state.selectedDay=null;calendar();posts()});
$('mkClearDay').addEventListener('click',()=>{state.selectedDay=null;calendar();posts()});$('mkSearch').addEventListener('input',posts);$('mkPlatform').addEventListener('change',posts);
$('mkHistoryPrev').addEventListener('click',()=>{if(state.page>1)state.page--;loadHistory()});$('mkHistoryNext').addEventListener('click',()=>{state.page++;loadHistory()});
$('mkCloseDetail').addEventListener('click',()=>{if(!detailBusy)$('mkDetail').close()});$('mkDetail').addEventListener('close',()=>{detailVersion++;$('mkDetailMedia').replaceChildren()});$('mkDetail').addEventListener('cancel',e=>{if(detailBusy)e.preventDefault()});
$('mkReschedule').addEventListener('click',()=>mutate('reschedule'));$('mkCancel').addEventListener('click',()=>mutate('cancel'));
$('mkType').addEventListener('change',setType);$('mkFiles').addEventListener('change',preview);$('mkForm').addEventListener('submit',submit);$('mkCloseComposer').addEventListener('click',()=>{if(!submitting)$('mkComposer').close()});$('mkComposer').addEventListener('cancel',e=>{if(submitting)e.preventDefault()});$('mkComposer').addEventListener('close',clearPreview);
calendar();posts();accounts();
if(window.steadyHandsAdminSession)refresh();else window.addEventListener('steadyhands:admin-ready',refresh,{once:true});
})();

