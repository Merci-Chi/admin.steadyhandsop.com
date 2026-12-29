(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const table='sh_email_support_tickets', PAGE_SIZE=25;
  const labels={all:'All tickets',open:'Open',in_progress:'In progress',resolved:'Resolved'};
  const problems={
    mailbox_auth:['Mailbox sign-in failed','The provider could not authenticate the mailbox. Check its server credentials and provisioning.'],
    mailbox_setup:['Mailbox not configured','Verify the mailbox is provisioned and the server-only settings are configured.'],
    mail_timeout:['Mail server timed out','Retry after checking the provider connection.'],
    mail_connection:['Mail server connection failed','Check connectivity and TLS configuration.'],
    mail_busy:['Mail server temporarily busy','Wait before retrying the provider operation.'],
    invalid_recipient:['Invalid recipient','The outgoing address was invalid. Check it before retrying.'],
    recipient_rejected:['Recipient rejected','The provider refused a recipient. Verify the address with the user.'],
    sender_rejected:['Sender rejected','Verify the sending mailbox configuration.'],
    message_rejected:['Message rejected','The provider refused the email. Review the provider status before retrying.'],
    attachment_too_large:['Attachment size limit','Check the attachment size and mailbox storage.'],
    attachment_missing:['Attachment missing','The attachment was not found or could not be restored.'],
    message_missing:['Email unavailable from provider','A saved copy may still be visible. Refresh the mailbox and confirm the message still exists in its server folder.'],
    backup_unavailable:['Backup not confirmed','Check the saved draft or send receipt before making another attempt.'],
    invalid_request:['Invalid mail request','Refresh the application and try the action again.'],
    delivery_unknown:['Delivery not confirmed','Check Sent on the provider before retrying. Do not send a duplicate.'],
    mail_unknown:['Mail service error','Investigate the affected operation using the support code.']
  };
  const operationNames={get:'Open email',get_attachment:'Open attachment',list:'List mail',send:'Send email',send_status:'Check delivery',all_inboxes:'All inboxes',all_counts:'Unread counts',connection_test:'Test connection',sync_draft:'Sync draft',sync_sent:'Sync sent copy'};
  let status='all',page=0,code='',current=null,busy=false,dirty=false,generation=0,started=false;
  const db=()=>window.steadyHandsCRMClient;
  const ready=()=>!!window.steadyHandsAdminSession&&!!db();
  const fmt=value=>value?new Date(value).toLocaleString():'—';
  const problem=row=>problems[row.error_code]||problems.mail_unknown;
  function parseCode(value){
    let v=String(value||'').trim().replace(/^support code\s*:\s*/i,'').replace(/\.$/,'').toUpperCase();
    if(!v)return '';
    if(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(v))return v;
    if(/^[0-9A-F]{1,8}$/.test(v))return v;
    throw new Error('Enter a support code (up to 8 hexadecimal characters) or the full reference.');
  }
  function feedback(el,message,error=false){el.textContent=message;el.dataset.error=String(error)}
  function buttonText(tag,css,text){const n=document.createElement(tag);n.className=css;n.textContent=text;return n}
  async function updateCounts(){
    await Promise.all(Object.keys(labels).map(async s=>{
      try{
        let q=db().from(table).select('id',{head:true,count:'exact'});
        if(s!=='all')q=q.eq('status',s);
        const result=await q;if(result.error)throw result.error;
        $('count-'+s).textContent=String(result.count??0);
      }catch{$('count-'+s).textContent='—'}
    }));
  }
  function closeDetail(force=false){
    if(dirty&&!force&&!window.confirm('Discard unsaved ticket changes?'))return false;
    current=null;dirty=false;$('support-detail').hidden=true;
    document.querySelectorAll('.support-ticket').forEach(n=>n.removeAttribute('aria-current'));
    return true;
  }
  function show(row){
    if(current?.id!==row.id&&!closeDetail())return;
    current=row;dirty=false;
    $('support-detail').hidden=false;
    $('detail-code').textContent=row.support_code;
    $('detail-title').textContent=problem(row)[0];
    $('detail-explain').textContent=problem(row)[1];
    $('detail-fields').replaceChildren();
    for(const [label,value] of [
      ['Source',row.source==='reported'?'Reported issue':'Email server'],
      ['Mailbox',row.mailbox_email||'Not identified'],
      ['Operation',operationNames[row.operation]||row.operation.replaceAll('_',' ')],
      ['Error',row.error_code],
      ['Provider status',row.smtp_status||'—'],
      ['Stage',row.stage||'—'],
      ['Reference',row.reference||'Full server reference not available'],
      ['Created',fmt(row.created_at)],
      ['Updated',fmt(row.updated_at)],
      ['Resolved',fmt(row.resolved_at)]
    ]){
      const d=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=label;dd.textContent=String(value);d.append(dt,dd);$('detail-fields').append(d);
    }
    $('edit-status').value=row.status;$('edit-priority').value=row.priority;$('edit-note').value=row.admin_note||'';
    feedback($('support-save-result'),'');
    document.querySelectorAll('.support-ticket').forEach(n=>n.setAttribute('aria-current',String(n.dataset.id===row.id)));
    if(window.matchMedia('(max-width:900px)').matches)$('support-detail').scrollIntoView({behavior:'smooth',block:'start'});
  }
  function render(rows){
    const list=$('support-list');list.replaceChildren();
    if(!rows.length){list.append(buttonText('div','support-empty','No matching support tickets.'));return;}
    for(const row of rows){
      const item=document.createElement('button');item.type='button';item.className='support-ticket';item.dataset.id=row.id;
      const top=document.createElement('div');top.className='support-ticket-top';
      top.append(buttonText('span','support-code',row.support_code),buttonText('span','support-label '+(labels[row.status]?row.status:''),labels[row.status]||row.status));
      item.append(top,buttonText('span','support-title',problem(row)[0]),buttonText('span','support-meta',[row.mailbox_email||'Email service',row.priority+' priority',fmt(row.created_at)].join(' · ')));
      item.setAttribute('aria-current',String(current?.id===row.id));item.addEventListener('click',()=>show(row));list.append(item);
    }
  }
  async function load({counts=true,selectCode=false}={}){
    if(!ready())return;
    const seq=++generation;
    feedback($('support-feedback'),'Loading tickets…');
    try{
      let q=db().from(table).select('*',{count:'exact'}).order('created_at',{ascending:false}).order('id',{ascending:false});
      if(status!=='all')q=q.eq('status',status);
      if(code.length===36)q=q.eq('reference',code.toLowerCase());
      else if(code)q=q.ilike('support_code',code+'%');
      const result=await q.range(page*PAGE_SIZE,(page+1)*PAGE_SIZE-1);
      if(seq!==generation)return;
      if(result.error)throw result.error;
      const rows=result.data||[],total=result.count??rows.length;
      render(rows);
      $('support-prev').disabled=page===0;$('support-next').disabled=(page+1)*PAGE_SIZE>=total;
      $('support-page').textContent='Page '+(page+1);
      feedback($('support-feedback'),total+' '+(total===1?'ticket':'tickets')+(code?' matching '+code:''));
      if(selectCode&&rows.length===1&&!dirty)show(rows[0]);
      if(counts)void updateCounts();
    }catch{
      if(seq!==generation)return;
      feedback($('support-feedback'),'Unable to load support tickets. Refresh or check administrator access.',true);
      $('support-next').disabled=true;
    }
  }
  $('support-search-form').addEventListener('submit',event=>{
    event.preventDefault();
    let next;try{next=parseCode($('support-search').value)}catch(error){feedback($('support-feedback'),error.message,true);return}
    if(!closeDetail())return;
    code=next;page=0;void load({selectCode:true});
  });
  document.querySelectorAll('.support-stat').forEach(button=>button.addEventListener('click',()=>{
    if(!closeDetail())return;
    status=button.dataset.status;page=0;
    document.querySelectorAll('.support-stat').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button))});
    void load();
  }));
  $('support-refresh').addEventListener('click',()=>load());
  $('support-prev').addEventListener('click',()=>{if(page>0&&closeDetail()){page--;void load()}});
  $('support-next').addEventListener('click',()=>{if(closeDetail()){page++;void load()}});
  $('detail-close').addEventListener('click',()=>closeDetail());
  $('support-edit').addEventListener('input',()=>{dirty=true});
  $('support-edit').addEventListener('submit',async event=>{
    event.preventDefault();
    if(!ready()||!current||busy)return;
    const id=current.id;busy=true;$('support-save').disabled=true;
    feedback($('support-save-result'),'Saving…');
    try{
      const {data,error}=await db().from(table).update({
        status:$('edit-status').value,priority:$('edit-priority').value,admin_note:$('edit-note').value
      }).eq('id',id).eq('updated_at',current.updated_at).select('*').maybeSingle();
      if(error||!data)throw new Error('Not saved');
      dirty=false;show(data);feedback($('support-save-result'),'Saved.');void load();
    }catch{feedback($('support-save-result'),'Could not save. The ticket may have changed; refresh before retrying.',true)}
    finally{busy=false;$('support-save').disabled=false}
  });
  function start(){
    if(started||!ready())return;started=true;
    try{code=parseCode(new URLSearchParams(location.search).get('code'));$('support-search').value=code}catch{}
    void load({selectCode:!!code});
    setInterval(()=>{if(!document.hidden&&!dirty&&!busy)void load()},45000);
  }
  if(ready())start();else window.addEventListener('steadyhands:admin-ready',start,{once:true});
})();
