(()=>{
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const endpoint='https://glonbvrcudwuzjundrii.supabase.co/functions/v1/admin-email-integrations';
const providerNames={google:'Gmail / Google Workspace',microsoft:'Outlook / Microsoft 365',custom:'SMTP / IMAP'};
let rows=[],loading=false,more=false,offset=0,ready=false;
const date=v=>{const d=new Date(v);return v&&!Number.isNaN(d.getTime())?d.toLocaleString():'—'};
async function call(action='list',start=offset,extra={}){
 const {data:{session}}=await window.steadyHandsCRMClient.auth.getSession();
 if(!session)throw Error('Sign in again.');
 const res=await fetch(endpoint,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',apikey:'sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action,offset:start,...extra})});
 const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(res.status===404?'Admin email function is not deployed yet.':data.error||'Email integration service unavailable.');
 if(action==='agreements'&&data.action!==action)throw Error('Update the admin function to view agreement history.');
 if(action==='details'){if(data.action!=='details'||!data.connection)throw Error('Deploy the updated admin-email-integrations function to see saved permissions and configuration status.');return data;}
 if(!Array.isArray(data.rows))throw Error('Invalid response from email integration service.');
 return data;
}
function render(){
 const q=$('#emailSearch').value.trim().toLowerCase(),provider=$('#emailProvider').value;
 const list=rows.filter(r=>(!provider||r.provider===provider)&&[r.profile_name,r.email,r.project_id,providerNames[r.provider]].some(v=>String(v||'').toLowerCase().includes(q)));
 $('#emailList').innerHTML=list.map(r=>'<tr class="merchant-clickable-row" data-email-project="'+esc(r.project_id)+'" data-email-provider="'+esc(r.provider)+'"><td><strong>'+esc(r.profile_name||'Business profile')+'</strong><small>'+esc(r.project_id)+'</small></td><td><span class="email-admin-provider"><i data-lucide="mail" aria-hidden="true"></i>'+esc(providerNames[r.provider]||r.provider)+'</span></td><td class="email-admin-address">'+esc(r.email)+'</td><td><span class="email-admin-state">Authorization saved</span></td><td>'+esc(date(r.connected_at))+'</td><td><button class="client-btn secondary" type="button" data-email-manage>Manage</button></td></tr>').join('')||'<tr><td colspan="6">'+(ready?'No matching email connections.':'No connection data available.')+'</td></tr>';
 $('#emailCount').textContent=list.length+' of '+rows.length+' loaded connections';
 $('#emailMore').hidden=!more;
 window.lucide?.createIcons?.();
}
async function load(reset=true){
 if(loading)return;
 loading=true;$('#emailRefresh').disabled=true;$('#emailMore').disabled=true;$('#emailNotice').textContent='Loading email integrations…';
 if(reset){offset=0;rows=[];more=false;ready=false;render();}
 try{
 const data=await call();rows=[...rows,...data.rows];offset=rows.length;more=data.more===true;ready=true;$('#emailNotice').textContent='Mailbox authorizations saved through the Client Portal.';render();
 }catch(e){$('#emailNotice').textContent=e.message;render();}
 finally{loading=false;$('#emailRefresh').disabled=false;$('#emailMore').disabled=false;}
}
$('#emailRefresh').onclick=()=>load();$('#emailMore').onclick=()=>load(false);$('#emailSearch').oninput=render;$('#emailProvider').onchange=render;


