/* Access grants are separate from client contact addresses and portal connections. */
(() => {
  'use strict';
  const root=document.querySelector('#mailboxAccess');
  if(!root)return;
  const esc=value=>String(value??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
  const icon=name=>'<i data-lucide="'+name+'" aria-hidden="true"></i>';
  const refreshIcons=()=>window.lucide?.createIcons({root});
  function start(){
    root.classList.add('sh-communications');
    root.innerHTML=`<section class="sc-panel"><div class="sc-head"><h2>Mailbox access</h2><div class="sc-line"><button type="button" data-reload>${icon('refresh-cw')} Refresh</button><button type="button" data-new disabled>${icon('user-plus')} Add company login</button></div></div>
    <div class="sc-pad sc-stack"><p class="sc-help">Assign multiple mailboxes to a team login. A contact email on a client profile never grants mailbox access.</p>
    <label class="sc-search">${icon('search')}<input type="search" placeholder="Search team or mailbox" aria-label="Search mailbox access"></label>
    <div data-result role="status"></div></div><div data-people></div></section>
    <dialog aria-labelledby="accessHeading"><form class="sc-stack sc-pad" autocomplete="off"><h2 id="accessHeading"></h2>
    <div data-fields class="sc-stack"></div><div data-boxes class="sc-stack"></div>
    <div data-alert role="alert" class="sc-danger"></div><div class="sc-line"><button type="button" data-close>${icon('x')} Cancel</button><button class="sc-primary" type="submit">${icon('save')} Save access</button></div></form></dialog>`;
    const get=s=>root.querySelector(s),dialog=get('dialog'),form=get('form'),search=get('input[type=search]'),result=get('[data-result]');
    let people=[],boxes=[],editing=null,ready=false;
    async function call(operation,data={}){
      const {data:out,error}=await window.steadyHandsCRMClient.functions.invoke('sh-email-control',{body:{action:'mailbox_access',operation,...data}});
      if(error){let reason;try{reason=(await error.context.json()).error}catch{}throw Error(reason||error.message)}
      if(!out||out.error)throw Error(out?.error||'Unable to load email access.');
      return out;
    }
    function render(){
      const q=search.value.trim().toLowerCase();
      get('[data-people]').innerHTML=people.map((p,i)=>{
        const addresses=p.mailboxes||[];
        if(![p.display_name,p.email,...addresses].join(' ').toLowerCase().includes(q))return '';
        const admin=p.role==='admin';
        return `<div class="sc-row"><span class="sc-symbol">${icon(admin?'shield-check':'user-round')}</span><div class="sc-grow"><strong>${esc(p.display_name||p.email)}</strong><small>${esc(p.email)}</small></div>
        <div class="sc-grow">${admin?'Administrator · All mailboxes':addresses.map(a=>'<small>'+esc(a)+'</small>').join('')||'<small>No mailboxes assigned</small>'}</div>
        ${admin?'':`<button type="button" data-user="${i}">${icon('key-round')}${p.eligible?'Grant access':'Manage access'}</button>`}</div>`;
      }).join('')||'<p class="sc-pad">No matching team members.</p>';
      refreshIcons();
    }
    async function reload(){
      ready=false;get('[data-new]').disabled=true;get('[data-reload]').disabled=true;get('[data-people]').replaceChildren();result.textContent='Loading access…';
      try{
        const info=await call('list');
        people=[...(info.users||[]),...(info.eligible||[]).map(p=>({...p,eligible:true}))];boxes=(info.mailboxes||[]).filter(b=>!b.pending);
        result.textContent=boxes.length+' active mailboxes · '+people.length+' team logins';
        ready=true;get('[data-new]').disabled=false;render();
      }catch(e){result.textContent=e.message}finally{get('[data-reload]').disabled=false}
    }
    function open(person){
      if(!ready||person?.role==='admin')return;
      editing=person;get('[data-alert]').textContent='';
      get('#accessHeading').textContent=person?'Access for '+person.email:'Add company login';
      get('[data-fields]').innerHTML=person?'':`<label class="sc-label">Name<input name="display_name" required maxlength="100"></label>
        <label class="sc-label">Company email<input type="email" name="email" placeholder="name@steadyhandsop.com" required autocomplete="off"></label>
        <label class="sc-label">Temporary password<input type="password" name="password" minlength="12" autocomplete="new-password" required></label>
        <p class="sc-help">This creates a Steady Hands login. Create the actual inbox with the email provider separately.</p>`;
      get('[data-boxes]').innerHTML='<strong>Mailboxes</strong>'+boxes.filter(b=>person?.can_add!==false||person.mailboxes?.includes(b.email)).map(b=>`<label class="sc-line"><input type="checkbox" value="${esc(b.email)}" name="mailboxes" ${person?.mailboxes?.includes(b.email)?'checked':''}> ${esc(b.email)}</label>`).join('');
      const checks=[...form.querySelectorAll('[type=checkbox]')],selection=window.SHSelection.create(new Set(checks.filter(x=>x.checked).map(x=>x.value)));
      checks.forEach(x=>x.onclick=e=>{selection.click(x.value,checks.map(c=>c.value),e);checks.forEach(c=>{c.checked=selection.selected.has(c.value)})});
      refreshIcons();dialog.showModal();
    }
    get('[data-people]').onclick=e=>{const btn=e.target.closest('[data-user]');if(btn)open(people[btn.dataset.user])};
    get('[data-new]').onclick=()=>open(null);get('[data-close]').onclick=()=>dialog.close();
    get('[data-reload]').onclick=reload;search.oninput=()=>{if(ready)render()};
    dialog.onclose=()=>{get('[data-fields]').replaceChildren();get('[data-boxes]').replaceChildren()};
    form.onsubmit=async event=>{
      event.preventDefault();
      const data=new FormData(form),mailboxes=data.getAll('mailboxes'),operation=!editing?'create_user':editing.eligible?'grant_access':'set_permissions';
      const body=editing?{user_id:editing.id||editing.user_id}:{email:data.get('email').trim(),display_name:data.get('display_name').trim(),password:data.get('password')};
      const msg=get('[data-alert]');
      if(!mailboxes.length&&operation!=='set_permissions'){msg.textContent='Choose at least one active mailbox.';return}
      if(!editing&&!/^[^@\s]+@steadyhandsop\.com$/i.test(body.email)){msg.textContent='Use a Steady Hands company address.';return}
      if(!confirm((mailboxes.length?'Allow access to '+mailboxes.join(', ')+' for ':'Remove all mailbox access for ')+(editing?.email||body.email)+'?'))return;
      const send=get('button[type=submit]');send.disabled=true;msg.textContent='';
      try{await call(operation,{...body,mailboxes});dialog.close();await reload()}
      catch(e){msg.textContent=e.message}finally{send.disabled=false}
    };
    refreshIcons();reload();
  }
  if(window.steadyHandsAdminSession)start();else window.addEventListener('steadyhands:admin-ready',start,{once:true});
})();
