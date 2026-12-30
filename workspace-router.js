/* The workspace owns one rail; only the selected content document changes.
   A fresh browsing context contains each existing page's scripts and dialogs. */
(() => {
  'use strict';
  const routes=window.SteadyHandsRoutes;
  let route=routes.normalize(new URLSearchParams(location.search).get('route'))||'index.html';
  let frame=null,loadedRoute=null,ready=false,loadTimer=null,requestVersion=0;
  const pane=()=>document.getElementById('workspacePane');
  const progress=()=>document.getElementById('workspaceProgress');
  const status=()=>document.getElementById('workspaceStatus');
  const retry=()=>document.getElementById('workspaceRetry');
  const standalone=()=>document.getElementById('workspaceStandalone');
  function isCurrentFrame(candidate){return !!frame && frame.contentWindow===candidate && window.steadyHandsAdminSession?.permission?.active===true && String(window.steadyHandsAdminSession.permission.role).toUpperCase()==='ADMIN';}
  function routeEvent(){window.dispatchEvent(new CustomEvent('steadyhands:route-changed',{detail:{route}}));}
  function address(mode){
    // Keep existing bookmark/share URLs; terms remains public outside the workspace.
    const url=route.split(/[?#]/)[0]==='terms.html'?routes.workspaceURL(route):new URL(route,location.href).href;
    history[mode+'State']({steadyHandsRoute:route},'',url);
  }
  function setBusy(busy,failed=false){
    const p=pane();
    p?.setAttribute('aria-busy',String(busy));
    const controls=document.getElementById('workspaceLoadingControls');
    if(controls)controls.hidden=!busy&&!failed;
    if(progress())progress().hidden=!busy;
    if(status()){status().hidden=!busy&&!failed;status().textContent=failed?'This page is taking longer than expected.':'Loading page…';}
    if(retry())retry().hidden=!failed;
    if(standalone())standalone().hidden=!failed;
  }
  function failLoad(version){
    if(version!==requestVersion)return;
    setBusy(false,true);
    if(standalone()){const u=new URL(route,location.href);u.searchParams.set('standalone','1');standalone().href=u.href;}
  }
  function mountPage(){
    if(!ready||!pane())return;
    const version=++requestVersion;
    clearTimeout(loadTimer);
    setBusy(true);
    const next=document.createElement('iframe');
    next.className='workspace-content-frame';
    next.title='Steady Hands admin page';
    next.referrerPolicy='same-origin';
    next.setAttribute('allow','clipboard-write; clipboard-read');
    next.src=route;
    // Replace the entire previous browsing context, not its inner DOM.
    // That disposes old page-specific event handlers without remounting the shell.
    frame=next;
    loadedRoute=route;
    const slot=document.getElementById('workspaceFrameSlot');
    next.addEventListener('load',()=>{
      if(version!==requestVersion||next!==frame)return;
      try {
        const child=next.contentWindow;
        if(child.location.pathname.endsWith('/login.html')){window.location.replace('login.html');return;}
        const actual=routes.normalize(child.location.href);
        if(actual&&actual!==route){route=actual;loadedRoute=actual;address('replace');routeEvent();}
        next.title=child.document.title||'Steady Hands admin page';
      }catch{}
      clearTimeout(loadTimer);
      setBusy(false);
    });
    next.addEventListener('error',()=>failLoad(version));
    slot.replaceChildren(next);
    loadTimer=setTimeout(()=>failLoad(version),12000);
  }
  function navigate(value,mode='push',force=false){
    const next=routes.normalize(value);
    if(!next)return false;
    const changed=route!==next;
    route=next;
    if(changed){address(mode);routeEvent();}
    if(changed||force||!frame)mountPage();
    return true;
  }
  function fromFrame(candidate,callback){if(!isCurrentFrame(candidate))return false;callback();return true;}
  const api={
    current:()=>route,
    isCurrentFrame,
    navigate,
    navigateFrom:(candidate,value)=>fromFrame(candidate,()=>navigate(value)),
    routeChangedFrom:(candidate,value)=>fromFrame(candidate,()=>{
      const normalized=routes.normalize(value);
      if(normalized&&normalized!==route){route=normalized;loadedRoute=normalized;address('replace');routeEvent();}
    }),
    clientFor:candidate=>isCurrentFrame(candidate)?window.steadyHandsCRMClient:null,
    themeFor:candidate=>isCurrentFrame(candidate)?window.SteadyHandsTheme?.current():null,
    authLostFrom:candidate=>fromFrame(candidate,()=>{
      ready=false;
      frame?.remove();frame=null;
      window.location.replace('login.html');
    }),
    alertsChangedFrom:candidate=>fromFrame(candidate,()=>window.dispatchEvent(new CustomEvent('steadyhands:alerts-changed'))),
    bookingSavedFrom:candidate=>fromFrame(candidate,()=>window.dispatchEvent(new CustomEvent('steadyhands:booking-status-saved')))
  };
  window.steadyHandsWorkspace=api;
  address('replace');
  document.addEventListener('click',event=>{
    const anchor=event.target.closest?.('a.admin-side-link[href],a.nav-item[href],a.workspace-category-tab[href]');
    if(!routes.clickable(event,anchor))return;
    const next=routes.normalize(anchor.href);
    if(!next)return;
    event.preventDefault();
    navigate(next);
  });
  window.addEventListener('popstate',()=>{
    const saved=history.state?.steadyHandsRoute||new URLSearchParams(location.search).get('route')||location.href;
    const next=routes.normalize(saved)||'index.html';
    navigate(next,'replace',next!==loadedRoute);
  });
  window.addEventListener('steadyhands:theme-changed',event=>{
    try{frame?.contentWindow?.SteadyHandsTheme?.apply(event.detail?.theme,false);}catch{}
  });
  window.addEventListener('steadyhands:bookings-changed',()=>{
    try{frame?.contentWindow?.dispatchEvent(new frame.contentWindow.CustomEvent('steadyhands:bookings-changed'));}catch{}
  });
  function start(){
    const permission=window.steadyHandsAdminSession?.permission;
    if(ready||permission?.active!==true||String(permission.role).toUpperCase()!=='ADMIN')return;
    ready=true;
    // Keep the same authenticated client for the shell and its content pages.
    window.steadyHandsCRMClient?.auth?.onAuthStateChange?.((event,session)=>{
      if(event==='SIGNED_OUT'||(session?.user?.id && session.user.id!==window.steadyHandsAdminSession?.user?.id)){
        ready=false;frame?.remove();frame=null;window.location.replace('login.html');
      }
    });
    retry()?.addEventListener('click',()=>navigate(route,'replace',true));
    mountPage();
  }
  window.addEventListener('steadyhands:admin-ready',start,{once:true});
  if(window.steadyHandsAdminSession)start();
})();
