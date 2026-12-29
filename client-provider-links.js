(() => {
  const esc = value => String(value ?? '').replace(/[<>&"']/g, ch => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[ch]));
  const icon = name => '<i aria-hidden="true" data-lucide="'+name+'"></i>';
  let generation = 0;
  window.addEventListener('sh:client-profile', ({detail}) => {
    const gen=++generation, root=document.getElementById('clientLinkedProviders');
    if (!root || detail.tab!=='integrations'||root.dataset.clientId!==String(detail.clientId))return;
    let list=[], busy=false, expanded=false;
    root.innerHTML='<div class="sh-connections"><div class="sh-connection-head"><h3>'+icon('cable')+' Connected accounts</h3><button type="button" class="client-btn secondary" data-expand aria-expanded="false">'+icon('link-2')+' Link account</button></div><p>Group Square merchants and sending accounts from authorized portal projects. Linking never changes sign-in, payment routing or who can send email.</p><div data-linked></div><div data-picker hidden><label>Find a connected account<input type="search" placeholder="Project, merchant ID or email"></label><div data-options></div></div><p data-status role="status"></p><button type="button" data-refresh class="client-btn secondary">'+icon('refresh-cw')+' Refresh</button> <a class="client-btn secondary" href="merchant-integrations.html">'+icon('external-link')+' Manage authorizations</a></div>';
    const get=s=>root.querySelector(s), status=get('[data-status]'), search=get('input');
    function render(){
      const q=search.value.trim().toLowerCase();
      for(const linked of [true,false]){
        const rows=list.map((r,i)=>({...r,i})).filter(r=>r.linked===linked&&(linked||[r.name,r.account,r.kind,r.provider].join(' ').toLowerCase().includes(q)));
        rows.sort((a,b)=>Number(b.match)-Number(a.match));
        get(linked?'[data-linked]':'[data-options]').innerHTML=rows.map(r=>{
          const info=[r.provider,r.environment,r.name,r.match?'Matching portal user':'',r.disconnected?'Disconnected':r.expiry&&Date.parse(r.expiry)<Date.now()?'Check authorization':''].filter(Boolean).join(' · ');
          return '<div class="sh-connection-row">'+icon(r.kind==='square'?'credit-card':'mail')+'<div><strong>'+esc(r.account)+'</strong><small>'+esc(info)+'</small></div><button type="button" class="client-btn secondary" data-account="'+r.i+'">'+icon(linked?'unlink':'link-2')+(linked?' Unlink':' Link')+'</button></div>';
        }).join('') || '<p>'+(linked?'No accounts linked to this profile yet.':q?'No matching accounts.':'No unlinked authorizations available. Connect an account through its portal project first.')+'</p>';
      }
      window.lucide?.createIcons({root});
    }
    async function update(action='list',row){
      if(busy)return;
      if(row&&!confirm((action==='link'?'Link '+row.account+' from '+row.name+' to this client?':'Remove '+row.account+' from this profile? Its provider authorization will stay active.')))return;
      busy=true;status.textContent='Checking connections…';
      try{
        const {data,error}=await window.steadyHandsCRMClient.rpc('admin_profile_connections',{p_client:detail.clientId,p_action:action,...(row?{p_project:row.project,p_kind:row.kind,p_provider:row.provider,p_external:row.account}:{})});
        if(error)throw error;
        if(gen!==generation||!root.isConnected)return;
        list=data;render();status.textContent=action==='list'?'':action==='link'?'Account linked.':'Link removed.';
      }catch(e){status.textContent=e.message||'Could not load connections.'}finally{busy=false}
    }
    get('[data-expand]').onclick=e=>{expanded=!expanded;get('[data-picker]').hidden=!expanded;e.currentTarget.setAttribute('aria-expanded',String(expanded));if(expanded)search.focus()};
    get('[data-refresh]').onclick=()=>update();
    search.oninput=render;
    root.addEventListener('click',e=>{const row=list[e.target.closest('[data-account]')?.dataset.account];if(row)update(row.linked?'unlink':'link',row)});
    update();
  });
})();
