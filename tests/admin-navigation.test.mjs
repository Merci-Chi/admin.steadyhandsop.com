import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const shell=read('admin-shell.js');
const sessionKey='steadyhands-admin-navigation-v2';
function mount(path,storage=new Map(),{owner=false}={}){
  const handlers={},nodes=[],groups=[],settings=[],links=[];
  let overlay;
  const loc={pathname:'/'+path.split('#')[0],hash:path.includes('#')?'#'+path.split('#')[1]:'',search:''};
  function node(kind){
    const events={},children={};
    const el={className:'',dataset:{},style:{},innerHTML:'',scrollTop:0,hidden:false,
      classList:{add(){},toggle(){},remove(){}},setAttribute(){},removeAttribute(){},
      getAttribute(){return null;},contains(){return true;},focus(){},
      addEventListener(type,fn){(events[type]??=[]).push(fn)},
      emit(type,event={}){for(const fn of events[type]||[])fn(event);},
      getClientRects(){return kind==='mobile'&&overlay?.hidden?[]:[{}];},
      querySelector(sel){return children[sel]??null;},
      querySelectorAll(){return []},appendChild(){},append(){},prepend(){},
      children};
    return el;
  }
  const desktop=node('desktop'),mobile=node('mobile'),footer=node('footer'),close=node('close'),row=node('row');
  function createElement(tag){
    const el=node();nodes.push(el);
    if(tag==='aside'){el.children['.admin-desktop-links']=desktop;el.children['.admin-nav-footer']=footer;}
    if(tag==='div'){
      el.children['.admin-side-nav']=mobile;el.children['.admin-side-close']=close;overlay=el;
    }
    return el;
  }
  const win={sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
    addEventListener(type,fn){(handlers[type]??=[]).push(fn)}};
  if(owner)win.steadyHandsAdminSession={user:{email:'kiara@steadyhandsop.com'}};
  // The owner test checks the actual insertion through the settings container.
  for(let k=0;k<2;k++)settings.push({html:'',querySelector(){return null},insertAdjacentHTML(_,html){this.html+=html;}});
  const doc={readyState:'complete',title:'',head:{appendChild(){}},body:{firstChild:null,classList:{add(){},remove(){},toggle(){}},insertBefore(el){
      for(const m of el.innerHTML.matchAll(/data-nav-group="([^"]+)"( open)?/g))groups.push({dataset:{navGroup:m[1]},open:!!m[2]});
    },appendChild(){}},
    createElement,getElementById:()=>null,
    querySelector(sel){if(sel==='.topbar .topbar-row')return row;return null;},
    querySelectorAll(sel){
      if(sel==='.admin-nav-group')return groups;
      if(sel==='[data-nav-group="settings"] .admin-nav-children')return settings;
      if(sel==='.admin-desktop-links')return [desktop];
      if(sel==='.admin-side-nav')return [mobile];
      if(sel==='.admin-side-link')return links;
      return [];
    },addEventListener(){}};
  vm.runInNewContext(shell,{document:doc,window:win,location:loc,setInterval(){},requestAnimationFrame:fn=>fn()});
  const rail=nodes.find(n=>n.className==='admin-desktop-sidebar');
  const button=nodes.find(n=>n.className==='admin-mobile-menu-button');
  function summaryClick(id,el=desktop){
    const summary={closest:()=>({dataset:{navGroup:id}})};
    el.emit('click',{target:{closest:s=>s==='summary'?summary:null},preventDefault(){}});
  }
  function clickLink(el=desktop){el.emit('click',{target:{closest:s=>s==='a[href]'?{}:null}});}
  return {rail,desktop,mobile,button,overlay,groups,settings,summaryClick,clickLink,storage,handlers,loc,get state(){return JSON.parse(storage.get(sessionKey))}};
}
test('approved categories and links are grouped once, with exact active page',()=>{
  const h=mount('activity.html');
  const markup=h.rail.innerHTML;
  const ids=[...markup.matchAll(/data-nav-group="([^"]+)"/g)].map(m=>m[1]);
  assert.equal((markup.match(/<summary><span>/g)||[]).length,9);
  assert.deepEqual(ids,['dashboard','requests','team','sales','clients','communications','finance','development','settings']);
  const team=markup.match(/data-nav-group="team" open>[\s\S]*?<\/details>/)[0];
  assert.match(team,/href="activity.html" aria-current="page"/);
  for(const route of ['admin.html','status.html','work-hours.html','onboarding.html','agreement-actions.html'])assert(team.includes('href="'+route+'"'));
  const clientGroup=markup.match(/data-nav-group="clients">[\s\S]*?<\/details>/)[0];
  for(const route of ['users.html','clients.html','bookings.html','client-websites.html','client-integrations.html','client-directory.html'])assert(clientGroup.includes('href="'+route+'"'));
  assert.doesNotMatch(team,/users\.html|other-actions\.html|training\.html|skills\.html/);
  assert.match(team,/Onboarding & Training/);
  assert.doesNotMatch(markup,/href="other-actions.html"/);
  const sales=markup.match(/data-nav-group="sales">[\s\S]*?<\/details>/)[0];
  assert.match(sales,/href="phones.html"/);
  assert.equal((markup.match(/href="phones.html"/g)||[]).length,1);
  const request=markup.match(/data-nav-group="requests">[\s\S]*?<\/details>/)[0];
  for(const route of ['requests.html','developer-requests.html','support-tickets.html'])assert(request.includes('href="'+route+'"'));
  assert.match(markup,/admin-nav-footer[\s\S]*href="account.html"/);
  assert.doesNotMatch(markup,/href="secrets.html"/);
  for(const [,href] of markup.matchAll(/href="([^"]+)"/g))assert(existsSync(new URL('../'+href.split('#')[0],import.meta.url)),href);
});
test('desktop scroll and open section persist across a normal page navigation',()=>{
  const first=mount('admin.html');
  first.desktop.scrollTop=237;
  first.desktop.emit('scroll');
  first.clickLink();
  assert.equal(first.state.desktop,237);
  const next=mount('work-hours.html',first.storage);
  assert.equal(next.desktop.scrollTop,237);
  assert.equal(next.state.open,'team');
  assert.match(next.rail.innerHTML,/data-nav-group="team" open/);
  assert.match(next.rail.innerHTML,/href="work-hours.html" aria-current="page"/);
  next.summaryClick('requests');
  assert.equal(next.state.open,'requests');
  assert.deepEqual(next.state.expanded,['dashboard','team','requests']);
  next.summaryClick('team');
  assert.deepEqual(next.state.expanded,['dashboard','requests']);
  assert.ok(next.groups.filter(g=>g.navGroup==='requests'||g.dataset.navGroup==='requests').every(g=>g.open));
});
test('mobile drawer retains its own scroll after navigating, without overwriting desktop position',()=>{
  const first=mount('admin.html');
  first.desktop.scrollTop=180;first.desktop.emit('scroll');
  first.button.emit('click');
  first.mobile.scrollTop=95;first.mobile.emit('scroll');first.clickLink(first.mobile);
  assert.equal(first.state.desktop,180);assert.equal(first.state.mobile,95);
  const next=mount('status.html',first.storage);
  assert.equal(next.desktop.scrollTop,180);
  next.button.emit('click');
  assert.equal(next.mobile.scrollTop,95);
  assert.equal(next.state.open,'team');
});
test('owner-only Secrets is inserted inside System & Settings',()=>{
  const owner=mount('secrets.html',new Map(),{owner:true});
  assert.match(owner.rail.innerHTML,/data-nav-group="settings" open/);
  assert(owner.settings.every(s=>s.html.includes('href="secrets.html" aria-current="page"')));
  const other=mount('system.html');
  assert(other.settings.every(s=>s.html===''));
});
test('email integration uses the existing merchant section and correct active group',()=>{
  const h=mount('merchant-integrations.html#email-integrations');
  assert.match(h.rail.innerHTML,/data-nav-group="settings" open/);
  assert.match(h.rail.innerHTML,/href="merchant-integrations.html#email-integrations" aria-current="page"/);
  assert.doesNotMatch(h.rail.innerHTML,/href="merchant-integrations.html" aria-current="page"/);
});
test('every HTML page loads only the shared stylesheet and no page style elements',()=>{
  const files=readdirSync(new URL('../',import.meta.url));
  assert.deepEqual(files.filter(f=>f.endsWith('.css')),['styles.css']);
  for(const name of files.filter(f=>f.endsWith('.html'))){
    const html=read(name);
    assert.match(html,new RegExp('data-admin-page="'+name.slice(0,-5)+'"'));
    const styles=[...html.matchAll(/<link[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)/gi)].map(m=>m[1]);
    assert.equal(styles.length,1,name);
    assert.match(styles[0],/^styles\.css\?v=[A-Za-z0-9-]+(?:&rev=[A-Za-z0-9-]+)?$/,name);
    assert.doesNotMatch(html,/<style\b/i,name);
  }
  assert.doesNotMatch(shell,/associate-pages\.css|createElement\('style'\)/);
});
