const cacheName = "family-os-shell-v2";
const shell = ["/","/app.js","/style.css","/manifest.webmanifest","/icon-192.png","/icon-512.png"];
self.addEventListener("install",event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith("family-os-shell-")&&key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=="GET"||url.origin!==self.location.origin||(!shell.includes(url.pathname)&&event.request.mode!=="navigate")) return;
  event.respondWith(fetch(event.request).catch(()=>caches.match(event.request.mode==="navigate" ? "/" : url.pathname).then(hit=>hit || Response.error())));
});
self.addEventListener("push",event=>{
  let payload={};
  try {payload=event.data?.json()||{};} catch {}
  event.waitUntil(self.registration.showNotification(payload.title||"我的小家",{body:payload.body||"你有一条家庭事项提醒",tag:payload.tag||"family-reminder",icon:"/icon-192.png",data:{path:"/"}}));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(windows=>{
    const ready=windows.find(window=>window.url.startsWith(self.location.origin+"/"));
    return ready ? ready.focus() : self.clients.openWindow("/");
  }));
});