const keyNames={
 google:['EMAIL_GOOGLE_CLIENT_ID','EMAIL_GOOGLE_CLIENT_SECRET','EMAIL_CONNECTION_KEY'],
 microsoft:['EMAIL_MICROSOFT_CLIENT_ID','EMAIL_MICROSOFT_CLIENT_SECRET','EMAIL_CONNECTION_KEY'],
 custom:['EMAIL_RELAY_URL','EMAIL_RELAY_SECRET','EMAIL_ALLOWED_MAIL_HOSTS','EMAIL_CONNECTION_KEY']
};
const keyHelp={
 EMAIL_GOOGLE_CLIENT_ID:'Google OAuth web application client ID',
 EMAIL_GOOGLE_CLIENT_SECRET:'Google OAuth client secret',
 EMAIL_MICROSOFT_CLIENT_ID:'Microsoft application client ID',
 EMAIL_MICROSOFT_CLIENT_SECRET:'Microsoft OAuth client secret',
 EMAIL_CONNECTION_KEY:'Existing AES encryption key — do not rotate without migrating connections',
 EMAIL_RELAY_URL:'Secure SMTP/IMAP relay address',
 EMAIL_RELAY_SECRET:'Private relay authentication secret',
 EMAIL_ALLOWED_MAIL_HOSTS:'Approved SMTP and IMAP hostnames'
};
// Tolerate an older cached HTML shell during rollout.
let dialog=$('#emailDetail');
if(!dialog){
 dialog=document.createElement('dialog');dialog.id='emailDetail';dialog.className='admin-merchant-dialog';dialog.setAttribute('aria-labelledby','emailTitle');
 dialog.innerHTML='<div class="merchant-dialog-pad"><header><div><span class="admin-kicker">EMAIL INTEGRATION</span><h2 id="emailTitle">Mailbox details</h2></div><button id="emailClose" class="client-btn secondary" type="button" aria-label="Close">×</button></header><div id="emailDetailBody" aria-live="polite"></div></div>';
 document.body.append(dialog);
}
const headingRow=$('#emailList')?.closest('table')?.tHead?.rows[0];
if(headingRow&&headingRow.cells.length===5){const th=document.createElement('th');th.textContent='Actions';headingRow.append(th);}
const detailBody=$('#emailDetailBody');
let detailGeneration=0,selectedEmail=null;
const fact=(label,value,copy=false)=>'<dt>'+esc(label)+'</dt><dd>'+esc(value??'—')+(copy&&value?' <button class="client-btn secondary" type="button" data-email-copy="'+esc(value)+'">Copy</button>':'')+'</dd>';
const pill=(label,tone='unknown')=>'<span class="merchant-scope-pill '+tone+'">'+esc(label)+'</span>';
function renderEmailDetails(row,data,error){
 const c=data?.connection||row,provider=c.provider,oauth=provider==='google'||provider==='microsoft';
 const keys=data?.keys||(keyNames[provider]||[]).map(name=>({name,configured:null}));
 const permissionRows=(data?.permissions||[]).map(p=>'<li><div><strong>'+esc(p.label)+'</strong><small>'+esc(p.scope)+'</small></div>'+pill(p.status==='saved'?'Recorded':p.status==='not-recorded'?'Not recorded':'Not verified',p.status==='saved'?'granted':p.status==='not-recorded'?'attention':'unknown')+'</li>').join('');
 const saved=!!data?.metadataReadable;
 const configRows=keys.map(k=>'<li><div><strong>'+esc(k.name)+'</strong><small>'+esc(keyHelp[k.name]||'Server-side configuration')+'</small><button class="client-btn secondary email-copy-key" type="button" data-email-copy="'+esc(k.name)+'">Copy name</button></div>'+pill(k.configured===true?'Configured':k.configured===false?'Missing':'Not checked',k.configured===true?'granted':k.configured===false?'attention':'unknown')+'</li>').join('');
 const tokenExpiry=data?.tokenExpiry;
 const expired=tokenExpiry&&Date.parse(tokenExpiry)<=Date.now();
 detailBody.innerHTML=(error?'<p role="status" class="merchant-admin-note">'+esc(error)+'</p>':'')+
 '<section class="merchant-permissions"><div class="merchant-permissions-heading"><div><h3>Email authorization</h3>'+pill('Authorization saved','granted')+'</div><button type="button" class="client-btn secondary" data-email-reload>Refresh details</button></div>'+
 '<p class="merchant-permission-message">Saved authorization is not a live mailbox health check. No email is sent by viewing these details.</p>'+
 (oauth?'<p>Permissions below come from the stored OAuth response, not a new provider check.</p>'+(permissionRows?'<ul class="merchant-permission-list">'+permissionRows+'</ul>':'<p>Saved permissions are not available yet.</p>')+
 '<dl class="merchant-admin-facts">'+fact('Stored access token expires',tokenExpiry?date(tokenExpiry)+(expired?' (past; refresh may be needed)':''):null)+fact('Refresh token saved',data?.refreshTokenSaved===true?'Yes':data?.refreshTokenSaved===false?'No':'Not verified')+'</dl>':
 '<p>SMTP/IMAP settings are stored encrypted. Server logins are not re-tested here.</p>')+'</section>'+
 '<section><h3>Connection details</h3><dl class="merchant-admin-facts">'+fact('Business profile',c.profile_name)+fact('Project ID',c.project_id,true)+fact('Portal user ID',c.user_id,true)+fact('Provider',providerNames[provider]||provider)+fact('Connected mailbox',c.email,true)+fact('Connected',date(c.connected_at))+fact('Credential metadata',saved?'Readable on server':data?'Unavailable':'Not checked')+'</dl></section>'+
 (data?.mailSettings?'<section><h3>Mail server settings</h3><dl class="merchant-admin-facts">'+fact('SMTP host',data.mailSettings.smtpHost,true)+fact('SMTP port',data.mailSettings.smtpPort,true)+fact('IMAP host',data.mailSettings.imapHost,true)+fact('IMAP port',data.mailSettings.imapPort,true)+'</dl></section>':'')+
 '<section><h3>Keys &amp; server configuration</h3><p>Use these existing project secrets to access the connected mailbox from a server-side integration. Configured means present in the function environment, not verified with the provider.</p>'+
 (data?.clientId||data?.callback?'<dl class="merchant-admin-facts">'+(data.clientId?fact('OAuth client ID',data.clientId,true):'')+(data.callback?fact('OAuth callback',data.callback,true):'')+'</dl>':'')+
 '<ul class="merchant-permission-list">'+configRows+'</ul><a class="client-btn secondary" href="https://supabase.com/dashboard/project/glonbvrcudwuzjundrii/functions/secrets" target="_blank" rel="noopener noreferrer">Open Supabase secrets</a><p>Client secrets, encryption keys, access tokens, refresh tokens and mailbox passwords never appear in this popup. Reuse the stored connection on the server rather than placing credentials in website code. Sending/automatic replies require a separate send workflow.</p></section>';
}
async function openEmail(project,provider){
 const row=rows.find(r=>r.project_id===project&&r.provider===provider);
 if(!row)return;
 selectedEmail={project,provider};const g=++detailGeneration;
 $('#emailTitle').textContent=row.profile_name||'Business profile';
 renderEmailDetails(row,null,'Loading saved connection details…');
 if(!dialog.open)dialog.showModal();
 try{const data=await call('details',0,{projectId:project,provider});if(g!==detailGeneration||!dialog.open)return;renderEmailDetails(row,data,null);}
 catch(e){if(g===detailGeneration&&dialog.open)renderEmailDetails(row,null,e.message);}
}
$('#emailList').addEventListener('click',e=>{const row=e.target.closest('[data-email-project]');if(row)openEmail(row.dataset.emailProject,row.dataset.emailProvider);});
$('#emailClose').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{++detailGeneration;selectedEmail=null;detailBody.replaceChildren();});
dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
detailBody.addEventListener('click',async e=>{
 const refresh=e.target.closest('[data-email-reload]');
 if(refresh&&selectedEmail){openEmail(selectedEmail.project,selectedEmail.provider);return;}
 const b=e.target.closest('[data-email-copy]');if(!b)return;
 try{await navigator.clipboard.writeText(b.dataset.emailCopy);b.textContent='Copied';}catch{b.textContent='Copy unavailable';}
});

