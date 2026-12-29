(()=>{'use strict';
const $=id=>document.getElementById(id);let busy=false;
const set=(id,text,kind='')=>{const el=$(id);el.textContent=text;el.dataset.state=kind};
async function refresh(){if(busy)return;busy=true;$('integrationRefresh').disabled=true;const db=window.steadyHandsCRMClient,user=window.steadyHandsAdminSession?.user;
 async function verify(id,fn){set(id,'Checking…');try{const [text,kind]=await fn();set(id,text,kind)}catch{set(id,'Unable to verify. Open the service for details.','warn')}}
 await Promise.all([
 verify('hubSquare',async()=>{const r=await db.from('payments').select('id',{count:'exact',head:true});if(r.error)throw r.error;return [r.count+' recorded payment'+(r.count===1?'':'s')+' · Merchant authorization requires an individual connection check.','']}),
 verify('hubDatabase',async()=>{const r=await db.from('team_permissions').select('active,role').eq('user_id',user.id).single();if(r.error||!r.data.active||r.data.role!=='ADMIN')throw Error('Access not verified');return ['Administrator access verified','good']}),
 verify('hubEmail',async()=>{const session=(await db.auth.getSession()).data.session;if(session?.user?.id!==user.id)throw Error('Session changed');const r=await db.functions.invoke('sh-email-control',{body:{action:'state',status:'attention',limit:1,automated:true},headers:{Authorization:'Bearer '+session.access_token}});if(r.error||!r.data?.isAdmin)throw Error('Email access unavailable');const m=r.data.mailboxes.filter(x=>x.active);const verified=m.filter(x=>x.connection_status==='imap_verified').length;return [m.length+' active mailbox'+(m.length===1?'':'es')+' · '+verified+' IMAP verified (SMTP delivery not assumed)','']}),
 verify('hubPolicies',async()=>{const r=await db.from('sh_policy_current').select('version_id',{count:'exact',head:true});if(r.error)throw r.error;return [r.count+' centrally published polic'+(r.count===1?'y':'ies')+' · Manage support and automation connections separately.','']})
 ]);busy=false;$('integrationRefresh').disabled=false;
}
function init(){$('integrationRefresh').onclick=refresh;void refresh()}
if(window.steadyHandsAdminSession)init();else window.addEventListener('steadyhands:admin-ready',init,{once:true});
})();
