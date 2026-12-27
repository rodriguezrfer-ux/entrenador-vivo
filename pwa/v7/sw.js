const C="entrenador-vivo-v7-boot";
// Solo URLs versionadas exactas: nunca servir index v7 con app/coach de otra versión.
const F=["./?v=6","index.html?v=6","app.js?v=6","coach.js?v=6","manifest.webmanifest?v=6","icon.svg?v=6"];
self.addEventListener("install",e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>clients.claim())));
self.addEventListener("fetch",e=>{if(e.request.method!=="GET")return;
 // Red primero y caché solo como respaldo exacto (coincidencia exacta: nada de mezclas).
 e.respondWith(fetch(e.request,{cache:"no-store"}).then(r=>{const cp=r.clone();
   if(r.ok)caches.open(C).then(c=>c.put(e.request,cp));return r})
  .catch(()=>caches.match(e.request).then(hit=>hit||(e.request.mode==="navigate"
    ?caches.match("index.html?v=6"):Response.error()))))});
