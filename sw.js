/* Steady Hands Admin service worker · compact-v2.
   HTML is revalidated; versioned static files may use the browser HTTP cache. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then(keys => Promise.all(keys.map(key => caches.delete(key))))
    ])
  );
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;

  // Do not force a full download of the shared CSS, scripts, or icons on
  // every page switch. Honor the HTTP cache for versioned static assets only.
  // HTML and unversioned resources still revalidate, and database/API traffic
  // never passes through this same-origin static resource policy.
  const staticAsset = /\.(?:css|js|png|svg|jpg|jpeg|webp|woff2?|ico)$/i.test(url.pathname);
  if(staticAsset && (url.searchParams.has('v')||/\.(?:png|svg|jpg|jpeg|webp|woff2?|ico)$/i.test(url.pathname))) {
    event.respondWith(fetch(request,{cache:'default'}));
  } else {
    event.respondWith(fetch(request,{cache:'no-cache'}));
  }
});

/* Clicking a displayed booking notification opens the existing PWA. */
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('bookings.html',self.registration.scope).href;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const match=windows.find(w=>w.url.startsWith(self.registration.scope));
    if(match){await match.focus();if(match.navigate)await match.navigate(target);return;}
    await self.clients.openWindow(target);
  })());
});
