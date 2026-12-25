// Keeps a copy of the game on the device, so it opens without a connection.
// Online, the page always comes fresh from the site, so updates arrive by themselves.
const CACHE='orchard-snake-v1';
const PAGE=new URL('./',self.location).href;
const FILES=[PAGE,'manifest.webmanifest','icons/icon-180.png','icons/icon-192.png','icons/icon-512.png'];
const FONT='https://fonts.googleapis.com/css2?family=Lilita+One&display=swap';

async function saveFont(cache){
  const css=await fetch(FONT);
  if(!css.ok)return;
  const text=await css.clone().text();
  await cache.put(FONT,css);
  await cache.addAll(text.match(/https:\/\/fonts\.gstatic\.com\/[^)'"]+/g)||[]);
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(FILES.map(f=>new Request(f,{cache:'reload'})));
  // The title font is a nicety: without it the game falls back to a system font
  await saveFont(cache).catch(()=>{});
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('orchard-snake-')&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));

// Fresh page if the network answers within 3 seconds, otherwise the saved one
async function openPage(e){
  const cache=await caches.open(CACHE);
  const net=fetch(e.request).then(async r=>{if(r.ok)await cache.put(PAGE,r.clone());return r});
  e.waitUntil(net.catch(()=>{}));
  const slow=new Promise(done=>setTimeout(done,3000)).then(()=>cache.match(PAGE)).then(saved=>saved||net);
  try{return await Promise.race([net,slow])}catch{return await cache.match(PAGE)||Response.error()}
}
async function savedFirst(request){
  const cache=await caches.open(CACHE),saved=await cache.match(request.url);
  if(saved)return saved;
  const r=await fetch(request);
  if(r.ok)await cache.put(request.url,r.clone());
  return r;
}
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  if(e.request.mode==='navigate'){if([PAGE,PAGE+'index.html'].includes(url.origin+url.pathname))e.respondWith(openPage(e))}
  else if(url.href.startsWith(PAGE)||/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname))e.respondWith(savedFirst(e.request));
});
