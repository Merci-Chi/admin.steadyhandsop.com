/* Salesperson tools: uses existing admin data and explicit backend availability reporting. */
(()=>{
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $=id=>document.getElementById(id);
  const c=()=>window.steadyHandsCRMClient;
  async function invoke(action,body,output){
    output.textContent='Contacting account service…';
    const client=c();if(!client){output.textContent='Not connected to Supabase.';return;}
    try{
      const {data,error}=await client.functions.invoke('admin-salesperson-accounts',{body:{action,...body}});
      if(error){let detail='';try{const response=error.context;if(response && typeof response.json==='function'){const payload=await response.json();detail=payload?.error||payload?.message||'';}}catch{}throw new Error(detail||error.message||'Account service unavailable');}
      if(!data?.ok)throw new Error(data?.error||'Account service did not confirm success');
      output.textContent=data.message||'Request completed successfully.';
      if(data.temporary_password)output.textContent+=' Temporary password (copy now): '+data.temporary_password;
      if(action==='create'){document.getElementById('salespersonCreateForm')?.reset();window.dispatchEvent(new CustomEvent('steadyhands:associate-directory-refresh'));}
    }catch(err){output.textContent='NOT COMPLETED: '+(err.message||String(err))+'';}
  }
  function setupCreate(){
    const panel=$('salespersonCreatePanel');if(!panel)return;
    $('salespersonCreateToggle').onclick=()=>{panel.hidden=!panel.hidden;$('salespersonCreateToggle').setAttribute('aria-expanded',String(!panel.hidden));};
    $('salespersonCreateForm').onsubmit=async ev=>{
      ev.preventDefault();const out=$('salespersonCreateResult');const name=$('newSalespersonName').value.trim(), username=$('newSalespersonUsername').value.trim().toLowerCase(),password=$('newSalespersonPassword').value;
      if(!/^[a-z][a-z0-9._-]{2,40}$/.test(username)){out.textContent='Username must start with a letter and contain 3–41 allowed characters.';return;}
      if(!password){out.textContent='Enter a temporary password.';return;}
      await invoke('create',{display_name:name,email:username+'@steadyhandsop.com',temporary_password:password},out);
    };
  }
  setupCreate();
})();
