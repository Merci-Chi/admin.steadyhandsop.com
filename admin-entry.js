/* Deep links enter the persistent workspace. Embedded pages keep their own
   document and existing page-specific scripts, without a second side rail. */
(() => {
  'use strict';
  const routes=window.SteadyHandsRoutes;
  if(!routes)return;
  let host=null;
  if(window.parent!==window){
    try {
      const candidate=window.parent.steadyHandsWorkspace;
      if(candidate?.isCurrentFrame(window))host=candidate;
    }catch{}
  }
  if(host){
    window.steadyHandsWorkspaceHost=host;
    document.documentElement.classList.add('admin-embedded');
    window.addEventListener('click',event=>{
      const anchor=event.target.closest?.('a[href]');
      if(!routes.clickable(event,anchor))return;
      const route=routes.normalize(anchor.href);
      if(!route)return;
      // Let native same-document anchors scroll normally and report the URL.
      const target=new URL(anchor.href,location.href);
      if(target.pathname===location.pathname&&target.search===location.search&&target.hash!==location.hash){
        return;
      }
      // Other in-page handlers can consume links (e.g. open a call detail modal).
      event.preventDefault();
      host.navigateFrom(window,route);
    });
    const report=()=>host.routeChangedFrom(window,routes.normalize(location.href));
    window.addEventListener('hashchange',report);
    const replace=history.replaceState.bind(history);
    history.replaceState=(...args)=>{const result=replace(...args);report();return result;};
    window.addEventListener('steadyhands:booking-status-saved',()=>host.bookingSavedFrom(window));
    return;
  }
  if(window.parent!==window)return; // public terms iframe and external embeds retain the existing auth policy.
  const params=new URLSearchParams(location.search);
  if(params.get('standalone')==='1'||params.get('embedded')==='1')return;
  const route=routes.normalize(location.href);
  if(!route || route.split(/[?#]/)[0]==='terms.html')return;
  window.steadyHandsRedirecting=true;
  location.replace(routes.workspaceURL(route));
})();
