const NAME='share-v4';
const APP=['./','index.html','app.js','https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js','https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'];
self.oninstall=e=>e.waitUntil(caches.open(NAME).then(c=>c.addAll(APP.map(u=>new Request(u,{cache:'reload',mode:'cors'})))).then(()=>skipWaiting()));
// Remove only this app's old copies
self.onactivate=e=>e.waitUntil(Promise.all(['v1','v2','share-v3'].map(n=>caches.delete(n))).then(()=>clients.claim()));
self.onfetch=e=>{
  const m=new URL(e.request.url).pathname.match(/\/video\/(\d+)$/);
  e.respondWith(m?media(e,+m[1]):caches.open(NAME).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)));
};
async function media(e,file){
  const start=Number(/bytes=(\d+)/.exec(e.request.headers.get('range'))?.[1]||0);
  const page=await clients.get(e.clientId)||(await clients.matchAll())[0];
  const d=await new Promise(done=>{const c=new MessageChannel();c.port1.onmessage=ev=>done(ev.data);page.postMessage({file,start},[c.port2]);});
  return new Response(d.body,{status:206,headers:{'Content-Type':d.type,'Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${d.end-1}/${d.size}`,'Content-Length':d.body.byteLength}});
}
