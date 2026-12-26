const APP=['./','index.html','app.js','https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js','https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'];
self.oninstall=e=>e.waitUntil(caches.open('v2').then(c=>c.addAll(APP.map(u=>new Request(u,{cache:'reload',mode:'cors'})))).then(()=>skipWaiting()));
self.onactivate=e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!=='v2').map(n=>caches.delete(n)))).then(()=>clients.claim()));
self.onfetch=e=>{
  const m=new URL(e.request.url).pathname.match(/\/video\/(\d+)$/);
  e.respondWith(m?video(e,+m[1]):caches.match(e.request).then(r=>r||fetch(e.request)));
};
async function video(e,file){
  const start=Number(/bytes=(\d+)/.exec(e.request.headers.get('range'))?.[1]||0);
  const page=await clients.get(e.clientId)||(await clients.matchAll())[0];
  const d=await new Promise(done=>{
    const c=new MessageChannel(); c.port1.onmessage=ev=>done(ev.data);
    page.postMessage({file,start},[c.port2]);
  });
  return new Response(d.body,{status:206,headers:{'Content-Type':d.type||'video/mp4','Accept-Ranges':'bytes',
    'Content-Range':`bytes ${start}-${d.end-1}/${d.size}`,'Content-Length':d.body.byteLength}});
}
