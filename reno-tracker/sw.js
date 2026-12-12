// 只缓存本工具的离线外壳；同一域名可能还承载其他独立工具。
const CACHE = 'reno-v2:' + self.registration.scope;
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
const URLS = new Set(ASSETS.map(path => new URL(path,self.registration.scope).href));
self.addEventListener('install', event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await cache.addAll(ASSETS.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event=>{
  event.waitUntil((async()=>{
    // 旧版共用名 reno-v1；只清理当前路径下的旧资源，不删除其他缓存。
    if((await caches.keys()).includes('reno-v1')){
      const legacy=await caches.open('reno-v1');
      await Promise.all([...URLS].map(url=>legacy.delete(url)));
      if(!(await legacy.keys()).length)await caches.delete('reno-v1');
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);url.search='';url.hash='';
  if(!URLS.has(url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try{
      const response=await fetch(event.request);
      if(response.ok && !response.redirected)await cache.put(url.href,response.clone()).catch(()=>{});
      if(response.ok || response.status<500)return response;
      return await cache.match(url.href) || response;
    }catch(e){
      return await cache.match(url.href) || Response.error();
    }
  })());
});
