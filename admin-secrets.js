(() => {
  const $ = id => document.getElementById(id);
  const EMAIL = 'kiara@steadyhandsop.com';
  const URL = 'https://glonbvrcudwuzjundrii.supabase.co/functions/v1/admin-secret-vault';
  const APIKEY = 'sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr';
  let active = null, mode = null, generation = 0, timer, busy = false, started = false, allowed = false;
  let unlockToken = '', unlockEpoch = 0, unlockTimer, unlocking = false;
  const dialog = $('vaultDialog'), form = $('vaultForm');

  async function call(action, extra = {}) {
    const token = unlockToken;
    if (action !== 'unlock' && !token) throw Error('Vault locked.');
    const {data:{session}} = await window.steadyHandsCRMClient.auth.getSession();
    if (!session || session.user.email?.toLowerCase() !== EMAIL) throw Error('Sign in with the vault owner account.');
    const res = await fetch(URL,{method:'POST',cache:'no-store',headers:{
      'Content-Type':'application/json',apikey:APIKEY,Authorization:'Bearer '+session.access_token
    },body:JSON.stringify({action,...extra,unlockToken:token})});
    const data = await res.json().catch(()=>({}));
    if (!res.ok) {
      if (res.status === 423 && token === unlockToken) lockVault();
      throw Error(data.error || 'Vault is not available. Check setup.');
    }
    return data;
  }
  function clear() {
    ++generation;
    clearTimeout(timer);
    $('vaultResult').value = '';
    $('vaultRevealed').hidden = true;
    form.reset();
    $('vaultMessage').textContent = '';
    $('vaultSubmit').hidden = false;
    $('vaultSubmit').disabled = false;
    busy = false;
    active = null;
    mode = null;
  }
  function close() {
    clear();
    if (dialog.open) dialog.close();
  }
  function lockVault() {
    ++unlockEpoch; unlockToken = ''; unlocking = false;
    clearTimeout(unlockTimer); close();
    $('vaultMaster').value = ''; $('vaultUnlock').disabled = false;
    $('vaultList').replaceChildren(); $('vaultContent').hidden = true;
    $('vaultLock').hidden = !allowed;
    $('vaultNotice').textContent = allowed ? 'Vault locked. Enter your master password.' : 'Access denied.';
  }
  $('vaultUnlockForm').addEventListener('submit',async event=>{
    event.preventDefault(); if (!allowed || unlocking || unlockToken) return;
    const epoch = ++unlockEpoch;
    const extra = {masterPassword:$('vaultMaster').value};
    $('vaultMaster').value = '';
    unlocking = true; $('vaultUnlock').disabled = true;
    $('vaultNotice').textContent = 'Checking master password…';
    try {
      const data = await call('unlock',extra);
      if (!allowed || epoch !== unlockEpoch || document.hidden) return;
      if (typeof data.unlockToken !== 'string' || data.expiresAt <= Date.now()) throw Error('Unable to unlock. Check Edge Function deployment.');
      unlockToken = data.unlockToken;
      $('vaultLock').hidden = true;
      unlockTimer = setTimeout(lockVault,Math.max(0,data.expiresAt - Date.now()));
      await load();
    } catch (error) {
      if (epoch === unlockEpoch) {
        if (unlockToken) lockVault();
        $('vaultNotice').textContent = error.message;
      }
    } finally {
      extra.masterPassword = '';
      if (epoch === unlockEpoch) { unlocking = false; $('vaultUnlock').disabled = false; }
    }
  });
  $('vaultLockNow').addEventListener('click',lockVault);
  function button(label, cls, click) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'client-btn '+cls; b.textContent = label;
    b.addEventListener('click',click); return b;
  }
  async function load() {
    if (!allowed || !unlockToken) return;
    const epoch = unlockEpoch;
    try {
      const data = await call('list');
      if (!allowed || !unlockToken || epoch !== unlockEpoch) return;
      const list = $('vaultList'); list.replaceChildren();
      for (const row of data.rows || []) {
        const item = document.createElement('article'); item.className = 'vault-entry';
        const detail = document.createElement('div'), title = document.createElement('strong'), mask = document.createElement('small');
        title.textContent = row.title; mask.textContent = '•••••••• · Locked';
        detail.append(title,mask);
        const actions = document.createElement('div'); actions.className = 'vault-actions';
        actions.append(button('Reveal','secondary',()=>open('reveal',row)),button('Delete','secondary',()=>open('delete',row)));
        item.append(detail,actions); list.append(item);
      }
      if (!list.children.length) list.textContent = 'No secrets saved yet.';
      $('vaultNotice').textContent = 'Each entry requires its own password every time it is opened.';
      $('vaultContent').hidden = false;
    } catch (error) {
      if (epoch !== unlockEpoch) return;
      lockVault();
      $('vaultNotice').textContent = error.message;
    }
  }
  function open(action,row=null) {
    if (!allowed || !unlockToken) return;
    close(); active = row; mode = action;
    const add = mode === 'add';
    $('vaultNewFields').hidden = !add;
    $('vaultConfirmFields').hidden = !add;
    $('vaultName').required = add; $('vaultValue').required = add; $('vaultConfirm').required = add;
    $('vaultTitle').textContent = add ? 'Add secret' : (mode === 'delete' ? 'Delete ' : 'Reveal ')+row.title;
    $('vaultSubmit').textContent = add ? 'Save encrypted secret' : mode === 'delete' ? 'Permanently delete' : 'Reveal';
    if (mode === 'delete') $('vaultMessage').textContent = 'Enter this entry’s password to permanently delete it.';
    dialog.showModal();
    (add ? $('vaultName') : $('vaultPassword')).focus();
  }
  form.addEventListener('submit',async event => {
    event.preventDefault(); if (busy || !mode || !allowed || !unlockToken) return;
    let password = $('vaultPassword').value;
    const g = generation, action = mode;
    if (action === 'add' && password !== $('vaultConfirm').value) {
      $('vaultMessage').textContent = 'Passwords do not match.'; return;
    }
    const extra = action === 'add' ? {title:$('vaultName').value,secret:$('vaultValue').value,password} : {id:active.id,password};
    $('vaultPassword').value = ''; $('vaultConfirm').value = ''; $('vaultValue').value = ''; password = '';
    busy = true; $('vaultSubmit').disabled = true; $('vaultMessage').textContent = 'Working…';
    try {
      const pending = call(action,extra);
      const data = await pending;
      if (g !== generation || !dialog.open || !allowed || document.hidden) return;
      if (action === 'reveal') {
        $('vaultResult').value = data.secret; $('vaultRevealed').hidden = false;
        $('vaultSubmit').hidden = true; $('vaultMessage').textContent = '';
        timer = setTimeout(close,30000);
      } else { close(); await load(); }
    } catch (error) {
      if (g === generation) $('vaultMessage').textContent = error.message;
    } finally {
      extra.password = ''; if ('secret' in extra) extra.secret = '';
      if (g === generation) {busy = false; $('vaultSubmit').disabled = false;}
    }
  });
  $('vaultAdd').addEventListener('click',()=>open('add'));
  $('vaultClose').addEventListener('click',close);
  $('vaultHide').addEventListener('click',close);
  $('vaultCopy').addEventListener('click',async()=>{
    if ($('vaultRevealed').hidden) return;
    try {await navigator.clipboard.writeText($('vaultResult').value);$('vaultMessage').textContent='Copied. Clear your clipboard when finished.';}
    catch {$('vaultMessage').textContent='Clipboard unavailable. Select the value to copy manually.';}
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('close',()=>{if (!dialog.open) clear();});
  document.addEventListener('visibilitychange',()=>{if (document.hidden) lockVault();});
  window.addEventListener('pagehide',lockVault);
  window.addEventListener('blur',close);
  function start() {
    if (started) return; started = true;
    if (window.steadyHandsAdminSession?.user?.email?.toLowerCase() !== EMAIL) {
      $('vaultNotice').textContent = 'Access denied.'; return;
    }
    allowed = true;
    window.steadyHandsCRMClient.auth.onAuthStateChange((event,session)=>{
      if (event === 'SIGNED_OUT' || session?.user?.email?.toLowerCase() !== EMAIL) {
        allowed = false; lockVault();
      }
    });
    lockVault();
  }
  if (window.steadyHandsAdminSession) start();
  else window.addEventListener('steadyhands:admin-ready',start,{once:true});
})();