const choices={gmail:'Gmail',workspace:'Google Workspace',microsoft:'Outlook / Microsoft 365',custom:'SMTP / IMAP',square:'Square'};
let historyOffset=0,historyBusy=false;
function historyRow(r){
  const notice=r.disclosure||{};
  const state=r.disconnected_at?'Disconnected':r.connected_at?'Connected':'Accepted only';
  const statements=[...(notice.permissions||[]),notice.limit,notice.terms,notice.privacy,notice.authority,notice.payments].filter(Boolean);
  const docs=Object.values(notice.documents||{}).map(doc=>{
    const url=new URL(doc.url);
    if(url.origin!=='https://steadyhandsop.com'||!url.pathname.startsWith('/legal/'))return '';
    return '<p><a target="_blank" rel="noopener" href="'+esc(url.href)+'">'+esc(url.pathname.split('/').pop())+'</a></p>';
  }).join('');
  return '<tr><td><strong>'+esc(r.profile_name)+'</strong><small>'+esc(r.project_id)+'</small></td>'+
    '<td>'+esc(choices[r.choice]||r.choice)+'</td><td>'+esc(date(r.accepted_at))+'</td>'+
    '<td>'+state+(r.connected_at?'<small>Connected '+esc(date(r.connected_at))+'</small>':'')+
    (r.disconnected_at?'<small>Disconnected '+esc(date(r.disconnected_at))+'</small>':'')+'</td>'+
    '<td><details><summary>Version '+esc(r.version)+'</summary><p>User ID '+esc(r.user_id)+'</p>'+
    '<p>'+esc(notice.scopes)+'</p><ul>'+statements.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul>'+docs+'</details></td></tr>';
}
async function historyPage(reset=true){
  if(historyBusy)return;
  historyBusy=true;
  const status=$('#historyNotice'),list=$('#historyList'),more=$('#historyMore');
  $('#historyRefresh').disabled=more.disabled=true;
  if(reset){list.replaceChildren();historyOffset=0;more.hidden=true;}
  status.textContent='Loading agreements…';
  try{
    const data=await call('agreements',historyOffset);
    list.insertAdjacentHTML('beforeend',data.rows.map(historyRow).join(''));
    historyOffset+=data.rows.length;
    more.hidden=!data.more;
    status.textContent=historyOffset?historyOffset+' agreements loaded. Times are local to this browser.':'No agreements recorded yet.';
  }catch(e){status.textContent=e.message;}
  finally{historyBusy=false;$('#historyRefresh').disabled=more.disabled=false;}
}
$('#historyRefresh').onclick=()=>historyPage();
$('#historyMore').onclick=()=>historyPage(false);
if(window.steadyHandsAdminSession)historyPage();else window.addEventListener('steadyhands:admin-ready',()=>historyPage(),{once:true});
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',()=>load(),{once:true});
})();