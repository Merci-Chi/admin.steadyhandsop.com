(()=>{'use strict';
const $=id=>document.getElementById(id),db=()=>window.steadyHandsCRMClient;
const name={instagram:'Instagram',facebook:'Facebook'};
const labels={new:'To follow',followed:'Followed',contacted:'Contacted',skipped:'Skipped'};
const state={tab:'prospects',platform:'instagram',accounts:[],configured:false,provider:'upload-post',readOnly:false,canWrite:false,prospects:[],prospectPage:1,serial:0,mediaCursor:'',mediaNext:'',cursor:'',next:'',post:'',mediaRows:[]};
const el=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=String(txt);return e};
const text=(id,msg)=>{$(id).textContent=msg};
const icons=()=>window.lucide?.createIcons();
function glyph(name){const i=el('i');i.dataset.lucide=name;i.setAttribute('aria-hidden','true');return i}
function brand(platform,size=34){const img=el('img');img.src='assets/social-'+(platform==='facebook'?'facebook':'instagram')+'.svg';img.alt=name[platform]||'';img.width=size;img.height=size;return img}
const arr=x=>Array.isArray(x)?x:[];
const date=s=>Number.isFinite(Date.parse(s))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'}).format(new Date(s)):'';
function button(label,fn,cls='sm-button'){const b=el('button',cls,label);b.type='button';b.onclick=fn;return b}
function link(url,label){const a=el('a','sm-button',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function metric(label,v,icon,tone=''){const n=el('div','sm-metric');n.dataset.tone=tone;n.append(el('small','',label),el('strong','',v));if(icon){const badge=el('span','sm-metric-icon');badge.append(glyph(icon));n.append(badge)}return n}
function profileURL(platform,handle){return platform==='instagram'?'https://www.instagram.com/'+encodeURIComponent(handle)+'/':/^\d+$/.test(handle)?'https://www.facebook.com/profile.php?id='+handle:'https://www.facebook.com/'+encodeURIComponent(handle);}
function handleFrom(platform,input){
 let h=input.trim().replace(/^@/,'').toLowerCase();
 if(/^https?:\/\//.test(h)){
   const u=new URL(h),hosts=platform==='instagram'?['instagram.com','www.instagram.com']:['facebook.com','www.facebook.com','m.facebook.com'];
   if(!hosts.includes(u.hostname)||u.protocol!=='https:'||u.port||u.username||u.password)throw Error('Use a valid '+name[platform]+' profile URL.');
   h=platform==='facebook'&&u.pathname==='/profile.php'?u.searchParams.get('id')||'':u.pathname.replace(/^\/|\/$/g,'');
 }
 if(!/^[a-z0-9_][a-z0-9_.-]{0,99}$/.test(h)||['p','reel','stories','explore','accounts','share','watch','groups','login','search','profile.php'].includes(h))throw Error('Enter a profile handle or Page link, not a post or group.');
 if(platform==='instagram'&&!/^[a-z0-9_.]{1,30}$/.test(h))throw Error('Enter a valid Instagram username.');
 return h;
}
async function api(body){
 const session=(await db().auth.getSession()).data?.session;
 if(!session)throw Error('Sign in again.');
 const response=await fetch('https://glonbvrcudwuzjundrii.supabase.co/functions/v1/admin-social',{method:'POST',cache:'no-store',headers:{apikey:'sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr',Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
 const d=await response.json().catch(()=>({}));
 if(!response.ok||d.error)throw Error(d.error||'Social service unavailable ('+response.status+').');
 return d;
}
function connection(kind,title,message,setup=false){
 $('socialSetup').dataset.state=kind;text('socialConnectionTitle',title);text('socialStatus',message);
 const toggle=$('socialConfigToggle');
 toggle.hidden=!setup||!state.canWrite||state.readOnly;
 toggle.replaceChildren(glyph('key-round'),document.createTextNode(state.configured?'Manage setup':'Set up connection'));
 if(!setup||!state.canWrite||state.readOnly)$('socialSecret').hidden=true;
}
async function status(){
 connection('loading','Checking connections','Verifying Instagram and Facebook…');$('socialRefresh').disabled=true;
 try{
 const d=await api({action:'status'});state.configured=d.configured===true;state.canWrite=d.can_write===true;state.accounts=d.accounts||[];state.provider=d.provider||'upload-post';state.readOnly=d.read_only===true;
 for(const platform of ['instagram','facebook']){
  const a=state.accounts.find(x=>x.platform===platform),n=$(platform==='instagram'?'socialInstagram':'socialFacebook');
  n.textContent=!state.configured?'Setup required':a?.reauth?'Reconnect required':a?.readable?'Connected':a?.linked?(state.readOnly?'Profile linked · posts restricted':'Check permissions'):'Not connected';
  n.dataset.state=a?.readable&&!a.reauth?'good':'warn';
 }
 const available=state.accounts.filter(a=>a.readable&&!a.reauth).length;
 if(!state.configured)connection('warn',d.credential_invalid?'Connection needs attention':'Activate the integration',state.canWrite?(d.credential_invalid?d.message:'Connect your existing Upload-Post account using its API key.'):'Ask the business owner to activate the integration.',true);
 else if(available===2)connection('good','Both accounts connected',state.readOnly?'Instagram and Facebook are responding directly through Meta. View posts and available account counts; manage replies and publishing in Business Suite.':'Instagram and Facebook are responding. Manage posts, comments, messages and insights from this workspace.',true);
 else if(state.readOnly&&state.accounts.length===2&&state.accounts.every(a=>a.linked&&!a.reauth))connection('warn','Both profiles verified · limited post access','The verified accounts remain linked. Use Analytics to load available profile counts. A platform marked posts restricted does not currently allow the post list; view its content in Meta Business Suite.',false);
 else connection('warn',available?'One account connected':'Connection needs attention','Check the account permissions or reconnect with the provider. Your prospect tracker remains available.',true);
 }catch(e){
 state.configured=false;state.canWrite=false;state.accounts=[];state.readOnly=false;
 for(const k of ['socialInstagram','socialFacebook']){$(k).textContent='Unverified';$(k).dataset.state='warn'}
 connection('warn','Unable to verify',e.message,true);
 }finally{$('socialRefresh').disabled=false;icons()}
}
async function loadProspects(){
 text('prospectNotice','Loading saved prospects…');
 try{const rows=[];for(let start=0;;start+=500){const r=await db().from('admin_social_prospects').select('*').order('created_at').order('id').range(start,start+499);if(r.error)throw r.error;rows.push(...r.data);if(r.data.length<500)break}state.prospects=rows;renderProspects();}
 catch(e){text('prospectNotice','Unable to load saved prospects: '+(e.message||'Check database access.'))}
}
async function saveProspect(row,changes){
 const r=await db().from('admin_social_prospects').update(changes).eq('id',row.id).select().single();if(r.error)throw r.error;Object.assign(row,r.data);
}
function renderProspects(){
 const list=state.prospects,q=$('prospectSearch').value.trim().toLowerCase(),platform=$('prospectFilter').value,status=$('prospectStatus').value,category=$('prospectCategoryFilter').value;
 text('smTabCount',list.length);
 $('socialProspectStats').replaceChildren(metric('Total prospects',list.length,'users-round'),metric('To follow',list.filter(p=>p.status==='new').length,'user-plus','amber'),metric('Followed',list.filter(p=>p.status==='followed').length,'circle-check','green'),metric('Contacted',list.filter(p=>p.status==='contacted').length,'messages-square'));
 const cat=$('prospectCategoryFilter');cat.replaceChildren(new Option('All categories',''),...[...new Set(list.map(p=>p.category))].sort().map(c=>new Option(c,c)));cat.value=category;
 const visible=list.filter(p=>(!platform||p.platform===platform)&&(!status||p.status===status)&&(!category||p.category===category)&&[p.handle,p.name,p.category,p.notes].join(' ').toLowerCase().includes(q)).sort((a,b)=>a.handle.localeCompare(b.handle));
 const perPage=12,maxPage=Math.max(1,Math.ceil(visible.length/perPage));state.prospectPage=Math.max(1,Math.min(maxPage,state.prospectPage));
 const start=(state.prospectPage-1)*perPage,page=visible.slice(start,start+perPage);
 const out=$('prospectRows');out.replaceChildren();text('prospectNotice',visible.length+' of '+list.length+' prospects');
 for(const p of page){
  const row=el('div','sm-row'),intro=el('div','sm-business'),copy=el('div','sm-business-copy');intro.append(brand(p.platform),copy);
  copy.append(el('strong','',p.name||'@'+p.handle),el('small','',p.name?'@'+p.handle+' · '+p.category:p.category));
  const sel=el('select');sel.setAttribute('aria-label','Follow status for '+p.handle);for(const [value,label] of Object.entries(labels))sel.append(new Option(label,value));sel.value=p.status;sel.dataset.status=p.status;
  const notes=el('textarea');notes.value=p.notes||'';notes.rows=1;notes.maxLength=2000;notes.placeholder='Add a note…';notes.setAttribute('aria-label','Notes for '+p.handle);
  sel.onchange=async()=>{sel.disabled=true;try{await saveProspect(p,{status:sel.value});renderProspects()}catch(e){sel.value=p.status;sel.dataset.status=p.status;text('prospectNotice','Could not save: '+e.message)}finally{sel.disabled=false}};
  notes.onchange=async()=>{try{await saveProspect(p,{notes:notes.value});text('prospectNotice','Notes saved for @'+p.handle)}catch(e){text('prospectNotice','Could not save notes: '+e.message)}};
  const open=link(profileURL(p.platform,p.handle),'Open profile');open.append(glyph('arrow-up-right'));row.append(intro,sel,notes,open);out.append(row);
 }
 if(!visible.length)out.append(el('p','mk-empty','No prospects match the filters.'));
 const pager=$('prospectPager'), controls=el('div');pager.replaceChildren(el('span','',visible.length?'Showing '+(start+1)+'–'+Math.min(start+perPage,visible.length)+' of '+visible.length:'No results'),controls);
 const previous=button('Previous',()=>{state.prospectPage--;renderProspects()});previous.disabled=state.prospectPage===1;
 const next=button('Next',()=>{state.prospectPage++;renderProspects()});next.disabled=state.prospectPage>=maxPage;
 controls.append(previous,next);icons();
}
function active(){return state.accounts.find(a=>a.platform===state.platform)}
function validRun(n){return n===state.serial}
function request(action,extra={}){return api({action,platform:state.platform,...extra})}
function nextCursor(d){return typeof d?.pagination?.next_cursor==='string'?d.pagination.next_cursor:''}
function paginate(parent,cursor,next,onChange){
 const wrap=el('div','sm-pagination');if(cursor)wrap.append(button('First page',()=>onChange('')));if(next)wrap.append(button('Next page',()=>onChange(next)));if(wrap.childElementCount)parent.append(wrap)
}
function replyBox(parent,kind,extra,id,max){
 const form=el('form','sm-thread'),area=el('textarea');area.rows=3;area.required=true;area.maxLength=max;area.placeholder='Write a reply…';area.setAttribute('aria-label','Reply text');
 const b=el('button','sm-button sm-button-primary',kind==='send'?'Send message':'Post reply');b.type='submit';const notice=el('p','mk-message');notice.setAttribute('role','status');form.append(area,b,notice);
 const platform=state.platform;
 form.onsubmit=async ev=>{ev.preventDefault();const m=area.value.trim();if(!m)return;if(!confirm('Send this '+(kind==='send'?'message':'public reply')+' as Steady Hands on '+name[platform]+'?'))return;b.disabled=true;notice.textContent='Sending…';try{await api({action:kind,platform,...extra,confirm:id,message:m});area.value='';notice.textContent='Sent successfully. Refresh to see the updated conversation.'}catch(e){notice.textContent=e.message+' Check the native inbox before retrying.'}finally{b.disabled=false}};
 parent.append(form)
}
async function loadCommunity(){
 const n=++state.serial, out=$('communityRows');out.replaceChildren();text('communityNotice','Loading '+name[state.platform]+'…');
 if(!state.configured||!active()?.linked||active()?.reauth){text('communityNotice','Connect the selected account first, then refresh.');const card=el('div','sm-thread');card.append(el('strong','','Social account unavailable'),el('p','',state.configured?'Check the account connection with the provider.':'Activate the server connection above to use live social data.'),button(state.configured||!state.canWrite||state.readOnly?'Refresh connection':'Show setup',()=>{if(!state.configured&&state.canWrite&&!state.readOnly){$('socialSecret').hidden=false;$('socialSecret').scrollIntoView({block:'nearest',behavior:'smooth'})}else status().then(loadCommunity)}));out.append(card);return}
 try{
 if(state.readOnly&&['comments','inbox'].includes(state.tab)){
   text('communityNotice','Direct Meta connection is read-only. Reply to comments and messages in Meta Business Suite.');
   out.append(link('https://business.facebook.com/latest/inbox?business_id=1411939317716193&asset_id=1439095632612436','Open Meta Business Suite'));return;
 }
 if(state.tab==='posts'){
   if(state.readOnly&&active()?.readable===false){text('communityNotice','Meta verified this profile, but its post list is not currently available to the restricted credential.');const card=el('div','sm-thread');card.append(el('strong','','Profile linked · posts restricted'),el('p','','View available account counts in Analytics or manage content in Meta Business Suite.'),button('View analytics',()=>setTab('analytics',state.platform)),link('https://business.facebook.com/latest/posts?business_id=1411939317716193','Open Meta Business Suite'));out.append(card);return;}
   const d=await request('media',{cursor:state.mediaCursor});if(!validRun(n))return;
   text('communityNotice',d.rows.length+' posts on this page');
   for(const m of d.rows){const row=el('article','sm-thread');row.append(el('small','sm-subtle',date(m.timestamp||m.created_time)),el('p','',m.caption||m.message||m.text||'Media post'));
    try{const u=new URL(m.permalink||m.permalink_url||'');if(u.protocol==='https:'&&['www.instagram.com','instagram.com','www.facebook.com','facebook.com','fb.watch'].includes(u.hostname)&&!u.username&&!u.password)row.append(link(u.href,'Open post'))}catch{}
    out.append(row)}
   if(!d.rows.length)out.append(el('p','mk-empty','No posts returned by the account.'));
   paginate(out,state.mediaCursor,nextCursor(d),c=>{state.mediaCursor=c;loadCommunity()});return;
 }
 if(state.tab==='analytics'){
   const d=await request('analytics');if(!validRun(n))return;
   const names={followers:'Followers',reach:'Reach',views:'Views',impressions:'Impressions',profileViews:state.platform==='instagram'?'Accounts engaged':'Profile views',likes:'Likes',comments:'Comments',shares:'Shares',saves:'Saves',posts:'Posts',pageLikes:'Page likes'};
   const grid=el('div','sm-metrics');for(const [k,v] of Object.entries(d.metrics||{}))grid.append(metric(names[k]||k,Number(v).toLocaleString()));
   out.append(grid);text('communityNotice',grid.childElementCount?(d.snapshot?'Current account counts · Meta':'Provider-reported metrics'+(d.days?' · Last '+d.days+' days':' · Provider reporting period')):'No metrics available for this account.');
 }else if(state.tab==='inbox'){
   const d=await request('inbox',{cursor:state.cursor});if(!validRun(n))return;
   text('communityNotice',d.rows.length+' conversations on this page'+(d.skipped?' · '+d.skipped+' conversation(s) temporarily unavailable':'')+'. Text replies are available to the owner for verified recent inbound messages.');
   for(const c of d.rows){
     const thread=el('details','sm-thread'),p=arr(c.participants?.data),title=p.filter(v=>!v.is_me&&v.username!=='steadyhandsop'&&String(v.id)!=='1439095632612436').map(v=>v.name||v.username||'Participant').join(', ')||'Conversation';
     thread.append(el('summary','',title+' · '+date(c.updated_time)));
     for(const m of arr(c.messages?.data).slice().sort((a,b)=>Date.parse(a.created_time)-Date.parse(b.created_time))){const node=el('div','sm-message');node.append(el('strong','',m.from?.name||m.from?.username||(m.direction==='out'?'Steady Hands':'Participant')),el('time','',date(m.created_time)),el('p','',m.message||'[Attachment or non-text message]'));thread.append(node)}
     if(c.reply_allowed&&state.canWrite)replyBox(thread,'send',{conversation_id:String(c.id),cursor:state.cursor},String(c.id),2000);
     out.append(thread);
   }
   if(!d.rows.length)out.append(el('p','mk-empty','No conversations returned.'));
   paginate(out,state.cursor,nextCursor(d),c=>{state.cursor=c;loadCommunity()});
 }else{
   const d=await request('media',{cursor:state.mediaCursor});if(!validRun(n))return;state.mediaRows=d.rows;state.mediaNext=nextCursor(d);
   text('communityNotice',d.filtered?'Only posts identified as belonging to the selected Page are shown.':'Choose a post to view its comments.');
   if(!d.rows.length){out.append(el('p','mk-empty','No posts available for this account.'));return}
   const select=el('select','sm-post-select');select.setAttribute('aria-label','Choose post');
   for(const m of d.rows)select.append(new Option((m.caption||m.message||m.text||'Post').slice(0,110)+' · '+date(m.timestamp||m.created_time),String(m.id)));
   if(!d.rows.some(m=>String(m.id)===state.post))state.post=String(d.rows[0].id);select.value=state.post;
   const commentRows=el('div','sm-community');out.append(select);paginate(out,state.mediaCursor,state.mediaNext,c=>{state.mediaCursor=c;state.cursor='';state.post='';loadCommunity()});out.append(commentRows);
   const show=async()=>{const run=++state.serial;commentRows.replaceChildren(el('p','mk-empty','Loading comments…'));try{
      const result=await request('comments',{post_id:state.post,media_cursor:state.mediaCursor,cursor:state.cursor});if(!validRun(run))return;
      commentRows.replaceChildren();
      for(const c of result.rows){const node=el('div','sm-thread');node.append(el('strong','',c.user?.username||c.user?.name||c.from?.name||c.username||'Commenter'),el('small','sm-subtle',date(c.timestamp||c.created_time)),el('p','',c.text||c.message||'[No text]'));if(state.canWrite){const details=el('details');details.append(el('summary','','Reply'));replyBox(details,'reply',{post_id:state.post,comment_id:String(c.id),media_cursor:state.mediaCursor,cursor:state.cursor},String(c.id),1000);node.append(details)}commentRows.append(node)}
      if(!result.rows.length)commentRows.append(el('p','mk-empty','No comments returned for this post.'));
      paginate(commentRows,state.cursor,nextCursor(result),c=>{state.cursor=c;show()});
   }catch(e){if(validRun(run))commentRows.replaceChildren(el('p','mk-message',e.message))}};
   select.onchange=()=>{state.post=select.value;state.cursor='';show()};await show();
 }
 }catch(e){if(validRun(n)){out.replaceChildren();text('communityNotice',e.message+' Open the provider or Meta inbox to check permissions.');}}
}
function setTab(tab,platform=state.platform){
 state.serial++;state.tab=tab;state.platform=platform;state.mediaCursor='';state.cursor='';state.post='';
 for(const b of document.querySelectorAll('[data-social-tab]'))b.setAttribute('aria-pressed',String(b.dataset.socialTab===tab));
 $('socialProspects').hidden=tab!=='prospects';$('socialCommunity').hidden=tab==='prospects';for(const b of document.querySelectorAll('[data-community-network]'))b.setAttribute('aria-pressed',String(b.dataset.communityNetwork===platform));
 if(tab!=='prospects'){text('socialCommunityTitle',{posts:'Posts',comments:'Comments',inbox:'Inbox',analytics:'Analytics'}[tab]);text('socialCommunitySub',{posts:'View published business posts.',comments:'Read and reply to comments on your business posts.',inbox:'Read your latest conversations and respond to recent inbound messages.',analytics:'View available account metrics from the connected platform.'}[tab]);loadCommunity()}
}
function defaultAccountTab(platform){return state.readOnly?(state.accounts.find(a=>a.platform===platform)?.readable===false?'analytics':'posts'):'comments'}
function init(){
 for(const b of document.querySelectorAll('[data-social-tab]'))b.onclick=()=>setTab(b.dataset.socialTab);
 for(const b of document.querySelectorAll('[data-network]'))b.onclick=()=>setTab(defaultAccountTab(b.dataset.network),b.dataset.network);
 for(const id of ['prospectSearch','prospectFilter','prospectStatus','prospectCategoryFilter'])$(id).addEventListener(id==='prospectSearch'?'input':'change',()=>{state.prospectPage=1;renderProspects()});
 $('prospectClear').onclick=()=>{for(const id of ['prospectSearch','prospectFilter','prospectStatus','prospectCategoryFilter'])$(id).value='';state.prospectPage=1;renderProspects()};
 for(const b of document.querySelectorAll('[data-community-network]'))b.onclick=()=>setTab(state.tab,b.dataset.communityNetwork);
 $('socialReload').onclick=()=>setTab(state.tab,state.platform);
 $('socialConfigToggle').onclick=()=>{$('socialSecret').hidden=!$('socialSecret').hidden;if(!$('socialSecret').hidden)$('socialSecret').scrollIntoView({block:'nearest',behavior:'smooth'})};
 $('socialConfigClose').onclick=()=>{$('socialApiKey').value='';$('socialSecret').hidden=true};
 $('socialVerify').onclick=()=>status().then(()=>{if(state.tab!=='prospects')loadCommunity()});
 $('socialKeyForm').onsubmit=async ev=>{
  ev.preventDefault();if(!state.canWrite)return;
  const field=$('socialApiKey'),key=field.value.trim(),button=$('socialSaveKey'),note=$('socialKeyNotice');
  if(!key)return;
  button.disabled=true;note.dataset.state='';note.textContent='Verifying your accounts…';
  try{const d=await api({action:'configure',api_key:key});
   if(!d.configured)throw Error('Connection could not be verified.');
   field.value='';note.textContent='Connected securely.';await status();
   if(state.tab!=='prospects')await loadCommunity();
  }catch(e){field.value='';note.dataset.state='error';note.textContent=e.message}
  finally{button.disabled=false}
 };
 $('socialRefresh').onclick=async()=>{await status();if(state.tab==='prospects')await loadProspects();else await loadCommunity()};
 $('socialAddToggle').onclick=()=>{$('socialAdd').hidden=!$('socialAdd').hidden;if(!$('socialAdd').hidden)$('prospectHandle').focus()};
 $('socialAdd').onsubmit=async ev=>{ev.preventDefault();const b=ev.submitter;b.disabled=true;try{
 const platform=$('prospectNetwork').value,handle=handleFrom(platform,$('prospectHandle').value);
 const r=await db().from('admin_social_prospects').insert({platform,handle,name:$('prospectName').value.trim(),category:$('prospectCategory').value.trim()||'Other'}).select().single();if(r.error)throw r.error;
 state.prospects.unshift(r.data);state.prospectPage=1;ev.target.reset();$('socialAdd').hidden=true;renderProspects();text('prospectNotice','Saved @'+handle+'.');
 }catch(e){text('prospectNotice',e.code==='23505'?'This prospect is already saved.':e.message)}finally{b.disabled=false}};
 const applyHash=()=>{const hash=location.hash.slice(1);if(hash==='setup'){if(state.canWrite&&!state.readOnly){$('socialSecret').hidden=false;$('socialSecret').scrollIntoView({block:'nearest'})}}else if(['instagram','facebook'].includes(hash))setTab(defaultAccountTab(hash),hash);else if(['posts','comments','inbox','analytics','prospects'].includes(hash))setTab(hash);};loadProspects();status().then(()=>{applyHash();if(!location.hash&&state.tab!=='prospects')loadCommunity()});window.addEventListener('hashchange',applyHash);icons();
}
if(window.steadyHandsAdminSession)init();else window.addEventListener('steadyhands:admin-ready',init,{once:true});
})();

