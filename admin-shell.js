(() => {
  if(window.steadyHandsRedirecting)return;
  const workspace=window.steadyHandsWorkspace;
  const embedded=!!window.steadyHandsWorkspaceHost;
  const routePage=()=>workspace?.current().split(/[?#]/)[0] || (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  let page = routePage();
  // The login agreement iframe is public and must never mount the admin shell.
  if (page === 'terms.html' && location.search?.includes('embedded=1')) return;

  const categoryId=()=> (workspace?.current()||location.search||'').match(/[?&]group=(requests|team|sales|clients|communications|finance|development|settings)(?:[&#]|$)/)?.[1]||'';
  const pageTitle=()=>page==='category.html'?(({requests:'Requests & Support',team:'Team',sales:'Sales & CRM',clients:'Clients',communications:'Communications',finance:'Finance',development:'Development',settings:'System & Settings'})[categoryId()]||'Admin'):(pageMeta[page]?.title||'Admin');
  const pageMeta = {
    'marketing.html': { title:'Publishing Calendar', active:'more' },
    'social-media.html': { title:'Social Media', active:'more' },
    'email-center.html': { title:'Email Center', active:'more' },
    'email-automations.html': { title:'Automations', active:'more' },
    'newsletters.html': { title:'Newsletters', active:'more' },
    'welcome-letters.html': { title:'Welcome Letters', active:'more' },
    'email-settings.html': { title:'Mailboxes & Settings', active:'more' },
    'action-center.html': { title:'Action Center', active:'more' },
    'company-calendar.html': { title:'Company Calendar', active:'more' },
    'follow-ups.html': { title:'Follow-ups', active:'more' },
    'dnc.html': { title:'Do Not Call', active:'more' },
    'data-management.html': { title:'Data Management', active:'more' },
    'finance-overview.html': { title:'Financial Overview', active:'more' },
    'finance-payments.html': { title:'Payments', active:'more' },
    'finance-subscriptions.html': { title:'Subscriptions', active:'more' },
    'finance-expenses.html': { title:'Expenses', active:'more' },
    'client-documents.html': { title:'Client Documents', active:'more' },
    'index.html': { title:'Dashboard', active:'overview' },
    'admin.html': { title:'Sales Associates', active:'salespeople' },
    'users.html': { title:'Users & Access', active:'users' },
    'status.html': { title:'Team Status', active:'salespeople' },
    'onboarding.html': { title:'Onboarding & Training', active:'onboarding' },
    'agreement-actions.html': { title:'Agreement Actions', active:'agreement-actions' },
    'training.html': { title:'Training', active:'training' },
    'clients.html': { title:'Clients', active:'clients' },
    'client-directory.html': { title:'Customer Directory', active:'clients' },
    'client-websites.html': { title:'Websites & Domains', active:'clients' },
    'client-reviews.html': { title:'Reviews', active:'clients' },
    'client-integrations.html': { title:'Client Integrations', active:'clients' },
    'secrets.html': { title:'Secrets', active:'more' },
    'merchant-integrations.html': { title:'Merchant Integrations', active:'clients' },
    'integrations.html': { title:'Integrations', active:'more' },
    'preview-access.html': { title:'Preview Access', active:'preview-access' },
    'leads.html': { title:'All Leads', active:'leads' },
    'requests.html': { title:'Requests', active:'requests' },
    'developer-requests.html': { title:'Developer Requests', active:'requests' },
    'support-tickets.html': { title:'Support Tickets', active:'requests' },
    'bookings.html': { title:'Bookings', active:'bookings' },
    'develop.html': { title:'DEVELOP', active:'develop' },
    'activity.html': { title:'Performance', active:'salespeople' },
    'work-hours.html': { title:'Work Hours', active:'salespeople' },
    'call-management.html': { title:'Call Management', active:'salespeople' },
    'skills.html': { title:'Skills', active:'skills' },
    'earnings.html': { title:'Finance', active:'more' },
    'company-analytics.html': { title:'Company Analytics', active:'analytics' },
    'deals.html': { title:'Deals', active:'more' },
    'pipeline.html': { title:'Sales Pipeline', active:'more' },
    'payouts.html': { title:'Payouts', active:'more' },
    'phones.html': { title:'Phone Numbers', active:'salespeople' },
    'login-activity.html': { title:'Login Activity', active:'more' },
    'audit.html': { title:'Audit Log', active:'more' },
    'system.html': { title:'System', active:'more' },
    'account.html': { title:'My Account', active:'more' },
    'call.html': { title:'Call Details', active:'salespeople' },
    'terms.html': { title:'Terms & Conditions', active:'more' },
    'terms-policies.html': { title:'Terms & Policies', active:'more' },
    'salesperson-progress.html': { title:'Salesperson Progress', active:'salespeople' },
    'tasks.html': { title:'Tasks & Assignments', active:'salespeople' }
  };

  // Contextual shortcuts always open the existing recipient-review composer; never send on click.
  const contextPresets={
    'clients.html':[['welcome','Welcome client'],['info','Request information'],['update','Project update'],['portal-invite','Portal invitation'],['client-checkin','Client check-in'],['google-review','Send Google review request']],
    'leads.html':[['intro','Introduction'],['after-call','Follow-up'],['proposal','Send proposal'],['pricing','Pricing options']],
    'pipeline.html':[['after-call','Follow-up'],['proposal','Send proposal']],
    'deals.html':[['estimate','Send estimate'],['after-call','Follow-up']],
    'follow-ups.html':[['after-call','Follow-up'],['consult','Schedule consultation']],
    'requests.html':[['request','Request received'],['info','Request information'],['approved','Approve request'],['declined','Decline request']],
    'developer-requests.html':[['revision','Acknowledge feedback'],['revision-info','Request more information'],['revision-progress','Revision update'],['revision-done','Revisions ready']],
    'support-tickets.html':[['ticket','Acknowledge request'],['ticket-info','Request details'],['ticket-update','Update'],['resolved','Resolved'],['reopened','Reopened']],
    'bookings.html':[['confirmation','Confirm appointment'],['presentation','Appointment reminder'],['updated','Reschedule'],['cancelled','Cancellation']],
    'finance-payments.html':[['payment','Send payment link'],['invoice','Send invoice'],['payment-reminder','Payment reminder'],['paid','Payment received']],
    'finance-subscriptions.html':[['subscription','Subscription activated'],['subscription-failed','Subscription issue'],['subscription-renew','Renewal']],
    'client-websites.html':[['preview','Website preview'],['update','Project update'],['hosting','Hosting renewal'],['ssl','Certificate renewal'],['domain-expired','Domain expired'],['maintenance','Maintenance notice'],['website-checkin','Website check-in'],['google-review','Send Google review request']],
    'develop.html':[['preview','Website preview'],['update','Project update'],['revision-done','Revisions ready']],
    'admin.html':[['team-welcome','Welcome associate'],['training-reminder','Training reminder'],['team-sign','Agreement invitation']],
    'onboarding.html':[['onboard','Complete onboarding'],['training','New training']],
    'agreement-actions.html':[['team-sign','Agreement available'],['agreement-reminder','Agreement reminder']],
    'payouts.html':[['commission','Commission ready'],['payout','Payout processed']]
  };
  function mountEmailShortcut(container,record=null,route=page){
    if(route==='clients.html')return;
    if(!record&&['pipeline.html','requests.html','developer-requests.html','support-tickets.html','onboarding.html','finance-payments.html','finance-subscriptions.html'].includes(route))return;
    if(!container||!contextPresets[route]||container.querySelector?.('.sh-context-email'))return;
    const holder=document.createElement('div');holder.className='sh-context-email';
    const pick=document.createElement('select');pick.setAttribute('aria-label','Recommended email template');
    for(const [value,label] of [['','Email templates…'],...contextPresets[route]]){
      const o=document.createElement('option');o.value=value;o.textContent=label;pick.appendChild(o);
    }
    const btn=document.createElement('button');btn.type='button';btn.className='sh-context-email-button';btn.textContent='Compose';btn.disabled=true;
    pick.addEventListener('change',()=>{btn.disabled=!pick.value});
    btn.addEventListener('click',()=>{
      if(!pick.value)return;
      const email=String(record?.email||'').trim();
      let path='email-center.html?compose=1&template='+encodeURIComponent(pick.value);
      if(route==='support-tickets.html'&&/^[0-9A-F]{8}$/.test(record?.support_code||''))path+='&support_code='+encodeURIComponent(record.support_code);
      if(record&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)){
        // Explicit visible record email. Linked sources are revalidated by the directory service.
        const entry={...record,email};
        try{sessionStorage.setItem('sh.composeRecipients',JSON.stringify([entry]));path=path.replace('compose=1','compose=directory')}catch{}
      }
      if(window.steadyHandsWorkspaceHost)window.steadyHandsWorkspaceHost.navigateFrom(window,path);
      else if(workspace)workspace.navigate(path);else location.href=path;
    });
    holder.appendChild(pick);holder.appendChild(btn);container.appendChild(holder);
  }
  window.SHContextEmail={mount:mountEmailShortcut};
  window.SHNotifyAlerts=()=>{
    if(window.steadyHandsWorkspaceHost?.alertsChangedFrom)window.steadyHandsWorkspaceHost.alertsChangedFrom(window);
    else window.dispatchEvent(new CustomEvent('steadyhands:alerts-changed'));
  };

  function prepareTerms() {
    if(page!=='terms.html')return;
    const terms=document.querySelector('.terms-page');
    document.documentElement.classList.add('admin-terms-shell');
    terms?.classList.add('app');
    terms?.querySelector('.terms-wrap')?.classList.add('content');
    terms?.querySelector('.terms-top')?.classList.add('topbar');
    terms?.querySelector('.terms-top-inner')?.classList.add('topbar-row');
  }
  // Performance retains its original page and workspace chrome. The public
  // login agreement is also left alone; published policies have a separate reader.
  function syncWorkspaceChrome(){
    const modern=page!=='activity.html' && page!=='terms.html';
    document.body.classList.toggle('sh-unified-design',modern);
    if(!workspace)return;
    const breadcrumb=document.getElementById('workspaceBreadcrumb');
    if(breadcrumb)breadcrumb.textContent='Workspace / '+pageTitle();
  }
  // Leave complex buttons (like previews, pagination and user data) untouched.
  function addActionIcons(){
    if(typeof MutationObserver === 'undefined' || !window.lucide?.createElement) return;
    const actions = [
      [/^refresh/i,'RefreshCw'],[/^search/i,'Search'],[/^reset/i,'RotateCcw'],[/^filter/i,'ListFilter'],
      [/^save/i,'Save'],[/^edit/i,'Pencil'],[/^(add|new|create)/i,'Plus'],[/^delete/i,'Trash2'],
      [/^remove/i,'MinusCircle'],[/^assign/i,'UserRoundPlus'],[/^cancel/i,'X'],[/^review/i,'ClipboardCheck'],
      [/^open/i,'ArrowUpRight'],[/^view/i,'Eye'],[/^copy/i,'Copy'],[/^send/i,'Send'],[/^schedule/i,'CalendarClock'],
      [/^export|^download/i,'Download'],[/^import|^upload/i,'Upload'],[/^back/i,'ArrowLeft'],[/^close/i,'X'],
      [/^retry/i,'RotateCw'],[/^connect/i,'Plug'],[/^link/i,'Link2'],[/^unlink/i,'Unlink'],[/^sign out/i,'LogOut'],
      [/^pause/i,'Pause'],[/^resume/i,'Play'],[/^clear/i,'Eraser'],[/^archive/i,'Archive'],[/^preview/i,'Eye'],
      [/^next/i,'ChevronRight'],[/^previous/i,'ChevronLeft'],[/^approve/i,'Check'],[/^reject/i,'Ban'],
      [/^all( |$)/i,'Layers'],[/^active/i,'CircleCheck'],[/^onboarding/i,'ClipboardList'],[/^live/i,'Radio'],
      [/^needs review/i,'CircleAlert'],[/^past due/i,'Clock'],[/^overview/i,'LayoutDashboard'],
      [/^payments/i,'CreditCard'],[/^integrations/i,'Plug'],[/^history/i,'History'],[/^notes/i,'Notebook'],
      [/^website/i,'Globe'],[/^access/i,'KeyRound'],[/^contacts/i,'Contact'],[/^support/i,'LifeBuoy']
    ];
    const selector='button,a.client-btn,a.ops-btn,[role="tab"]';
    function decorate(el){
      if(el.hidden || el.querySelector('svg,i,img,input,div,strong') || el.closest('[data-no-icons],.admin-desktop-sidebar,.admin-mobile-menu,.sh-communications'))return;
      const label=el.textContent.trim();
      if(!label || label.length>38) return;
      const name=actions.find(([re])=>re.test(label))?.[1] || (el.getAttribute('role')==='tab'?'PanelTop':null);
      const icon=name && window.lucide.icons?.[name];
      if(!icon)return;
      const svg=window.lucide.createElement(icon);
      svg.setAttribute('aria-hidden','true');svg.setAttribute('class','sh-action-icon');
      el.prepend(svg);
    }
    document.querySelectorAll(selector).forEach(decorate);
    new MutationObserver(records=>{
      const buttons=new Set();
      for(const {target,addedNodes} of records){
        if(target.matches?.(selector))buttons.add(target);
        for(const el of addedNodes)if(el.nodeType===1 && el.namespaceURI!=='http://www.w3.org/2000/svg'){
          if(el.matches(selector))buttons.add(el);
          el.querySelectorAll(selector).forEach(btn=>buttons.add(btn));
        }
      }
      buttons.forEach(decorate);
    }).observe(document.body,{childList:true,subtree:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addActionIcons,{once:true});else addActionIcons();
  if(embedded){
    const applyEmbedded=()=>{
      const meta=pageMeta[page]||{title:'Admin'};
      prepareTerms();
      document.body.classList.add('admin-app-shell');
      syncWorkspaceChrome();
      document.documentElement.classList.add('admin-embedded');
      document.title=pageTitle()+' • Steady Hands Admin';
      const title=document.querySelector('.topbar h1,.call-topbar h1');
      if(title)title.textContent=pageTitle();
      document.querySelectorAll('.bottom-nav').forEach(nav=>{nav.hidden=true;});
      if(page==='call.html')document.querySelectorAll('.call-controls,.call-btn').forEach(el=>{el.hidden=true;});
      mountEmailShortcut(document.querySelector('.topbar .topbar-row'));
      window.lucide?.createIcons();
    };
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',applyEmbedded,{once:true});else applyEmbedded();
    return;
  }

  function nav(active) {
    const items = [
      ['overview','index.html','layout-dashboard','Overview'],
      ['salespeople','admin.html','users','Sales Associates'],
      ['analytics','company-analytics.html','chart-no-axes-combined','Analytics'],
      ['requests','requests.html','inbox','Requests'],
      ['bookings','bookings.html','calendar-days','Bookings'],
      ['develop','develop.html','code-2','DEVELOP'],
      ['leads','leads.html','contact-round','All Leads'],
      ['users','users.html','users','Users'],
      ['onboarding','onboarding.html','graduation-cap','Onboarding & Training'],
      ['clients','clients.html','briefcase-business','Clients'],
      ['preview-access','preview-access.html','link-2','Preview Access'],
      ['more','account.html','menu','More']
    ];

    return items.map(([key,href,icon,label]) => `
      <a class="nav-item ${active === key ? 'active' : ''}" href="${href}">
        <i data-lucide="${icon}"></i><span>${label}</span>
      </a>
    `).join('');
  }

  // One source of truth for the approved desktop and mobile navigation.
  const groups = [
    {id:'dashboard',label:'Dashboard',icon:'layout-dashboard',items:[
      ['index.html','layout-dashboard','Overview'],
      ['action-center.html','list-todo','Action Center'],
      ['company-calendar.html','calendar-days','Company Calendar'],
      ['company-analytics.html','chart-no-axes-combined','Analytics']
    ]},
    {id:'requests',label:'Requests & Support',icon:'inbox',items:[
      ['requests.html','inbox','Client & Website Requests'],
      ['developer-requests.html','message-square','Developer Requests'],
      ['support-tickets.html','life-buoy','Support Tickets']
    ]},
    {id:'team',label:'Team',icon:'users-round',items:[
      ['admin.html','users','Sales Associates'],
      ['status.html','activity','Team Status'],
      ['activity.html','chart-no-axes-combined','Performance'],
      ['work-hours.html','clock-3','Work Hours'],
      ['tasks.html','list-todo','Tasks & Assignments'],
      ['onboarding.html','clipboard-check','Onboarding & Training'],
      ['agreement-actions.html','file-signature','Agreement Actions']
    ]},
    {id:'sales',label:'Sales & CRM',icon:'chart-no-axes-combined',items:[
      ['leads.html','contact-round','All Leads'],
      ['pipeline.html','workflow','Sales Pipeline'],
      ['deals.html','handshake','Deals'],
      ['follow-ups.html','calendar-clock','Follow-ups'],
      ['dnc.html','phone-off','Do Not Call'],
      ['data-management.html','database','Data Management'],
      ['call-management.html','phone-call','Call Management'],
      ['phones.html','phone-forwarded','Phone Numbers']
    ]},
    {id:'clients',label:'Clients',icon:'contact-round',items:[
      ['clients.html','briefcase-business','All Clients'],
      ['finance-payments.html?section=clients','receipt','Payments'],
      ['users.html','user-round-cog','Users & Access'],
      ['client-directory.html','link-2','Unlinked Customers'],
      ['client-websites.html','globe','Websites & Domains'],
      ['client-reviews.html','star','Reviews'],
      ['client-integrations.html','plug','Integrations'],
      ['bookings.html','calendar-days','Bookings'],
      ['client-documents.html','folder-open','Client Documents']
    ]},
    {id:'communications',label:'Communications',icon:'mails',items:[
      ['email-center.html','mail','Email Center'],
      ['email-automations.html','zap','Automations'],
      ['newsletters.html','newspaper','Newsletters'],
      ['welcome-letters.html','mail-open','Welcome Letters'],
      ['terms-policies.html','shield-check','Terms & Policies'],
      ['email-settings.html','mail-cog','Mailboxes & Settings']
    ]},
    {id:'marketing',label:'Marketing',icon:'megaphone',items:[['social-media.html','messages-square','Social Media'],['marketing.html','calendar-days','Publishing Calendar']]},
    {id:'finance',label:'Finance',icon:'wallet',items:[
      ['finance-overview.html','chart-pie','Financial Overview'],
      ['finance-payments.html','receipt','Payments'],
      ['finance-subscriptions.html','repeat','Subscriptions'],
      ['finance-expenses.html','wallet','Expenses'],
      ['payouts.html','circle-dollar-sign','Payouts'],
      ['merchant-integrations.html','credit-card','Merchant Integrations']
    ]},
    {id:'development',label:'Development',icon:'code-2',items:[
      ['develop.html','code-2','Development Workspace'],
      ['preview-access.html','link-2','Preview Access']
    ]},
    {id:'settings',label:'System & Settings',icon:'settings',items:[
      ['integrations.html','link','Integrations'],
      ['merchant-integrations.html#email-integrations','mail','Email Integrations'],
      ['login-activity.html','log-in','Login Activity'],
      ['audit.html','scroll-text','Audit Log'],
      ['system.html','activity','System']
    ]}
  ];
  const navStateKey = 'steadyhands-admin-navigation-v2';
  const validGroup = id => groups.some(group => group.id === id);
  const categoryHref=id=>id==='dashboard'?'index.html':id==='marketing'?'social-media.html':'category.html?group='+id;
  const currentHref = () => page==='finance-payments.html'&&/[?&]section=clients(?:[&#]|$)/.test(workspace?.current()||location.search)?'finance-payments.html?section=clients':page==='category.html'?categoryHref(categoryId()):page === 'merchant-integrations.html' &&
    (workspace ? workspace.current().endsWith('#email-integrations') : location.hash === '#email-integrations')
    ? 'merchant-integrations.html#email-integrations' : page;
  function activeGroup() {
    if(page==='category.html')return categoryId();
    if (['call.html','salesperson-progress.html','tasks.html'].includes(page)) return 'team';
    if (page === 'earnings.html') return 'finance';
    if (page === 'secrets.html') return 'settings';
    return groups.find(group => group.items.some(([href]) => href === currentHref()))?.id || null;
  }
  function readNavState() {
    try {
      const saved = JSON.parse(window.sessionStorage?.getItem(navStateKey) || '{}');
      return {
        expanded:Array.isArray(saved.expanded)?saved.expanded.filter(validGroup):['dashboard',saved.open].filter(validGroup),
        open: validGroup(saved.open) ? saved.open : null,
        desktop: Number.isFinite(saved.desktop) ? Math.max(0,saved.desktop) : 0,
        mobile: Number.isFinite(saved.mobile) ? Math.max(0,saved.mobile) : 0,
        lastHref: typeof saved.lastHref === 'string' ? saved.lastHref : null
      };
    } catch { return {open:null,desktop:0,mobile:0,lastHref:null}; }
  }
  const navState = readNavState();
  let desktopRail=null;
  const expanded = new Set(navState.expanded || ['dashboard']);
  // A direct link opens the destination group. Normal sidebar clicks already
  // have the destination group open, so the rail stays exactly where it was.
  if (!navState.lastHref || navState.lastHref !== currentHref()) {
    const targetGroup = activeGroup();
    if (targetGroup) navState.open = targetGroup;
  }
  navState.lastHref = currentHref();
  if (navState.open) expanded.add(navState.open);
  const initialScroll = {desktop:navState.desktop,mobile:navState.mobile};
  const interacted = {desktop:false,mobile:false};
  function writeNavState() {
    navState.expanded = Array.from(expanded);
    try { window.sessionStorage?.setItem(navStateKey,JSON.stringify(navState)); } catch {}
  }
  function sideLink([href,icon,label]) {
    const selected = currentHref() === href;
    return `<a class="admin-side-link ${selected?'active':''}" href="${href}"${selected?' aria-current="page"':''}><i data-lucide="${icon}" aria-hidden="true"></i><span>${label}</span><b class="sh-nav-alert" data-alert-page="${href}" hidden></b></a>`;
  }
  function sideNav() {
    return groups.map(group => `<details class="admin-nav-group" data-nav-group="${group.id}"${expanded.has(group.id)?' open':''}>
      <summary><span>${group.label}</span><b class="sh-nav-alert sh-group-alert" data-alert-group="${group.id}" hidden></b><i class="admin-group-chevron" data-lucide="chevron-right" aria-hidden="true"></i></summary>
      <div class="admin-nav-children">${(['dashboard','marketing'].includes(group.id)?group.items:[[categoryHref(group.id),'layout-dashboard','Overview'],...group.items]).map(sideLink).join('')}</div>
    </details>`).join('');
  }
  const railLabels={dashboard:'Dashboard',requests:'Support',team:'Team',sales:'Sales & CRM',clients:'Clients',communications:'Comms',marketing:'Marketing',finance:'Finance',development:'Dev',settings:'Settings'};
  function railNav(){
    return groups.map(group => `<button type="button" class="sh-rail-category${activeGroup()===group.id?' is-current':''}" data-rail-group="${group.id}" aria-label="${group.label}" title="${group.label}" aria-controls="sh-rail-menu-${group.id}" aria-expanded="false"${activeGroup()===group.id?' aria-current="true"':''}><i data-lucide="${group.icon}" aria-hidden="true"></i><span>${railLabels[group.id]}</span><b class="sh-nav-alert" data-rail-alert-group="${group.id}" hidden></b></button>`).join('');
  }
  function railPanels(){
    return groups.map(group=>`<section class="admin-nav-group sh-rail-panel" data-nav-group="${group.id}" data-rail-panel="${group.id}" id="sh-rail-menu-${group.id}" aria-label="${group.label}" hidden>
      <div class="sh-rail-panel-head"><strong>${group.label}</strong><b class="sh-nav-alert sh-group-alert" data-alert-group="${group.id}" hidden></b><button type="button" data-rail-close title="Close menu" aria-label="Close menu"><i data-lucide="x" aria-hidden="true"></i></button></div>
      <div class="admin-nav-children">${(['dashboard','marketing'].includes(group.id)?group.items:[[categoryHref(group.id),'layout-dashboard','Overview'],...group.items]).map(sideLink).join('')}</div>
    </section>`).join('');
  }
  function bindRail(rail){
    const nav=rail.querySelector('.admin-desktop-links'),buttons=[...rail.querySelectorAll('[data-rail-group]')],panels=[...rail.querySelectorAll('[data-rail-panel]')];
    if(!buttons.length)return null;
    let visible=null,closeTimer;
    const buttonFor=id=>buttons.find(b=>b.dataset.railGroup===id),panelFor=id=>panels.find(p=>p.dataset.railPanel===id);
    const cancelClose=()=>clearTimeout(closeTimer);
    function position(){
      const button=buttonFor(visible),panel=panelFor(visible);
      if(!button||!panel||!isVisible(rail))return;
      const rect=button.getBoundingClientRect(),height=panel.getBoundingClientRect().height;
      panel.style.setProperty('--sh-rail-top',Math.max(8,Math.min(rect.top,window.innerHeight-height-8))+'px');
    }
    function show(id){
      cancelClose();
      visible=validGroup(id)?id:null;
      for(const panel of panels)panel.hidden=panel.dataset.railPanel!==visible;
      for(const button of buttons){
        const id=button.dataset.railGroup;
        button.setAttribute('aria-expanded',String(id===visible));
        button.classList.toggle('is-current',id===activeGroup());
        if(id===activeGroup())button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
      }
      position();
    }
    function close(focus=false){const button=buttonFor(visible);show(null);if(focus)button?.focus({preventScroll:true});}
    function scheduleClose(){
      cancelClose();
      closeTimer=setTimeout(()=>show(null),1000);
    }
    for(const button of buttons){
      const id=button.dataset.railGroup;
      button.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')show(id);});
      button.addEventListener('pointerleave',scheduleClose);
      button.addEventListener('click',()=>{
        saveScroll(nav,'desktop');setGroup(id);close();
        const dest=categoryHref(id);
        if(workspace)workspace.navigate(dest);else location.href=dest;
      });
      button.addEventListener('keydown',e=>{
        if(e.key==='ArrowRight'){e.preventDefault();show(id);panelFor(id)?.querySelector('a[href]')?.focus();}
      });
    }
    nav.addEventListener('pointerleave',scheduleClose);
    nav.addEventListener('scroll',position,{passive:true});
    for(const panel of panels){
      panel.addEventListener('pointerenter',cancelClose);
      panel.addEventListener('pointerleave',scheduleClose);
      panel.addEventListener('focusin',cancelClose);
      panel.addEventListener('focusout',e=>{if(!panel.contains(e.relatedTarget))scheduleClose();});
      panel.querySelector('[data-rail-close]').addEventListener('click',()=>close(true));
      panel.addEventListener('click',e=>{
        if(e.target.closest('a[href]')&&!modifiedLink(e)){
          handleNavLink(e,nav,'desktop');
          show(null);
        }
      });
    }
    document.addEventListener('pointerdown',e=>{if(visible&&!rail.contains(e.target))close();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&visible&&isVisible(rail)){e.preventDefault();close(rail.contains(document.activeElement));}});
    window.addEventListener('resize',position);
    show(null);
    return {refresh:()=>show(null),position};
  }
  const profile = () => '<div class="admin-nav-profile"><span class="admin-nav-avatar" aria-hidden="true"><i data-lucide="user-round"></i></span><div><strong data-nav-name>Administrator</strong><small data-nav-role>Admin workspace</small></div></div>';
  const accountFooter = () => '<div class="admin-nav-footer">'+sideLink(['account.html','circle-user-round','My Account'])+'</div>';
  function isVisible(el) { return !!el?.getClientRects?.().length; }
  function saveScroll(el, kind) {
    if (!isVisible(el)) return;
    navState[kind] = Math.max(0,el.scrollTop || 0);
    writeNavState();
  }
  function restoreScroll(el,kind) {
    if (!isVisible(el)) return;
    el.scrollTop = navState[kind];
  }
  function setGroup(id, toggle = false) {
    if(validGroup(id)) {
      if(toggle && expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
    }
    navState.open = expanded.has(id) ? id : [...expanded].pop() || null;
    document.querySelectorAll('details.admin-nav-group').forEach(details => {
      details.open = expanded.has(details.dataset.navGroup);
    });
    writeNavState();
  }
  const modifiedLink=event=>event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||(event.button!=null&&event.button!==0);
  function handleNavLink(event,el,kind){
    saveScroll(el,kind);
    if(modifiedLink(event))return;
    const alertPage=event.target.closest('[data-alert-page]')?.dataset.alertPage;
    if(['email-center.html','email-automations.html','newsletters.html','finance-payments.html','clients.html'].includes(alertPage)){
      event.preventDefault();const dest=alertPage==='clients.html'?'clients.html?filter=birthdays':alertPage+'?tab='+(alertPage==='finance-payments.html'?'review':'attention');
      if(workspace)workspace.navigate(dest);else location.href=dest;
    }
  }
  function bindNav(el,kind) {
    if (!el) return;
    // The summary's native keyboard activation also emits click. Prevent its
    // default toggle to keep both copies of the rail in sync.
    ['pointerdown','wheel','touchstart','keydown'].forEach(type=>el.addEventListener(type,()=>{interacted[kind]=true;},{passive:true}));
    el.addEventListener('click',event => {
      interacted[kind]=true;
      const summary=event.target.closest('summary');
      if(summary && el.contains(summary)) {
        event.preventDefault();
        const id=summary.closest('[data-nav-group]')?.dataset.navGroup;
        setGroup(id,true);
        saveScroll(el,kind);
        return;
      }
      if(event.target.closest('a[href]'))handleNavLink(event,el,kind);
    });
    el.addEventListener('scroll',()=>saveScroll(el,kind),{passive:true});
    // A pagehide save also covers keyboard navigation and the browser Back button.
    window.addEventListener('pagehide',()=>saveScroll(el,kind));
    restoreScroll(el,kind);
  }
  function renderCategoryTabs() {
    if(!workspace)return;
    const host=document.getElementById('workspaceCategoryTabs');
    if(!host)return;
    const session=window.steadyHandsAdminSession;
    const group=groups.find(g=>g.id===activeGroup());
    if(!group || ['dashboard','marketing'].includes(group.id) || page==='activity.html' || session?.permission?.active!==true || String(session.permission.role).toUpperCase()!=='ADMIN'){
      host.hidden=true;host.replaceChildren();return;
    }
    const selected=currentHref(),owner=session.user?.email?.toLowerCase()==='kiara@steadyhandsop.com';
    const items=[[categoryHref(group.id),'layout-dashboard','Overview'],...group.items];
    if(group.id==='settings'&&owner)items.push(['secrets.html','lock-keyhole','Secrets']);
    host.innerHTML=items.map(([href,ic,label])=>'<a class="workspace-category-tab'+(href===selected?' is-current':'')+'" href="'+href+'"'+(href===selected?' aria-current="page"':'')+'><i data-lucide="'+ic+'" aria-hidden="true"></i><span>'+label+'</span></a>').join('');
    host.hidden=false;
    window.lucide?.createIcons();
    const current=host.querySelector('[aria-current="page"]');
    if(current&&current.offsetLeft+current.offsetWidth>host.scrollLeft+host.clientWidth)host.scrollLeft=current.offsetLeft;
    else if(current&&current.offsetLeft<host.scrollLeft)host.scrollLeft=current.offsetLeft;
  }
  function updateActiveLinks() {
    document.querySelectorAll('.admin-side-link').forEach(link => {
      const active=link.getAttribute('href')===currentHref();
      link.classList.toggle('active',active);
      if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    });
    const targetGroup=activeGroup();
    if(targetGroup && currentHref()!==navState.lastHref && !expanded.has(targetGroup)) {
      const positions={desktop:navState.desktop,mobile:navState.mobile};
      setGroup(targetGroup);
      Object.assign(navState,positions);
      document.querySelectorAll('.admin-desktop-links').forEach(el=>restoreScroll(el,'desktop'));
      document.querySelectorAll('.admin-side-nav').forEach(el=>restoreScroll(el,'mobile'));
    }
    navState.lastHref=currentHref();
    writeNavState();
    desktopRail?.refresh();
    renderCategoryTabs();
  }
  window.addEventListener('hashchange', updateActiveLinks);
  if(workspace)window.addEventListener('steadyhands:route-changed',()=>{
    page=routePage();
    syncWorkspaceChrome();
    document.title=pageTitle()+' • Steady Hands Admin';
    updateActiveLinks();
  });
  window.addEventListener('pageshow',event=>{
    if(!event.persisted)return;
    const saved=readNavState();
    navState.desktop=saved.desktop;navState.mobile=saved.mobile;
    navState.lastHref=currentHref();
    if(saved.expanded){expanded.clear();saved.expanded.forEach(id=>expanded.add(id));}
    setGroup(activeGroup()||saved.open);
    document.querySelectorAll('.admin-desktop-links').forEach(el=>restoreScroll(el,'desktop'));
    document.querySelectorAll('.admin-side-nav').forEach(el=>restoreScroll(el,'mobile'));
    updateActiveLinks();
  });
  function syncVaultNav() {
    const user=window.steadyHandsAdminSession?.user;
    const owner=user?.email?.toLowerCase()==='kiara@steadyhandsop.com';
    document.querySelectorAll('[data-nav-group="settings"] .admin-nav-children').forEach(container => {
      const existing=container.querySelector('a[href="secrets.html"]');
      if(!owner) { existing?.remove(); return; }
      if(existing) return;
      container.insertAdjacentHTML('beforeend',sideLink(['secrets.html','lock-keyhole','Secrets']));
    });
    if(user){
      document.querySelectorAll('[data-nav-name]').forEach(el=>{
        el.textContent=owner?'Kiara Williams':(user.user_metadata?.full_name||user.user_metadata?.name||user.email||'Administrator');
      });
      document.querySelectorAll('[data-nav-role]').forEach(el=>{el.textContent=owner?'Owner':'Administrator';});
      const status=document.getElementById('workspaceConnection');
      if(status && window.steadyHandsAdminSession?.permission?.active===true){status.textContent='Signed in';status.hidden=false;}
    }
    window.lucide?.createIcons();
    desktopRail?.position();
    renderCategoryTabs();
    // Owner-only link may extend the scroll height after auth resolves.
    if(owner && !interacted.desktop) {
      navState.desktop=initialScroll.desktop;
      document.querySelectorAll('.admin-desktop-links').forEach(el=>restoreScroll(el,'desktop'));
      writeNavState();
    }
  }
  window.addEventListener('steadyhands:admin-ready',syncVaultNav);

  function installMobileSideMenu() {
    if (document.querySelector('.admin-mobile-menu')) return;

    const topbarRow = document.querySelector('.topbar .topbar-row');
    if (!topbarRow) return;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'admin-mobile-menu-button';
    button.setAttribute('aria-label','Open menu');
    button.setAttribute('aria-expanded','false');
    button.innerHTML = '<i data-lucide="menu"></i>';
    topbarRow.prepend(button);

    const overlay = document.createElement('div');
    overlay.className = 'admin-side-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <aside class="admin-mobile-menu" aria-label="Admin navigation">
        <div class="admin-side-head">
          <div><span>STEADY HANDS</span><strong>Admin Menu</strong></div>
          <button type="button" class="admin-side-close" aria-label="Close menu"><i data-lucide="x"></i></button>
        </div>
        ${profile()}<nav class="admin-side-nav" aria-label="Admin sections">${sideNav()}</nav>${accountFooter()}
      </aside>
    `;
    document.body.appendChild(overlay);

    const closeButton = overlay.querySelector('.admin-side-close');
    const mobileNav = overlay.querySelector('.admin-side-nav');
    bindNav(mobileNav,'mobile');
    const setOpen = open => {
      if(!open) saveScroll(mobileNav,'mobile');
      overlay.hidden = !open;
      document.body.classList.toggle('admin-side-menu-open', open);
      button.setAttribute('aria-expanded', String(open));
      button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      if (open) { restoreScroll(mobileNav,'mobile'); requestAnimationFrame(() => closeButton?.focus({preventScroll:true})); }
      else button.focus({preventScroll:true});
    };

    button.addEventListener('click', () => setOpen(true));
    closeButton?.addEventListener('click', () => setOpen(false));
    overlay.addEventListener('click', event => {
      if (event.target === overlay) setOpen(false);
    });
    overlay.addEventListener('click', event => {
      if (event.target.closest('a[href]')) {
        saveScroll(mobileNav,'mobile');
        if(workspace)setOpen(false);else document.body.classList.remove('admin-side-menu-open');
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !overlay.hidden) setOpen(false);
    });
  }

  function applyAdminShell() {
    const meta = pageMeta[page] || { title:'Admin', active:'more' };

    document.querySelectorAll('meta[name="apple-mobile-web-app-title"]').forEach(el => {
      el.setAttribute('content','Steady Hands Admin');
    });

    document.title = pageTitle() + ' • Steady Hands Admin';

    const h1 = document.querySelector('.topbar h1, .call-topbar h1');
    if (h1 && !workspace) h1.textContent = pageTitle();

    document.querySelectorAll('.bottom-nav').forEach(el => {
      el.innerHTML = nav(meta.active);
    });

    // Terms also opens as public content inside the sign-in agreement iframe;
    // only the standalone admin view receives the application layout.
    if(!workspace)prepareTerms();
    document.body.classList.add('admin-app-shell');
    syncWorkspaceChrome();
    // Desktop rail is a separate fixed scroll region from the main .app.
    if (!document.querySelector('.admin-desktop-sidebar')) {
      const rail = document.createElement('aside');
      rail.className = 'admin-desktop-sidebar sh-icon-rail';
      rail.setAttribute('aria-label', 'Admin pages');
      rail.innerHTML = '<div class="admin-desktop-brand"><a href="index.html" class="nav-item sh-rail-brand" aria-label="Steady Hands overview"><img src="assets/logo.png" alt="Steady Hands Operations" width="48" height="48"></a></div><nav class="admin-desktop-links" aria-label="Admin sections">'+railNav()+'</nav>'+accountFooter()+'<div class="sh-rail-flyouts">'+railPanels()+'</div>';
      document.body.insertBefore(rail, document.body.firstChild);
      document.body.classList.add('sh-icon-rail-enabled');
      bindNav(rail.querySelector('.admin-desktop-links'),'desktop');
      desktopRail=bindRail(rail);
      rail.querySelector('.admin-nav-footer')?.addEventListener('click',()=>saveScroll(rail.querySelector('.admin-desktop-links'),'desktop'));
    }
    installMobileSideMenu();
    if(!workspace)mountEmailShortcut(document.querySelector('.topbar .topbar-row'));
    syncVaultNav();
    const installBooking=()=>{if(!document.getElementById('bookingAlertScript')){
      const script=document.createElement('script');script.id='bookingAlertScript';script.src='admin-booking-alerts.js?v=20261229-support-workspace-v8';document.body.appendChild(script);
    }};
    if(!document.getElementById('adminAlertScript')){
      const script=document.createElement('script');script.id='adminAlertScript';script.src='admin-alerts.js?v=20261230-category-hubs-v1';script.onload=installBooking;script.onerror=installBooking;document.body.appendChild(script);
    }else installBooking();

    // The separate admin app never originates outbound calls.
    document.querySelectorAll('.call-controls, .call-btn').forEach(el => {
      if (page === 'call.html') el.hidden = true;
    });

    window.lucide?.createIcons();
    writeNavState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyAdminShell);
  } else {
    applyAdminShell();
  }
})();


