import {RELEASE} from './release.js';
const PREFIX='my-karaoke-shell-';
const CACHE=PREFIX+RELEASE;
const ASSETS=['./','./index.html','./app.js','./style.css','./texts.json','./domain.js','./storage.js','./backup.js','./csv.js','./pwa.js','./release.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];
const urls=new Set(ASSETS.map(asset=>new URL(asset,self.registration.scope).href));
// Install a complete version of the application; keep the active version if any asset fails.
self.addEventListener('install',event=>event.waitUntil((async()=>{
  try{const cache=await caches.open(CACHE);await cache.addAll([...urls].map(url=>new Request(url,{cache:'reload'})));}
  catch(error){await caches.delete(CACHE);throw error;}
})()));
// Retire only this application's old shell caches; user data remains in IndexedDB.
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));
// Activate an update only after the user requests it from the settings screen.
self.addEventListener('message',event=>{if(event.data?.type==='APPLY_UPDATE')self.skipWaiting();});
// Serve same-origin application assets offline, without caching user data or arbitrary network traffic.
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);if(url.origin!==self.location.origin)return;
  const key=url.origin+url.pathname;
  const isNavigation=event.request.mode==='navigate'&&url.href.startsWith(self.registration.scope);
  if(!isNavigation&&!urls.has(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(isNavigation?new URL('./index.html',self.registration.scope).href:key);
    return cached||fetch(event.request);
  })());
});
