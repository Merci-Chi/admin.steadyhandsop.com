import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const shell=read('admin-shell.js');
const sessionKey='steadyhands-admin-navigation-v2';
function mount(path,storage=new Map(),{owner=false,interactive=false}={}){
  const handlers={},nodes=[],groups=[],settings=[],links=[],timers=new Map();let timerId=0;const delays=[];
  let overlay;
  const loc={pathname:'/'+path.split(/[?#]/)[0],hash:path.includes('#')?'#'+path.split('#')[1]:'',search:path.includes('?')?'?'+path.split('?')[1].split('#')[0]:''};
  function node(kind){
    const events={},children={},attrs={},classes=new Set();
    const el={className:'',dataset:{},style:{},innerHTML:'',scrollTop:0,hidden:false,
      classList:{add(x){classes.add(x)},toggle(x,b){if(b)classes.add(x);else classes.delete(x)},remove(x){classes.delete(x)},contains(x){return classes.has(x)}},setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]},
      getAttribute(k){return attrs[k]??null;},contains(target){return interactive?target===el||Object.values(children).includes(target):true;},focus(){if(interactive)doc.activeElement=el;},getBoundingClientRect(){return {top:100,height:260}},
      addEventListener(type,fn){(events[type]??=[]).push(fn)},
      emit(type,event={}){for(const fn of events[type]||[])fn(event);},
      getClientRects(){return kind==='mobile'&&overlay?.hidden?[]:[{}];},
      querySelector(sel){return children[sel]??null;},
      querySelectorAll(){return []},appendChild(){},append(){},prepend(){},
      children};
    return el;
  }
  const railButtons=[],railPanels=[];
  const desktop=node('desktop'),mobile=node('mobile'),footer=node('footer'),close=node('close'),row=node('row');
  function createElement(tag){
    const el=node();nodes.push(el);
    if(tag==='aside'){el.children['.admin-desktop-links']=desktop;el.children['.admin-nav-footer']=footer;
      if(interactive){
        for(const id of ['dashboard','requests','team','sales','clients','communications','marketing','finance','development','settings']){
          const button=node(),panel=node();button.dataset.railGroup=id;panel.dataset.railPanel=id;panel.style.setProperty=()=>{};
          for(const selector of ['[data-rail-pin]','[data-rail-close]','a[href]'])panel.children[selector]=node();
          railButtons.push(button);railPanels.push(panel);
        }
        el.querySelectorAll=sel=>sel==='[data-rail-group]'?railButtons:sel==='[data-rail-panel]'?railPanels:[];
        el.contains=target=>railButtons.includes(target)||railPanels.some(p=>p===target||p.contains(target));
      }
    }
    if(tag==='div'){
      el.children['.admin-side-nav']=mobile;el.children['.admin-side-close']=close;overlay=el;
    }
    return el;
  }
  const win={innerHeight:800,sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
    addEventListener(type,fn){(handlers[type]??=[]).push(fn)}};
  if(owner)win.steadyHandsAdminSession={user:{email:'kiara@steadyhandsop.com'}};
  // The owner test checks the actual insertion through the settings container.
  for(let k=0;k<2;k++)settings.push({html:'',querySelector(){return null},insertAdjacentHTML(_,html){this.html+=html;}});
  const doc={readyState:'complete',title:'',head:{appendChild(){}},body:{firstChild:null,classList:{add(){},remove(){},toggle(){}},insertBefore(el){
      },appendChild(el){for(const m of el.innerHTML.matchAll(/data-nav-group="([^"]+)"( open)?/g))groups.push({dataset:{navGroup:m[1]},open:!!m[2]});}},
    createElement,getElementById:()=>null,
    querySelector(sel){if(sel==='.topbar .topbar-row')return row;return null;},
    querySelectorAll(sel){
      if(sel==='details.admin-nav-group')return groups;
      if(sel==='[data-nav-group="settings"] .admin-nav-children')return settings;
      if(sel==='.admin-desktop-links')return [desktop];
      if(sel==='.admin-side-nav')return [mobile];
      if(sel==='.admin-side-link')return links;
      return [];
    },activeElement:null,addEventListener(type,fn){(handlers['doc:'+type]??=[]).push(fn)}};
  vm.runInNewContext(shell,{document:doc,window:win,location:loc,setInterval(){},setTimeout(fn,delay){delays.push(delay);timers.set(++timerId,fn);return timerId},clearTimeout(id){timers.delete(id)},requestAnimationFrame:fn=>fn()});
  const rail=nodes.find(n=>n.className.includes('admin-desktop-sidebar'));
  const button=nodes.find(n=>n.className==='admin-mobile-menu-button');
  function summaryClick(id,el=mobile){
    const summary={closest:()=>({dataset:{navGroup:id}})};
    el.emit('click',{target:{closest:s=>s==='summary'?summary:null},preventDefault(){}});
  }
  function clickLink(el=desktop){el.emit('click',{target:{closest:s=>s==='a[href]'?{}:null}});}
  return {rail,desktop,mobile,button,overlay,groups,settings,summaryClick,clickLink,storage,handlers,loc,doc,railButtons,railPanels,delays,flushTimers(){for(const [id,fn] of [...timers]){timers.delete(id);fn();}},get state(){return JSON.parse(storage.get(sessionKey))}};
}
test('approved categories and links are grouped once, with exact active page',()=>{
  const h=mount('activity.html');
  const markup=h.rail.innerHTML;
  assert.match(markup,/sh-rail-brand[^>]*><img src="assets\/logo\.png" alt="Steady Hands Operations"/);
  assert.doesNotMatch(markup,/<strong>SH<\/strong>/);
  const ids=[...markup.matchAll(/data-nav-group="([^"]+)"/g)].map(m=>m[1]);
  assert.equal((markup.match(/data-rail-group=/g)||[]).length,10);
  assert.equal((h.overlay.innerHTML.match(/<summary><span>/g)||[]).length,10);
  assert.deepEqual(ids,['dashboard','requests','team','sales','clients','communications','marketing','finance','development','settings']);
  const team=markup.match(/data-rail-panel="team"[\s\S]*?<\/section>/)[0];
  assert.match(team,/href="activity.html" aria-current="page"/);
  for(const route of ['admin.html','status.html','work-hours.html','onboarding.html','agreement-actions.html'])assert(team.includes('href="'+route+'"'));
  const clientGroup=markup.match(/data-rail-panel="clients"[\s\S]*?<\/section>/)[0];
  for(const route of ['users.html','clients.html','bookings.html','client-websites.html','client-integrations.html','client-directory.html'])assert(clientGroup.includes('href="'+route+'"'));
  assert.doesNotMatch(team,/users\.html|other-actions\.html|training\.html|skills\.html/);
  assert.match(team,/Onboarding & Training/);
  assert.doesNotMatch(markup,/href="other-actions.html"/);
  const sales=markup.match(/data-rail-panel="sales"[\s\S]*?<\/section>/)[0];
  assert.match(sales,/href="phones.html"/);
  assert.equal((markup.match(/href="phones.html"/g)||[]).length,1);
  const marketing=markup.match(/data-rail-panel="marketing"[\s\S]*?<\/section>/)[0];
  assert.match(marketing,/href="social-media.html"/);
  assert.match(marketing,/href="marketing.html"/);
  const request=markup.match(/data-rail-panel="requests"[\s\S]*?<\/section>/)[0];
  for(const route of ['requests.html','developer-requests.html','support-tickets.html'])assert(request.includes('href="'+route+'"'));
  assert.match(markup,/admin-nav-footer[\s\S]*href="account.html"/);
  assert.doesNotMatch(markup,/href="secrets.html"/);
  for(const [,href] of markup.matchAll(/href="([^"]+)"/g))assert(existsSync(new URL('../'+href.split(/[?#]/)[0],import.meta.url)),href);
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
  assert.match(next.overlay.innerHTML,/data-nav-group="team" open/);
  assert.match(next.rail.innerHTML,/data-rail-group="team"[^>]*aria-current="true"/);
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
  assert.match(owner.overlay.innerHTML,/data-nav-group="settings" open/);
  assert.match(owner.rail.innerHTML,/data-rail-group="settings"[^>]*aria-current="true"/);
  assert(owner.settings.every(s=>s.html.includes('href="secrets.html" aria-current="page"')));
  const other=mount('system.html');
  assert(other.settings.every(s=>s.html===''));
});
test('email integration uses the existing merchant section and correct active group',()=>{
  const h=mount('merchant-integrations.html#email-integrations');
  assert.match(h.overlay.innerHTML,/data-nav-group="settings" open/);
  assert.match(h.rail.innerHTML,/data-rail-group="settings"[^>]*aria-current="true"/);
  assert.match(h.rail.innerHTML,/href="merchant-integrations.html#email-integrations" aria-current="page"/);
  assert.doesNotMatch(h.rail.innerHTML,/href="merchant-integrations.html" aria-current="page"/);
});
test('every HTML page loads only the shared stylesheet and no page style elements',()=>{
  const files=readdirSync(new URL('../',import.meta.url));
  assert.deepEqual(files.filter(f=>f.endsWith('.css')).sort(),['marketing.css','styles.css']);
  for(const name of files.filter(f=>f.endsWith('.html'))){
    const html=read(name);
    assert.match(html,new RegExp('data-admin-page="'+name.slice(0,-5)+'"'));
    const styles=[...html.matchAll(/<link[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)/gi)].map(m=>m[1]);
    assert.equal(styles.length,['marketing.html','social-media.html'].includes(name)?2:1,name);
    if(styles.length===2)assert.match(styles[1],/^marketing\.css\?v=/,name);
    assert.match(styles[0],/^styles\.css\?v=[A-Za-z0-9-]+(?:&rev=[A-Za-z0-9-]+)?$/,name);
    assert.doesNotMatch(html,/<style\b/i,name);
  }
  assert.doesNotMatch(shell,/associate-pages\.css|createElement\('style'\)/);
});

test('icon rail opens hover menus, keeps the panel on hover, closes after one second, and navigates on click',()=>{
  const h=mount('clients.html',new Map(),{interactive:true});
  const button=id=>h.railButtons.find(b=>b.dataset.railGroup===id);
  const panel=id=>h.railPanels.find(p=>p.dataset.railPanel===id);
  assert.equal(button('clients').getAttribute('aria-current'),'true');
  assert(h.railPanels.every(p=>p.hidden));
  button('sales').emit('pointerenter',{pointerType:'mouse'});
  assert.equal(panel('sales').hidden,false);
  button('sales').emit('pointerleave');assert.equal(h.delays.at(-1),1000);
  panel('sales').emit('pointerenter');h.flushTimers();
  assert.equal(panel('sales').hidden,false);
  panel('sales').emit('pointerleave');assert.equal(h.delays.at(-1),1000);h.flushTimers();
  assert.equal(panel('sales').hidden,true);
  button('sales').emit('click',{detail:1});
  assert.equal(h.loc.href,'category.html?group=sales');
  assert(h.railPanels.every(p=>p.hidden));
  const restored=mount('category.html?group=sales',h.storage,{interactive:true});
  assert.equal(restored.railButtons.find(b=>b.dataset.railGroup==='sales').getAttribute('aria-current'),'true');
  assert(restored.railPanels.every(p=>p.hidden));
  button('dashboard').emit('click',{detail:1});assert.equal(h.loc.href,'index.html');
  button('settings').emit('pointerenter',{pointerType:'touch'});
  assert.equal(panel('settings').hidden,true);
  button('settings').emit('keydown',{key:'ArrowRight',preventDefault(){}});
  assert.equal(h.doc.activeElement,panel('settings').children['a[href]']);
  h.handlers['doc:keydown'][0]({key:'Escape',preventDefault(){}});
  assert.equal(h.doc.activeElement,button('settings'));
});

test('Payments has one canonical page with exact Clients and Finance entry points',()=>{
 const h=mount('finance-payments.html?section=clients&client=123');
 const clients=h.rail.innerHTML.match(/data-rail-panel="clients"[\s\S]*?<\/section>/)[0];
 const finance=h.rail.innerHTML.match(/data-rail-panel="finance"[\s\S]*?<\/section>/)[0];
 assert.match(clients,/href="finance-payments.html\?section=clients" aria-current="page"/);
 assert.doesNotMatch(finance,/href="finance-payments.html" aria-current="page"/);
 assert.match(mount('finance-payments.html').rail.innerHTML,/href="finance-payments.html" aria-current="page"/);
});

