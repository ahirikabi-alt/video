const $=id=>document.getElementById(id), say=t=>$('msg').textContent=t;
const SIZE=1<<20, PART=16000;
let pc,ch,stream,files=[],jobs={},nextId=1;
navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).then(()=>say('Ready offline. Which device is this?'));

async function camera(){
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1280}}});
}
// Keep only what is needed to connect, so the QR code stays small
function pack(d){
  const get=k=>d.sdp.match(new RegExp('a='+k+':(.*)'))[1].trim();
  const fp=btoa(String.fromCharCode(...get('fingerprint').split(' ')[1].split(':').map(h=>parseInt(h,16))));
  const addr=[...d.sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gi)]
    .filter(m=>!m[1].includes(':')).slice(0,4).map(m=>m[1]+':'+m[2]);
  return [d.type[0],get('ice-ufrag'),get('ice-pwd'),fp,addr.join(',')].join(' ');
}
function unpack(text){
  const [t,ufrag,pwd,fp,addr]=text.split(' ');
  const hex=[...atob(fp)].map(c=>c.charCodeAt(0).toString(16).padStart(2,'0').toUpperCase()).join(':');
  const lines=['v=0','o=- 1 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0','a=mid:0',
    'a=ice-ufrag:'+ufrag,'a=ice-pwd:'+pwd,'a=fingerprint:sha-256 '+hex,
    'a=setup:'+(t==='o'?'actpass':'active'),'a=sctp-port:5000','a=max-message-size:262144',
    ...addr.split(',').filter(Boolean).map((a,i)=>{const [ip,port]=a.split(':');return `a=candidate:${i+1} 1 udp ${2122260223-i} ${ip} ${port} typ host`;})];
  return {type:t==='o'?'offer':'answer',sdp:lines.join('\r\n')+'\r\n'};
}
function showQR(desc){
  const q=qrcode(0,'L'); q.addData(pack(desc)); q.make();
  $('qr').innerHTML=q.createImgTag(8,32); $('qr').style.display='block';
}
function scan(){
  const v=$('cam'),c=document.createElement('canvas'),x=c.getContext('2d');
  v.srcObject=stream; v.style.display='block'; v.play();
  return new Promise(done=>(function tick(){
    if(v.videoWidth){
      c.width=v.videoWidth;c.height=v.videoHeight;x.drawImage(v,0,0);
      const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);
      if(r){v.style.display='none';return done(unpack(r.data));}
    }
    requestAnimationFrame(tick);
  })());
}
const gathered=()=>new Promise(r=>{
  if(pc.iceGatheringState==='complete')return r();
  pc.onicegatheringstatechange=()=>pc.iceGatheringState==='complete'&&r();
  setTimeout(r,3000);
});
function ready(channel,onMessage,onOpen){
  ch=channel; ch.binaryType='arraybuffer'; ch.onmessage=onMessage;
  ch.onopen=()=>{stream.getTracks().forEach(t=>t.stop());$('qr').style.display='none';onOpen();};
  ch.onclose=()=>say('Disconnected. Reload both pages.');
}

$('isPhone').onclick=async()=>{
  $('start').hidden=true; await camera(); pc=new RTCPeerConnection();
  pc.ondatachannel=e=>ready(e.channel,serve,()=>{say('Connected. Keep this page open and the screen on.');$('pick').hidden=false;navigator.wakeLock?.request('screen');});
  say('Point the camera at the Chromebook code.');
  await pc.setRemoteDescription(await scan());
  await pc.setLocalDescription(await pc.createAnswer()); await gathered();
  showQR(pc.localDescription); say('Now let the Chromebook scan this code.');
};
$('isBook').onclick=async()=>{
  $('start').hidden=true; await camera(); pc=new RTCPeerConnection();
  ready(pc.createDataChannel('v'),receive,()=>{say('Connected. On the phone, tap Share videos.');$('next').hidden=true;});
  await pc.setLocalDescription(await pc.createOffer()); await gathered();
  showQR(pc.localDescription); say('Scan this with the phone, then press the button below.');
  $('next').hidden=false;
  $('next').onclick=async()=>{$('qr').style.display='none';say("Hold the phone's code up to the camera.");await pc.setRemoteDescription(await scan());say('Connecting…');};
};

// Phone: send the list and the requested pieces
$('files').onchange=e=>{
  files=[...e.target.files];
  ch.send(JSON.stringify(files.map(f=>({name:f.name,size:f.size,type:f.type}))));
  say(files.length+' video(s) shared.');
};
async function serve(e){
  const {id,file,start,end}=JSON.parse(e.data);
  const data=new Uint8Array(await files[file].slice(start,end).arrayBuffer());
  for(let i=0;i<data.length;i+=PART){
    const part=data.subarray(i,i+PART), m=new Uint8Array(part.length+4);
    new DataView(m.buffer).setUint32(0,id); m.set(part,4); ch.send(m);
  }
}

// Chromebook: show the list, collect pieces, answer the service worker
let list=[];
function receive(e){
  if(typeof e.data==='string'){
    list=JSON.parse(e.data); $('list').innerHTML='';
    list.forEach((f,i)=>{const b=document.createElement('button');b.textContent=f.name;
      b.onclick=()=>{const p=$('player');p.hidden=false;p.src='video/'+i+'?'+Date.now();p.play();};$('list').append(b);});
    return say('Pick a video.');
  }
  const id=new DataView(e.data).getUint32(0), j=jobs[id];
  j.buf.set(new Uint8Array(e.data,4),j.got); j.got+=e.data.byteLength-4;
  if(j.got===j.buf.length){delete jobs[id];j.done(j.buf.buffer);}
}
navigator.serviceWorker.onmessage=e=>{
  const {file,start}=e.data, port=e.ports[0], f=list[file];
  if(!f)return;
  const end=Math.min(start+SIZE,f.size), id=nextId++;
  jobs[id]={buf:new Uint8Array(end-start),got:0,done:b=>port.postMessage({body:b,end,size:f.size,type:f.type},[b])};
  ch.send(JSON.stringify({id,file,start,end}));
};
