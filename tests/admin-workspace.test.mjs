import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function harness(initial='activity.html'){
  const listeners={},docListeners={},frames=[],rail={mounted:true};
  let current=new URL('https://admin.steadyhandsop.com/workspace.html?route='+encodeURIComponent(initial));
  const location={get href(){return current.href},get origin(){return current.origin},get pathname(){return current.pathname},get search(){return current.search},get hash(){return current.hash},replace(v){current=new URL(v,current)}};
  const history={state:null,entries:[],replaceState(state,_,v){this.state=state;current=new URL(v,current);if(this.entries.length)this.entries[this.entries.length-1]=current.href;else this.entries.push(current.href)},pushState(state,_,v){this.state=state;current=new URL(v,current);this.entries.push(current.href)}};
  const makeNode=()=>({hidden:false,events:{},setAttribute(){},addEventListener(k,f){this.events[k]=f},remove(){this.removed=true}});
  const nodes=Object.fromEntries(['workspacePane','workspaceProgress','workspaceStatus','workspaceRetry','workspaceStandalone','workspaceLoadingControls','workspaceFrameSlot'].map(k=>[k,makeNode()]));
  nodes.workspaceFrameSlot.replaceChildren=frame=>{nodes.workspaceFrameSlot.frame=frame;frames.push(frame);};
  const client={auth:{onAuthStateChange(){}}};
  const w={steadyHandsCRMClient:client,addEventListener(k,f){(listeners[k]??=[]).push(f)},dispatchEvent(e){for(const f of listeners[e.type]||[])f(e)}};
  const d={getElementById:k=>nodes[k],addEventListener(k,f){docListeners[k]=f},createElement(){const n=makeNode();n.contentWindow={location:{pathname:'',href:''},document:{title:'Content'}};return n;}};
  const ctx=vm.createContext({window:w,document:d,location,history,URL,URLSearchParams,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail}},setTimeout:()=>1,clearTimeout(){}});
  vm.runInContext(read('workspace-routes.js'),ctx);vm.runInContext(read('workspace-router.js'),ctx);
  function auth(role='ADMIN',active=true){w.steadyHandsAdminSession={user:{id:'test'},permission:{role,active}};w.dispatchEvent({type:'steadyhands:admin-ready'})}
  return {w,d,history,location,frames,nodes,rail,client,auth,docListeners,listeners,ctx};
}
test('workspace keeps the rail and existing route URLs, loads only a new content frame after real ADMIN access',()=>{
 const h=harness();
 assert.equal(h.frames.length,0);
 assert.equal(h.location.pathname,'/activity.html');
 h.auth();assert.equal(h.frames.length,1);
 const first=h.frames[0];
 assert.equal(first.src,'activity.html');
 assert.equal(h.w.steadyHandsWorkspace.clientFor(first.contentWindow),h.client);
 assert.equal(h.w.steadyHandsWorkspace.navigate('admin.html'),true);
 assert.equal(h.frames.length,2);
 assert.equal(h.location.pathname,'/admin.html');
 assert.equal(h.frames[1].src,'admin.html');
 assert.equal(h.rail.mounted,true);
 assert.equal(h.w.steadyHandsWorkspace.clientFor(first.contentWindow),null);
 assert.equal(h.w.steadyHandsWorkspace.navigateFrom(first.contentWindow,'users.html'),false);
 assert.equal(h.frames.length,2);
 assert.equal(h.w.steadyHandsWorkspace.navigateFrom(h.frames[1].contentWindow,'work-hours.html?user=abc'),true);
 assert.equal(h.location.pathname,'/work-hours.html');
 assert.equal(h.location.search,'?user=abc');
});
test('workspace ignores external or unlisted routes and cannot mount for a non-admin',()=>{
 const h=harness('https://example.org/index.html');
 assert.equal(h.w.steadyHandsWorkspace.current(),'index.html');
 h.auth('SALES');assert.equal(h.frames.length,0);
 for(const route of ['https://example.org/','javascript:alert(1)','login.html','../other.html','//other.com/admin.html'])assert.equal(h.w.steadyHandsWorkspace.navigate(route),false);
});
test('browser back and deep links keep correct content while leaving the workspace mounted',()=>{
 const h=harness('merchant-integrations.html#email-integrations');h.auth();
 assert.equal(h.frames[0].src,'merchant-integrations.html#email-integrations');
 h.w.steadyHandsWorkspace.navigate('calls.html');assert.equal(h.frames.length,1);
 h.w.steadyHandsWorkspace.navigate('call.html?id=123');assert.equal(h.frames.length,2);
 h.history.state={steadyHandsRoute:'merchant-integrations.html#email-integrations'};
 h.w.dispatchEvent({type:'popstate'});
 assert.equal(h.frames[2].src,'merchant-integrations.html#email-integrations');
 const panel=h.frames[2].contentWindow;
 assert.equal(h.w.steadyHandsWorkspace.routeChangedFrom(panel,'merchant-integrations.html#email-integrations'),true);
 assert.equal(h.frames.length,3);
});
test('a plain sidebar click prevents document navigation, modified clicks keep browser behavior',()=>{
 const h=harness();h.auth();
 const anchor={href:'https://admin.steadyhandsop.com/admin.html',target:'',hasAttribute:()=>false};
 let prevented=0;
 const e={target:{closest:()=>anchor},button:0,preventDefault(){prevented++}};
 h.docListeners.click({...e,ctrlKey:true});assert.equal(h.frames.length,1);assert.equal(prevented,0);
 h.docListeners.click(e);assert.equal(h.frames.length,2);assert.equal(prevented,1);
});
test('embedded auth shares client only with the active frame, while retaining server permission fetch and route guard',()=>{
 const guard=read('auth-guard.js');
 assert.match(guard,/workspaceHost\?\.clientFor\(window\)/);
 assert.match(guard,/team_permissions/);
 assert.match(guard,/permission\?\.active !== true/);
 assert.match(guard,/ADMIN_ROLE/);
 assert.match(read('admin-entry.js'),/candidate\?\.isCurrentFrame\(window\)/);
 assert.match(read('admin-shell.js'),/if\(embedded\)\{[\s\S]*?return;/);
});
test('blue sidebar and versioned static caching are part of the same shared assets',()=>{
 assert.match(read('styles.css'),/--nav-surface:#102945;--nav-text:#f4f8ff/);
 assert.match(read('sw.js'),/staticAsset && \(url\.searchParams\.has\('v'\)/);
 assert.match(read('sw.js'),/fetch\(request,\{cache:'default'\}\)/);
});
test('category landings are valid persistent workspace routes and invalid groups are rejected',()=>{
 const h=harness('category.html?group=finance');h.auth();
 assert.equal(h.frames[0].src,'category.html?group=finance');
 assert.equal(h.w.steadyHandsWorkspace.navigate('category.html?group=team'),true);
 assert.equal(h.frames[1].src,'category.html?group=team');
 assert.equal(h.w.steadyHandsWorkspace.navigate('category.html?group=not-real'),false);
 assert.equal(h.w.steadyHandsWorkspace.navigate('category.html'),false);
 h.history.state={steadyHandsRoute:'category.html?group=finance'};
 h.w.dispatchEvent({type:'popstate'});
 assert.equal(h.frames[2].src,'category.html?group=finance');
 assert.equal(h.rail.mounted,true);
});
