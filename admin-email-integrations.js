(()=>{
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const endpoint='https://glonbvrcudwuzjundrii.supabase.co/functions/v1/admin-email-integrations';
const providerNames={google:'Gmail / Google Workspace',microsoft:'Outlook / Microsoft 365',custom:'SMTP / IMAP'};
let rows=[],loading=false,more=false,offset=0,ready=false;
const date=v=>{const d=new Date(v);return v&&!Number.isNaN(d.getTime())?d.toLocaleString():'—'};
async function call(){
 const {data:{session}}=await window.steadyHandsCRMClient.auth.getSession();
 if(!session)throw Error('Sign in again.');
 const res=await fetch(endpoint,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',apikey:'sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr',Authorization:'Bearer '+session.access_token},body:JSON.stringify({offset})});
 const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(res.status===404?'Admin email function is not deployed yet.':data.error||'Email integration service unavailable.');
 if(!Array.isArray(data.rows))throw Error('Invalid response from email integration service.');
 return data;
}
function render(){
 const q=$('#emailSearch').value.trim().toLowerCase(),provider=$('#emailProvider').value;
 const list=rows.filter(r=>(!provider||r.provider===provider)&&[r.profile_name,r.email,r.project_id,providerNames[r.provider]].some(v=>String(v||'').toLowerCase().includes(q)));
 $('#emailList').innerHTML=list.map(r=>'<tr><td><strong>'+esc(r.profile_name||'Business profile')+'</strong><small>'+esc(r.project_id)+'</small></td><td><span class="email-admin-provider"><i data-lucide="mail" aria-hidden="true"></i>'+esc(providerNames[r.provider]||r.provider)+'</span></td><td class="email-admin-address">'+esc(r.email)+'</td><td><span class="email-admin-state">Authorization saved</span></td><td>'+esc(date(r.connected_at))+'</td></tr>').join('')||'<tr><td colspan="5">'+(ready?'No matching email connections.':'No connection data available.')+'</td></tr>';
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
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',()=>load(),{once:true});
})();