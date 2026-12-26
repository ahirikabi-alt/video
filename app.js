const $=id=>document.getElementById(id), say=t=>$('msg').textContent=t;
const SIZE=1<<20, PART=16000;
let pc,ch,stream,mine=[],theirs=[],jobs={},nextId=1;
navigator.serviceWorker.register('sw.js');

// Small QR code: only the details needed to connect
function pack(d){
  const get=k=>d.sdp.match(new RegExp('a='+k+':(.*)'))[1].trim();
  const fp=btoa(String.fromCharCode(...get('fingerprint').split(' ')[1].split(':').map(h=>parseInt(h,16))));
  const addr=[...d.sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gi)].filter(m=>!m[1].includes(':')).slice(0,4).map(m=>m[1]+':'+m[2]);
  return [d.type[0],get('ice-ufrag'),get('ice-pwd'),fp,addr.join(',')].join(' ');
}
function unpack(text){
  const [t,u,p,fp,addr]=text.split(' ');
  const hex=[...atob(fp)].map(c=>c.charCodeAt(0).toString(16).padStart(2,'0').toUpperCase()).join(':');
  const sdp=['v=0','o=- 1 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0','m=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0','a=mid:0',
    'a=ice-ufrag:'+u,'a=ice-pwd:'+p,'a=fingerprint:sha-256 '+hex,'a=setup:'+(t==='o'?'actpass':'active'),'a=sctp-port:5000','a=max-message-size:262144',
    ...addr.split(',').filter(Boolean).map((a,i)=>{const [ip,port]=a.split(':');return `a=candidate:${i+1} 1 udp ${2122260223-i} ${ip} ${port} typ host`;})];
  return {type:t==='o'?'offer':'answer',sdp:sdp.join('\r\n')+'\r\n'};
}
function showQR(d){const q=qrcode(0,'L');q.addData(pack(d));q.make();$('qr').innerHTML=q.createImgTag(8,32);}
function scan(type){
  const v=$('cam'),c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});
  v.srcObject=stream;v.hidden=false;v.play();
  return new Promise(done=>(function tick(){
    if(v.videoWidth){
      c.width=v.videoWidth;c.height=v.videoHeight;x.drawImage(v,0,0);
      const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);
      if(r&&r.data.startsWith(type+' ')){v.hidden=true;return done(unpack(r.data));}
    }
    requestAnimationFrame(tick);
  })());
}
async function begin(){
  try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1280}}});}
  catch(e){say('Allow the camera for this page, then reload.');throw e;}
  $('start').hidden=true;$('pair').hidden=false;pc=new RTCPeerConnection();
}
const gathered=()=>new Promise(r=>{
  if(pc.iceGatheringState==='complete')return r();
  pc.onicegatheringstatechange=()=>pc.iceGatheringState==='complete'&&r();setTimeout(r,3000);
});
const awake=()=>navigator.wakeLock?.request('screen').catch(()=>{});
function ready(channel){
  ch=channel;ch.binaryType='arraybuffer';ch.onmessage=receive;
  ch.onopen=()=>{stream.getTracks().forEach(t=>t.stop());$('pair').hidden=true;$('main').hidden=false;say('Connected. Keep this page open on both devices.');awake();document.addEventListener('visibilitychange',awake);};
  ch.onclose=()=>say('Disconnected. Reload both pages to connect again.');
}
$('isPhone').onclick=async()=>{
  await begin();pc.ondatachannel=e=>ready(e.channel);
  $('hint').textContent='Point the camera at the Chromebook’s code.';
  await pc.setRemoteDescription(await scan('o'));
  await pc.setLocalDescription(await pc.createAnswer());await gathered();
  showQR(pc.localDescription);$('hint').textContent='Show this code to the Chromebook camera.';
};
$('isBook').onclick=async()=>{
  await begin();ready(pc.createDataChannel('f'));
  await pc.setLocalDescription(await pc.createOffer());await gathered();
  showQR(pc.localDescription);$('hint').textContent='1. Scan this with the phone. 2. Show the phone’s code to this camera.';
  await pc.setRemoteDescription(await scan('a'));$('hint').textContent='Connecting…';
};
$('dim').onclick=()=>$('black').hidden=false;
$('black').ondblclick=()=>$('black').hidden=true;

// Sharing
function row(box,name,size){
  const r=document.createElement('div');r.className='row';
  r.textContent=`${name} (${(size/1048576).toFixed(1)} MB)`;box.append(r);return r;
}
$('files').onchange=e=>{
  if(!mine.length)$('mine').textContent='';
  for(const f of e.target.files){mine.push(f);row($('mine'),f.name,f.size);}
  ch.send(JSON.stringify({list:mine.map(f=>({name:f.name,size:f.size,type:f.type}))}));
  e.target.value='';
};
async function receive(e){
  if(typeof e.data!=='string'){
    const id=new DataView(e.data).getUint32(0),j=jobs[id];
    j.buf.set(new Uint8Array(e.data,4),j.got);j.got+=e.data.byteLength-4;
    if(j.got===j.buf.length){delete jobs[id];j.done(j.buf.buffer);}
    return;
  }
  const m=JSON.parse(e.data);
  if(m.list){theirs=m.list;return draw();}
  const data=new Uint8Array(await mine[m.file].slice(m.start,m.end).arrayBuffer());
  for(let i=0;i<data.length;i+=PART){
    const part=data.subarray(i,i+PART),out=new Uint8Array(part.length+4);
    new DataView(out.buffer).setUint32(0,m.id);out.set(part,4);ch.send(out);
  }
}
const get=(file,start,end)=>new Promise(done=>{
  const id=nextId++;jobs[id]={buf:new Uint8Array(end-start),got:0,done};
  ch.send(JSON.stringify({id,file,start,end}));
});
function draw(){
  $('list').textContent='';
  theirs.forEach((f,i)=>{
    const r=row($('list'),f.name,f.size),bar=document.createElement('div');r.append(bar);
    const add=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=()=>fn(b);bar.append(b);};
    if(f.type.startsWith('video/')||f.type.startsWith('audio/'))add('▶ Play',()=>{const p=$('player');p.hidden=false;p.src=`video/${i}?${Date.now()}`;p.play();p.scrollIntoView();});
    add('⬇ Save',b=>save(f,i,b));
  });
}
async function save(f,i,button){
  let out;const parts=[];
  if(window.showSaveFilePicker){
    try{out=await(await showSaveFilePicker({suggestedName:f.name})).createWritable();}catch(e){return;}
  }
  button.disabled=true;
  try{
    for(let at=0;at<f.size;at+=SIZE){
      const piece=await get(i,at,Math.min(at+SIZE,f.size));
      out?await out.write(piece):parts.push(new Blob([piece]));
      button.textContent=`Saving ${Math.floor(at/f.size*100)}%`;
    }
    if(out)await out.close();
    else{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(parts,{type:f.type}));a.download=f.name;a.click();}
    button.textContent='✓ Saved';
  }catch(e){button.textContent='Failed. Tap to retry';}
  button.disabled=false;
}
navigator.serviceWorker.onmessage=async e=>{
  const {file,start}=e.data,f=theirs[file];if(!f)return;
  const end=Math.min(start+SIZE,f.size),body=await get(file,start,end);
  e.ports[0].postMessage({body,end,size:f.size,type:f.type},[body]);
};
