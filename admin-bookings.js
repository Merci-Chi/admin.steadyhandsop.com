(() => {
'use strict';
const ZONE='America/Los_Angeles', TABLE='sh_consultation_bookings';
const $=q=>document.querySelector(q);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const today=new Date(), view={year:today.getFullYear(),month:today.getMonth(),selected:'',period:'month',status:'all',search:''};
let entries=[],busy=false,opened=null,loaded=false,initialized=false,seenBookingIds=null,checkingNotices=false,initialMonthLocated=false;
const fmtParts=(value,zone=ZONE)=>{
 const p=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
 return Object.fromEntries(p.filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
};
const dateKey=value=>{const p=fmtParts(value);return `${p.year}-${pad(p.month)}-${pad(p.day)}`};
const formatTime=value=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,weekday:'short',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(value));
const timeOnly=value=>new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'}).format(new Date(value));
const monthName=()=>new Date(view.year,view.month,1).toLocaleDateString('en-US',{month:'long',year:'numeric'});
const monthKey=()=>`${view.year}-${pad(view.month+1)}`;
const activeRows=()=>entries.filter(r=>view.status==='all'||r.status===view.status).filter(r=>{
 if(!view.search)return true;
 const q=view.search;return [r.business_name,r.customer_name,r.customer_email,r.customer_phone,JSON.stringify(r.services||[])].some(s=>String(s??'').toLowerCase().includes(q));
});
function setMessage(message=''){$('#bkMessage').textContent=message;}

function showBookingToast(message){
 const box=$('#bkToast');
 if(!box)return;
 box.textContent=message;
 box.hidden=false;
 clearTimeout(showBookingToast.timeout);
 showBookingToast.timeout=setTimeout(()=>{box.hidden=true;},5000);
}
function updateBookingNotificationControl(){
 const btn=$('#bkNotify');
 if(!btn)return;
 const enabled='Notification' in window&&Notification.permission==='granted'&&localStorage.getItem('sh-bookings-alerts')==='yes';
 btn.textContent=enabled?'Notifications on':'Enable notifications';
 btn.setAttribute('aria-pressed',String(enabled));
}
async function enableBookingNotifications(){
 if(!('Notification' in window)){showBookingToast('This browser does not support notifications. In-app alerts still work.');return;}
 if(Notification.permission==='granted'&&localStorage.getItem('sh-bookings-alerts')==='yes'){
  localStorage.setItem('sh-bookings-alerts','no');updateBookingNotificationControl();showBookingToast('Browser notifications disabled.');return;
 }
 if(Notification.permission==='denied'){showBookingToast('Notifications are blocked. Enable them in your browser settings.');return;}
 try{
  const permission=await Notification.requestPermission();
  localStorage.setItem('sh-bookings-alerts',permission==='granted'?'yes':'no');
  updateBookingNotificationControl();
  showBookingToast(permission==='granted'?'Browser notifications enabled while Admin is open.':'Notifications not enabled.');
 }catch(error){console.warn(error);showBookingToast('Unable to enable notifications.');}
}
async function sendBookingNotification(count){
 if(!('Notification' in window)||Notification.permission!=='granted'||localStorage.getItem('sh-bookings-alerts')!=='yes')return;
 const title=count===1?'New booking received':count+' new bookings received';
 const options={body:'Open Steady Hands Admin to review.',tag:'steadyhands-new-booking',icon:'images/icon-192.png',data:{url:'bookings.html'}};
 try{
  const registration='serviceWorker' in navigator?await navigator.serviceWorker.getRegistration():null;
  if(registration&&registration.showNotification)await registration.showNotification(title,options);
  else new Notification(title,options);
 }catch(error){console.warn('Booking browser notification failed',error);}
}
async function checkNewBookings(){
 if(checkingNotices||document.hidden||!window.steadyHandsAdminSession)return;
 checkingNotices=true;
 try{
  const result=await window.steadyHandsCRMClient.from(TABLE).select('id,created_at').order('created_at',{ascending:false}).limit(100);
  if(result.error)throw result.error;
  const list=result.data||[];
  const latest=new Set(list.map(item=>String(item.id)));
  if(seenBookingIds!==null){
   const added=list.filter(item=>!seenBookingIds.has(String(item.id))).length;
   if(added){
    showBookingToast(added===1?'New booking request received!':added+' new booking requests received!');
    sendBookingNotification(added);
    if(!busy)load(true);
   }
  }
  seenBookingIds=latest;
 }catch(error){console.warn('Could not check booking notifications',error);}
 finally{checkingNotices=false;}
}

function updateStats(){
 const scoped=entries.filter(r=>view.period==='all'||dateKey(r.start_at).startsWith(monthKey()));const now=Date.now(),valid=scoped.filter(r=>!['cancelled','declined'].includes(r.status));
 const stats=[valid.filter(r=>Date.parse(r.start_at)>=now).length,scoped.filter(r=>r.status==='submitted').length,scoped.filter(r=>r.status==='confirmed').length];
 $('#bkStats').innerHTML=(view.period==='all'?['Upcoming (all time)','Submitted (all time)','Confirmed (all time)']:['Upcoming this month','Submitted this month','Confirmed this month']).map((label,i)=>`<div class="bk-stat"><small>${label}</small><strong>${stats[i]}</strong></div>`).join('');
}
function renderCalendar(){
 $('#bkMonthTitle').textContent=monthName();
 const start=new Date(view.year,view.month,1),length=new Date(view.year,view.month+1,0).getDate(),offset=start.getDay();
 const counts=new Map(),pending=new Map();
 activeRows().forEach(r=>{const k=dateKey(r.start_at);counts.set(k,(counts.get(k)||0)+1);if(r.status==='submitted')pending.set(k,(pending.get(k)||0)+1)});
 const localToday=dateKey(new Date()),cells=[];
 for(let i=0;i<offset;i++)cells.push('<span class="bk-day" aria-hidden="true"></span>');
 for(let day=1;day<=length;day++){
  const k=`${monthKey()}-${pad(day)}`,n=counts.get(k)||0;
  cells.push(`<button type="button" class="bk-day ${view.selected===k?'is-selected':''} ${localToday===k?'is-today':''}" data-bk-day="${k}" aria-pressed="${view.selected===k}"><span class="bk-day-num">${day}</span>${n?`<span class="bk-day-count">${n} booking${n===1?'':'s'}</span>`:''}${pending.get(k)?`<span class="bk-day-pending">${pending.get(k)} new</span>`:''}</button>`);
 }
 const remainder=(7-(offset+length)%7)%7;for(let i=0;i<remainder;i++)cells.push('<span class="bk-day" aria-hidden="true"></span>');
 $('#bkCalendar').innerHTML=cells.join('');
 $('#bkCalendar').querySelectorAll('[data-bk-day]').forEach(b=>b.addEventListener('click',()=>{view.selected=b.dataset.bkDay===view.selected?'':b.dataset.bkDay;render();}));
}
function bookingCard(r){
 const details=(Array.isArray(r.services)?r.services:[]).map(x=>typeof x==='string'?x:(x.title||x.id||'')).filter(Boolean).join(', ')||'General consultation';
 return `<button type="button" class="bk-entry" data-booking-id="${escape(r.id)}">
  <div class="bk-entry-top"><strong>${escape(r.business_name||r.customer_name)}</strong><span class="bk-status ${escape(r.status)}">${escape(r.status)}</span></div>
  <small>${escape(r.customer_name)} · ${escape(r.customer_email)}</small>
  <small>${escape(details)}</small>
  <div class="bk-entry-foot"><strong>${escape(formatTime(r.start_at))}</strong><small>View details →</small></div>
 </button>`;
}
function renderList(){
 let rows=activeRows().filter(r=>view.period==='all'||dateKey(r.start_at).startsWith(monthKey()));
 if(view.selected)rows=rows.filter(r=>dateKey(r.start_at)===view.selected);
 rows.sort((a,b)=>Date.parse(a.start_at)-Date.parse(b.start_at));
 $('#bkListTitle').textContent=view.selected?new Date(view.selected+'T12:00:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}):view.period==='all'?'All bookings — all time':'All bookings — '+monthName();
 $('#bkListSubtitle').textContent=rows.length+` booking${rows.length===1?'':'s'}`+(view.selected?' on this day':view.period==='all'?' across all dates':' this month');
 $('#bkClearDay').hidden=!view.selected;
 $('#bkList').innerHTML=rows.map(bookingCard).join('')||(view.selected?'<p class="bk-empty">No bookings on this date. Select <strong>Show month</strong> to see other dates.</p>':'<p class="bk-empty">No bookings visible for this period. If Supabase SQL Editor shows bookings, verify this admin account has permission to read the booking table.</p>');
 $('#bkList').querySelectorAll('[data-booking-id]').forEach(btn=>btn.addEventListener('click',()=>openBooking(btn.dataset.bookingId)));
}
function render(){renderCalendar();renderList();updateStats();window.lucide?.createIcons();}
let deepBooking=new URLSearchParams(location.search).get('record');
async function load(silent=false){
 if(!window.steadyHandsAdminSession||busy)return;
 busy=true;$('#bkRefresh').disabled=true;
 if(!silent)setMessage('Loading bookings…');
 try{
  // Query all stored bookings rather than only the displayed calendar month.
  // This lets new admins find appointments even if they fall in a future month.
  const data=[];for(let offset=0;;){const page=await window.steadyHandsCRMClient.from(TABLE).select('id,created_at,start_at,end_at,timezone,services,business_name,customer_name,customer_email,customer_phone,customer_notes,status').order('start_at',{ascending:true}).order('id').range(offset,offset+499);if(page.error)throw page.error;if(!page.data?.length)break;data.push(...page.data);offset+=page.data.length;}
  const all=data.filter(r=>r.start_at && !Number.isNaN(Date.parse(r.start_at)));
  if(!initialMonthLocated && all.length){
   const currentlyVisible=all.some(r=>dateKey(r.start_at).startsWith(monthKey()));
   if(!currentlyVisible){
    const upcoming=all.find(r=>Date.parse(r.start_at)>=Date.now())||all[all.length-1];
    const p=fmtParts(upcoming.start_at);
    view.year=p.year;view.month=p.month-1;view.selected='';
   }
  }
  initialMonthLocated=true;
  entries=all;
  loaded=true;render();
  if(deepBooking){const target=entries.find(r=>String(r.id)===deepBooking);if(target){const p=fmtParts(target.start_at);view.year=p.year;view.month=p.month-1;view.selected='';render();openBooking(target.id)}deepBooking=null}
  if(!all.length){
   setMessage('No bookings are visible to this admin login. If SQL Editor shows bookings, the authenticated ADMIN SELECT policy or GRANT is missing. See the booking permissions setup.');
  }else if(!entries.length){
   setMessage(all.length+' saved booking(s) found, but none in '+monthName()+'. Use the month arrows to navigate.');
  }else if(!silent){
   setMessage((view.period==='all'?all.length:all.filter(r=>dateKey(r.start_at).startsWith(monthKey())).length)+' booking(s) displayed; '+all.length+' total visible to this admin account. Auto-refresh is on.');
  }
 }catch(error){
  console.error('Bookings failed to load',error);
  $('#bkList').innerHTML='<p class="bk-empty">Unable to load bookings. Check the admin account permissions.</p>';
  setMessage('Database request failed ('+(error.code||'unknown')+'). Check authenticated SELECT grants, RLS policies and the bookings table.');
 }finally{busy=false;$('#bkRefresh').disabled=false;}
}
function row(label,value,html=false){return `<div class="bk-detail-row"><span>${escape(label)}</span><strong>${html?value:escape(value||'—')}</strong></div>`;}
function openBooking(id){
 const r=entries.find(x=>x.id===id);if(!r)return;opened=id;
 const services=(Array.isArray(r.services)?r.services:[]).map(s=>typeof s==='string'?s:s?.title||s?.id||'').filter(Boolean);
 const mail=String(r.customer_email||''),phone=String(r.customer_phone||'');
 const safeMail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)?`<a href="mailto:${encodeURIComponent(mail)}">${escape(mail)}</a>`:escape(mail);
 const safePhone=phone.replace(/[^+\d]/g,'');const phoneLink=safePhone?`<a href="tel:${escape(safePhone)}">${escape((window.SHPhone?.format||String)(phone))}</a>`:escape((window.SHPhone?.format||String)(phone));
 $('#bkDrawerBody').innerHTML=`<div class="bk-details">
  ${row('Business',r.business_name)}${row('Customer',r.customer_name)}
  ${row('Appointment (Pacific)',formatTime(r.start_at))}
  ${row('Requested timezone',r.timezone)}
  ${row('Services',services.join('\n')||'General consultation')}
  ${row('Email',safeMail,true)}${row('Phone',phoneLink,true)}
  ${row('Notes',r.customer_notes||'None')}
  ${row('Requested on',formatTime(r.created_at))}
  <div class="bk-detail-actions"><label>Booking status<select id="bkEditStatus"><option value="submitted">Submitted</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option><option value="declined">Declined</option></select></label>
  <button id="bkSaveStatus" type="button">Save status</button><p id="bkDetailMessage" class="bk-detail-message" role="status"></p></div>
 </div>`;
 window.SHClientLinks?.mount($('#bkDrawerBody'),{type:'sh_consultation_bookings',id:r.id});
 window.SHContextEmail?.mount($('#bkDrawerBody'),{source:'manual',id:mail,email:mail,name:r.customer_name,company:r.business_name,phone},'bookings.html');
 $('#bkEditStatus').value=r.status;
 $('#bkSaveStatus').addEventListener('click',saveStatus);
 $('#bkOverlay').hidden=false;document.body.style.overflow='hidden';window.lucide?.createIcons();
 $('#bkEditStatus').focus();
}
function closeBooking(){$('#bkOverlay').hidden=true;opened=null;document.body.style.overflow='';}
async function saveStatus(){
 const r=entries.find(x=>x.id===opened);if(!r)return;
 const next=$('#bkEditStatus').value;if(!['submitted','confirmed','cancelled','declined'].includes(next))return;
 if(next===r.status){$('#bkDetailMessage').textContent='No changes to save.';return;}
 const btn=$('#bkSaveStatus');btn.disabled=true;$('#bkDetailMessage').textContent='Saving…';
 try{
  const {data,error}=await window.steadyHandsCRMClient.from(TABLE).update({status:next,updated_at:new Date().toISOString()}).eq('id',r.id).eq('status',r.status).select('id,status').maybeSingle();
  if(error)throw error;
  if(!data)throw new Error('This booking was changed by someone else. Refresh the page.');
  r.status=data.status;render();showBookingToast('Booking status saved.');window.dispatchEvent(new CustomEvent('steadyhands:booking-status-saved'));$('#bkDetailMessage').textContent='Booking saved. Check Email Center for any enabled booking automations.';
 }catch(error){console.error('Unable to update booking',error);$('#bkDetailMessage').textContent=error.message||'Could not save the booking status.';}finally{btn.disabled=false;}
}
function init(){
 if(!window.steadyHandsAdminSession||initialized)return;
 initialized=true;
 if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js',{scope:'./',updateViaCache:'none'}).catch(console.warn);
 $('#bkNotify').addEventListener('click',enableBookingNotifications);
 updateBookingNotificationControl();
 setInterval(()=>{if(!document.hidden)load(true);},20000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)load(true);});
 window.addEventListener('steadyhands:bookings-changed',()=>load(true));
 $('#bkPrev').addEventListener('click',()=>move(-1));
 $('#bkNext').addEventListener('click',()=>move(1));
 $('#bkToday').addEventListener('click',()=>{const d=new Date();view.year=d.getFullYear();view.month=d.getMonth();view.selected='';initialMonthLocated=true;load();});
 $('#bkRefresh').addEventListener('click',()=>load());
 $('#bkClearDay').addEventListener('click',()=>{view.selected='';render();});
 $('#bkSearch').addEventListener('input',event=>{view.search=event.target.value.trim().toLowerCase();render();});
 $('#bkPeriod').addEventListener('change',event=>{view.period=event.target.value;view.selected='';render();});
 $('#bkStatus').addEventListener('change',event=>{view.status=event.target.value;render();});
 document.querySelectorAll('[data-bk-close]').forEach(el=>el.addEventListener('click',closeBooking));
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('#bkOverlay').hidden)closeBooking();});
 load();
}
function move(amount){const d=new Date(view.year,view.month+amount,1);view.year=d.getFullYear();view.month=d.getMonth();view.selected='';initialMonthLocated=true;entries=[];render();load();}
window.addEventListener('steadyhands:admin-ready',init);
if(window.steadyHandsAdminSession)init();
})();