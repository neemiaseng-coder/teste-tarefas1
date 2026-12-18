const CACHE='financeiro-familiar-v70';
const CORE=['./','./index.html','./manifest.webmanifest','./icon.svg','./styles/banking.css','./styles/pro.css','./fonts/figtree.woff2','./fonts/inter.woff2','./fonts/sora.woff2','./fonts/nunito-sans.woff2','./fonts/source-sans-3.woff2','./fonts/poppins-400.woff2','./fonts/poppins-500.woff2','./fonts/poppins-600.woff2','./fonts/poppins-700.woff2','./js/dialog.js','./js/analytics.js','./js/installments.js','./js/ui-icons.js','./js/app-update.js','./js/header-ui.js','./js/goals.js','./js/upcoming.js','./js/schedule.js','./js/navigation.js','./js/sharing.js','./js/lunex-install.js','./brand/lunex-mark-256.png','./brand/word-L-dark.png','./brand/word-UNE-dark.png','./brand/word-X-dark.png','./fonts/plus-jakarta-sans-latin-wght-normal.woff2','./styles/sharing.css','./styles/lunex.css','./brand/lunex-mark-128.png','./icons/app2-180.png','./icons/app2-192.png','./icons/app2-512.png','./icons/app2-maskable-512.png','./icons/lx-192.png','./icons/lx-512.png','./icons/lx-maskable-512.png','./icons/lx-apple-180.png','./icons/app-192.png','./icons/app-512.png','./icons/app-maskable-512.png','./icons/app-apple-180.png','./access/lunex-access.js','./access/lunex-access.css','./brand/lunex-word-dark.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('financeiro-familiar-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const request=event.request;
 const url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==location.origin)return;
 if(request.mode==='navigate'||url.pathname.endsWith('/index.html')||url.pathname.endsWith('/')||/\.(?:js|css|webmanifest)$/.test(url.pathname)){
  event.respondWith(fetch(request).then(response=>{
   if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}
   return response;
  }).catch(()=>caches.match(request).then(hit=>hit||caches.match(url.origin+url.pathname)).then(hit=>hit||(request.mode==='navigate'?caches.match('./index.html'):Response.error()))));
  return;
 }
 event.respondWith(caches.match(request).then(hit=>hit||fetch(request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}
  return response;
 })));
});
