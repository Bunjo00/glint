/* Glint video editor module: timeline with clips, text and sound, plus export.
   Talks to the photo module only through window.Glint (toast, saveFile, getPhotos, onHide, onShow). */
{
const G=window.Glint;
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const cv=(w,h)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c};
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let uid=0;const nid=()=>++uid;
const fmt=s=>{s=Math.max(0,s);const m=Math.floor(s/60),r=s-m*60;return m+':'+(r<10?'0':'')+r.toFixed(1)};
const fmtS=s=>{const m=Math.floor(s/60),r=Math.round(s-m*60);return m+':'+(r<10?'0':'')+r};

/* ---------- mode switch (Photo / Video) ---------- */
function setMode(m){
  document.body.dataset.mode=m;$('#photoApp').hidden=m!=='photo';$('#videoApp').hidden=m!=='video';
  $$('.ph-only').forEach(b=>b.hidden=m!=='photo');$$('#modeSeg button').forEach(b=>b.classList.toggle('on',b.dataset.m===m));
  try{localStorage.setItem('glint.mode',m)}catch{}
  if(m==='video'){G.onHide();renderTL();drawFrame(T)}else{if(!exporting)stop();G.onShow()}
}
$('#modeSeg').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setMode(b.dataset.m)});

/* ---------- project state ---------- */
const vcan=$('#vcan'),x=vcan.getContext('2d');
let W=1280,H=720,aspect='16:9',quality=720;
let clips=[],texts=[],audios=[],sel=null,T=0,playing=false,exporting=false,pps=60;
let hist=[],fut=[],vbg='#000000';try{vbg=localStorage.getItem('glint.vbg')||'#000000'}catch{}
const ASPECTS={'16:9':[16,9],'9:16':[9,16],'1:1':[1,1],'4:5':[4,5]};
function setRes(){const[a,b]=ASPECTS[aspect],s=quality;if(a>=b){H=s;W=Math.round(s*a/b/2)*2}else{W=s;H=Math.round(s*b/a/2)*2}vcan.width=W;vcan.height=H;drawFrame(T)}
const clipLen=c=>c.kind==='video'?(c.out-c.in)/c.speed:c.len;
function layout(){let s=0;for(const c of clips){c.start=s;s+=clipLen(c)}return s}
function duration(){let m=layout();for(const t of texts)m=Math.max(m,t.start+t.len);for(const a of audios)m=Math.max(m,a.start+a.len);return m}
const clipAt=t=>clips.find(c=>t>=c.start&&t<c.start+clipLen(c))||null;
const find=(k,id)=>(k==='clip'?clips:k==='text'?texts:audios).find(o=>o.id===id);

/* history: top of hist is the current state */
const snap=()=>({clips:clips.map(c=>({...c})),texts:texts.map(t=>({...t})),audios:audios.map(a=>({...a}))});
function commit(){hist.push(snap());if(hist.length>80)hist.shift();fut=[];updUI();if(G.changed)G.changed()}
function restore(s){clips=s.clips.map(c=>({...c}));texts=s.texts.map(t=>({...t}));audios=s.audios.map(a=>({...a}));if(sel&&!find(sel.k,sel.id))sel=null;if(playing)startAudio(T);updUI();drawFrame(T)}
function undo(){if(hist.length<2)return;fut.push(hist.pop());restore(hist[hist.length-1])}
function redo(){if(!fut.length)return;const s=fut.pop();hist.push(s);restore(s)}
hist=[snap()];

/* ---------- audio graph ---------- */
let ac=null,master=null,recDest=null,srcs=[];
function ensureAC(){
  if(!ac){ac=new(window.AudioContext||window.webkitAudioContext)();master=ac.createGain();master.connect(ac.destination);try{recDest=ac.createMediaStreamDestination();master.connect(recDest)}catch{recDest=null}}
  if(ac.state==='suspended')ac.resume().catch(()=>{});return ac;
}
function stopAudio(){srcs.forEach(s=>{try{s.stop()}catch{}});srcs=[]}
function startAudio(t){
  stopAudio();if(!ac)return;const now=ac.currentTime+.04;
  for(const a of audios){
    const end=a.start+a.len;if(t>=end||a.mute)continue;
    const into=Math.max(0,t-a.start),when=now+Math.max(0,a.start-t),dur=a.len-into,s=ac.createBufferSource(),g=ac.createGain();
    s.buffer=a.buf;s.connect(g).connect(master);let off=a.in+into;
    if(a.loop){s.loop=true;s.loopStart=0;s.loopEnd=a.buf.duration;off=off%a.buf.duration}
    const vAt=q=>{let v=a.vol;if(a.fi>0&&q<a.fi)v*=q/a.fi;if(a.fo>0&&q>a.len-a.fo)v*=Math.max(0,(a.len-q)/a.fo);return v};
    g.gain.setValueAtTime(vAt(into),when);
    if(a.fi>0&&into<a.fi)g.gain.linearRampToValueAtTime(vAt(a.fi),when+(a.fi-into));
    if(a.fo>0){const fs=Math.max(into,a.len-a.fo);g.gain.setValueAtTime(vAt(fs),when+(fs-into));g.gain.linearRampToValueAtTime(0,when+dur)}
    try{s.start(when,Math.min(off,a.buf.duration-.001));s.stop(when+dur);srcs.push(s)}catch{}
  }
}

/* ---------- media ---------- */
const pool=$('#vPool');
function mkMedia(url,file){
  const v=document.createElement('video');v.src=url;v.preload='auto';v.playsInline=true;v.muted=false;pool.append(v);
  const m={el:v,url,file,g:null};ensureAC();
  try{const n=ac.createMediaElementSource(v);m.g=ac.createGain();n.connect(m.g).connect(master)}catch{m.g=null}
  v.addEventListener('seeked',()=>{if(!playing)drawFrame(T)});return m;
}
const once=(el,ev)=>new Promise((res,rej)=>{const ok=()=>{cl();res()},bad=()=>{cl();rej()},cl=()=>{el.removeEventListener(ev,ok);el.removeEventListener('error',bad)};el.addEventListener(ev,ok);el.addEventListener('error',bad)});
function thumbOf(src,sw,sh){const c=cv(160,90),t=c.getContext('2d'),k=Math.max(160/sw,90/sh);t.drawImage(src,(160-sw*k)/2,(90-sh*k)/2,sw*k,sh*k);return c.toDataURL('image/jpeg',.6)}
async function addVideo(f){
  const url=URL.createObjectURL(f),m=mkMedia(url,f);
  try{await once(m.el,'loadedmetadata')}catch{G.toast(`Your browser can't play ${f.name}`);return}
  const dur=m.el.duration;if(!isFinite(dur)||dur<=0){G.toast(`Could not read ${f.name}`);return}
  let thumb='';try{m.el.currentTime=Math.min(.5,dur/3);await once(m.el,'seeked');thumb=thumbOf(m.el,m.el.videoWidth,m.el.videoHeight);m.el.currentTime=0}catch{}
  clips.push({id:nid(),kind:'video',name:f.name.replace(/\.[^.]+$/,''),m,dur,in:0,out:dur,speed:1,vol:1,look:'',fit:'fill',thumb});
}
async function canvasFrom(f){const b=await createImageBitmap(f),k=Math.min(1,2400/Math.max(b.width,b.height)),c=cv(b.width*k,b.height*k);c.getContext('2d').drawImage(b,0,0,c.width,c.height);return c}
function addImageClip(c,name){clips.push({id:nid(),kind:'image',name:name||'Photo',img:c,len:3,kb:true,look:'',fit:'fill',thumb:thumbOf(c,c.width,c.height)})}
async function decode(f){ensureAC();const ab=await f.arrayBuffer();return await new Promise((res,rej)=>{const p=ac.decodeAudioData(ab,res,rej);if(p&&p.then)p.then(res,rej)})}
function addAudioBuf(buf,name,start,o={}){audios.push({id:nid(),name,buf,start:Math.max(0,start),in:0,len:o.len||buf.duration,vol:o.vol??1,fi:0,fo:0,loop:!!o.loop,kind:o.kind||'music',src:o.src||null})}
async function addFiles(files){
  ensureAC();let n=0;
  for(const f of files){
    const ty=f.type||'',nm=f.name.toLowerCase();
    try{
      if(ty.startsWith('video/')||/\.(mp4|webm|mov|m4v|mkv|ogv)$/.test(nm)){await addVideo(f);n++}
      else if(ty.startsWith('image/')||/\.(jpe?g|png|webp|gif|bmp|avif)$/.test(nm)){addImageClip(await canvasFrom(f),f.name.replace(/\.[^.]+$/,''));n++}
      else if(ty.startsWith('audio/')||/\.(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/.test(nm)){addAudioBuf(await decode(f),f.name.replace(/\.[^.]+$/,''),T,{src:{blob:f}});n++}
      else G.toast(`Skipped ${f.name}`);
    }catch{G.toast(`Could not open ${f.name}`)}
  }
  if(n){commit();drawFrame(T);G.toast(n===1?'Added to the timeline':`Added ${n} items to the timeline`)}
}
$('#vAdd').addEventListener('click',()=>$('#vFiles').click());$('#vEmptyAdd').addEventListener('click',()=>$('#vFiles').click());
$('#vFiles').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';addFiles(f)});
$('#vMusic').addEventListener('click',()=>$('#vAudioFile').click());
$('#vAudioFile').addEventListener('change',async e=>{const fs=[...e.target.files];e.target.value='';let n=0;for(const f of fs){try{addAudioBuf(await decode(f),f.name.replace(/\.[^.]+$/,''),T,{src:{blob:f}});n++}catch{G.toast(`Could not read the sound in ${f.name}`)}}if(n){commit();G.toast('Sound added at the playhead')}});
$('#vPhotos').addEventListener('click',()=>{const ps=G.getPhotos();if(!ps.length)return G.toast('Open some photos in Photo first');ps.forEach(p=>addImageClip(p.c,p.name));commit();drawFrame(T);G.toast(`Added ${ps.length} photo${ps.length>1?'s':''}`)});

/* ---------- looks & text styles ---------- */
const LOOKS=[['','Normal',''],['vivid','Vivid','saturate(1.45) contrast(1.1)'],['warm','Warm','sepia(.25) saturate(1.3) hue-rotate(-8deg)'],['cool','Cool','saturate(1.1) hue-rotate(12deg) brightness(1.03)'],['mono','Mono','grayscale(1) contrast(1.1)'],['noir','Noir','grayscale(1) contrast(1.55) brightness(.9)'],['vintage','Vintage','sepia(.5) contrast(.9) brightness(1.05) saturate(.8)'],['fade','Faded','contrast(.8) brightness(1.1) saturate(.7)'],['dreamy','Dreamy','brightness(1.1) saturate(1.25) blur(1.5px)']];
const lookF=k=>(LOOKS.find(l=>l[0]===k)||LOOKS[0])[2];
const TSTYLES={bold:{n:'Bold',font:'Anton',w:400,fill:'#ffffff',out:'#000000'},sub:{n:'Subtitle',font:'Outfit',w:600,fill:'#ffffff',box:true},neon:{n:'Neon',font:'Outfit',w:700,fill:'#ff4fd8',glow:true},hand:{n:'Handwritten',font:'Pacifico',w:400,fill:'#ffffff',shadow:true},pixel:{n:'Retro',font:'Press Start 2P',w:400,fill:'#ffe14d',out:'#1b1030'},clean:{n:'Clean',font:'Outfit',w:700,fill:'#ffffff',shadow:true}};
/* same effect list as photo layers, plus Typewriter for text */
const ANIMS=[...G.ANIM_LIST,['type','Typewriter']];
const ONCE=new Set(['pop','slide','fade','zoom']);
$('#vTStyles').innerHTML=Object.entries(TSTYLES).map(([k,s])=>`<button data-s="${k}" style="font-family:'${s.font}',sans-serif;font-weight:${s.w};color:${s.fill}${s.glow?`;text-shadow:0 0 10px ${s.fill}`:''}${s.out?`;-webkit-text-stroke:1px ${s.out}`:''}">${s.n}</button>`).join('');
$('#vTStyles').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const st=TSTYLES[b.dataset.s];
  const t={id:nid(),t:st.n==='Subtitle'?'Your subtitle here':'Your text',style:b.dataset.s,color:st.fill,size:b.dataset.s==='sub'?.055:b.dataset.s==='pixel'?.05:.09,x:.5,y:b.dataset.s==='sub'?.85:.5,start:T,len:3,anim:b.dataset.s==='sub'?'fade':'pop'};
  texts.push(t);select('text',t.id);commit();drawFrame(T);setTimeout(()=>{const a=$('#pT');if(a){a.focus();a.select()}},50)});

/* ---------- rendering ---------- */
const FILTER_OK=G.FILTER_OK;
function paintText(g,t,txt,st,fs){
  g.font=`${st.w} ${fs}px "${st.font}", sans-serif`;g.textAlign='center';g.textBaseline='middle';
  const full=t.t.split('\n'),lh=fs*1.18,w=Math.max(fs,...full.map(l=>g.measureText(l).width)),lines=txt.split('\n'),y0=-(full.length-1)*lh/2;
  if(st.box){const pd=fs*.35;g.fillStyle='rgba(0,0,0,.62)';g.beginPath();g.roundRect(-w/2-pd,y0-lh/2-pd*.4,w+pd*2,full.length*lh+pd*.8,fs*.25);g.fill()}
  if(st.glow){g.shadowColor=t.color;g.shadowBlur=fs*.6}
  if(st.shadow){g.shadowColor='rgba(0,0,0,.6)';g.shadowBlur=fs*.22;g.shadowOffsetY=fs*.06}
  if(st.out){g.lineJoin='round';g.lineWidth=fs*.14;g.strokeStyle=st.out;lines.forEach((l,i)=>g.strokeText(l,0,y0+i*lh));g.shadowColor='transparent'}
  g.fillStyle=t.color;lines.forEach((l,i)=>g.fillText(l,0,y0+i*lh));
  if(st.glow){g.shadowBlur=fs*.15;g.fillStyle='rgba(255,255,255,.75)';lines.forEach((l,i)=>g.fillText(l,0,y0+i*lh))}
  return{w,h:full.length*lh};
}
function drawText(t,lt){
  const st=TSTYLES[t.style]||TSTYLES.bold,fs=t.size*H;let txt=t.t;
  if(t.anim==='type')txt=txt.slice(0,Math.floor(Math.min(1,lt/Math.max(.5,t.len*.45))*txt.length));
  let m;
  if(t.anim&&t.anim!=='none'&&t.anim!=='type'&&G.FX[t.anim]){
    x.save();x.font=`${st.w} ${fs}px "${st.font}", sans-serif`;const full=t.t.split('\n'),bw=Math.max(fs,...full.map(l=>x.measureText(l).width))+fs,bh=full.length*fs*1.18+fs;x.restore();
    const S=Math.ceil(Math.hypot(bw,bh)*1.4),key=[S,t.t,t.style,t.color,fs].join('|');
    if(t._spk!==key){const c=cv(S,S),g=c.getContext('2d');g.translate(S/2,S/2);paintText(g,t,t.t,st,fs);t._sp=c;t._spP=G.prep(c);t._spk=key;t._fc=cv(S,S)}
    const p=ONCE.has(t.anim)?clamp(lt/t.len,0,.999):((lt/1.6*(t.aspd||1))%1),fg=t._fc.getContext('2d');fg.clearRect(0,0,S,S);G.FX[t.anim](fg,t._sp,p,S,S,.6,t._spP);
    x.drawImage(t._fc,t.x*W-S/2,t.y*H-S/2);m={w:bw-fs,h:bh-fs};
  }else{x.save();x.translate(t.x*W,t.y*H);m=paintText(x,t,txt,st,fs);x.restore()}
  t._bb={x:t.x*W-m.w/2,y:t.y*H-m.h/2,w:m.w,h:m.h};
}
function drawFrame(t){
  const vEnd=layout();x.fillStyle=vbg;x.fillRect(0,0,W,H);const c=clipAt(t)||(clips.length&&t>=vEnd&&t<=vEnd+.05?clips[clips.length-1]:null);
  if(c){
    const lt=t-c.start,L=clipLen(c),i=clips.indexOf(c);let a=1;
    if($('#vFade').checked){const f=Math.min(.35,L/3);if(i>0)a=Math.min(a,lt/f);if(i<clips.length-1)a=Math.min(a,(L-lt)/f)}
    const src=c.kind==='video'?c.m.el:c.img,sw=c.kind==='video'?src.videoWidth:src.width,sh=c.kind==='video'?src.videoHeight:src.height;
    if(sw&&(c.kind!=='video'||src.readyState>=2)){
      x.save();x.globalAlpha=clamp(a,0,1);if(FILTER_OK&&c.look)x.filter=lookF(c.look);
      let k=(c.fit==='fit'?Math.min:Math.max)(W/sw,H/sh),ox=0,oy=0;
      if(c.kind==='image'&&c.kb){const p=lt/L;k*=1+.12*p;ox=-W*.03*p;oy=-H*.02*p}
      x.drawImage(src,(W-sw*k)/2+ox,(H-sh*k)/2+oy,sw*k,sh*k);x.restore();
    }
  }
  for(const tx of texts)if(t>=tx.start&&t<tx.start+tx.len)drawText(tx,t-tx.start);else tx._bb=null;
  if(sel&&sel.k==='text'&&!playing){const tx=find('text',sel.id);if(tx&&tx._bb){x.save();x.strokeStyle='#ff5a36';x.lineWidth=Math.max(2,W/400);x.setLineDash([8,6]);const b=tx._bb;x.strokeRect(b.x-8,b.y-6,b.w+16,b.h+12);x.restore()}}
  $('#vEmpty').hidden=!!(clips.length||texts.length||audios.length);
}

/* ---------- playback ---------- */
let t0=0,raf=0,onEnd=null;
function syncVideos(pl){
  const a=clipAt(T),ai=clips.indexOf(a),nx=clips[ai+1];
  for(const c of clips){
    if(c.kind!=='video')continue;const v=c.m.el;
    if(c!==a){if(!v.paused)v.pause();if(c===nx&&Math.abs(v.currentTime-c.in)>.05&&!v.seeking)v.currentTime=c.in;continue}
    const exp=c.in+(T-c.start)*c.speed;v.playbackRate=c.speed;if(c.m.g)c.m.g.gain.value=c.vol;else v.volume=clamp(c.vol,0,1);
    if(pl){if(v.paused){if(Math.abs(v.currentTime-exp)>.08)v.currentTime=exp;v.play().catch(()=>{})}else if(Math.abs(v.currentTime-exp)>.3)v.currentTime=exp}
    else{if(!v.paused)v.pause();if(Math.abs(v.currentTime-exp)>.03)v.currentTime=exp}
  }
}
const playIcon='<svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><path d="M8 5v14l11-7z"/></svg>',pauseIcon='<svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
function updPlay(){$('#vPlay').innerHTML=playing?pauseIcon:playIcon;$('#vPlay').setAttribute('aria-label',playing?'Pause':'Play')}
function play(){const d=duration();if(d<=0)return G.toast('Add something to the timeline first');ensureAC();if(T>=d-.02)T=0;playing=true;t0=performance.now()-T*1000;startAudio(T);syncVideos(true);updPlay();tick()}
function stop(){playing=false;cancelAnimationFrame(raf);stopAudio();clips.forEach(c=>c.m&&c.m.el.pause());updPlay()}
function tick(){
  if(!playing)return;T=(performance.now()-t0)/1000;const d=duration();
  if(T>=d){T=d;stop();drawFrame(Math.max(0,d-.001));movePH();const f=onEnd;onEnd=null;if(f)f();return}
  syncVideos(true);drawFrame(T);movePH();if(exporting){$('#vProgBar').style.width=(T/d*100).toFixed(1)+'%';$('#vProgT').textContent=`Recording… ${fmt(T)} of ${fmt(d)}`}
  raf=requestAnimationFrame(tick);
}
function seek(t){T=clamp(t,0,Math.max(0,duration()));if(playing){t0=performance.now()-T*1000;startAudio(T);syncVideos(true)}else syncVideos(false);drawFrame(T);movePH()}
$('#vPlay').addEventListener('click',()=>{if(exporting)return;playing?stop():play()});

/* ---------- timeline ---------- */
const tl=$('#tl'),tlIn=$('#tlIn'),rows=$('#rows');
function lanes(items){const ends=[],out=[];[...items].sort((a,b)=>a.start-b.start).forEach(o=>{let l=ends.findIndex(e=>e<=o.start+.001);if(l<0){l=ends.length;ends.push(0)}ends[l]=o.start+o.len;out.push([o,l])});return{n:Math.max(1,ends.length),out}}
function itemEl(k,o,cls,left,width,label){
  const d=document.createElement('div');d.className='it '+cls+(sel&&sel.k===k&&sel.id===o.id?' sel':'');d.dataset.k=k;d.dataset.id=o.id;
  d.style.left=left+'px';d.style.width=Math.max(6,width)+'px';
  const s=document.createElement('span');s.textContent=label;d.append(s);
  const hl=document.createElement('div');hl.className='hl';const hr=document.createElement('div');hr.className='hr';d.append(hl,hr);return d;
}
function peaks(buf){if(buf._pk)return buf._pk;const d=buf.getChannelData(0),n=600,st=Math.floor(d.length/n)||1,p=new Float32Array(n);for(let i=0;i<n;i++){let m=0;for(let j=i*st;j<Math.min(d.length,(i+1)*st);j+=4){const v=Math.abs(d[j]);if(v>m)m=v}p[i]=m}return buf._pk=p}
function wave(a,w,h){const c=cv(Math.min(w,3000),h),g=c.getContext('2d'),p=peaks(a.buf),bd=a.buf.duration;g.fillStyle='#fff';
  for(let i=0;i<c.width;i++){let tt=a.in+(i/c.width)*a.len;if(a.loop)tt%=bd;if(tt>bd)break;const v=p[Math.min(p.length-1,Math.floor(tt/bd*p.length))]*a.vol;const hh=Math.max(1,v*h*.9);g.fillRect(i,(h-hh)/2,1,hh)}return c}
function renderTL(){
  const d=duration(),total=Math.max(d+6,20);tlIn.style.width=total*pps+'px';
  const step=pps>=100?1:pps>=50?2:pps>=25?5:10;let r='';for(let s=0;s<=total;s+=step)r+=`<i style="left:${s*pps}px">${fmtS(s)}</i>`;$('#ruler').innerHTML=r;
  rows.textContent='';
  const vr=document.createElement('div');vr.className='vrow';
  if(!clips.length)vr.innerHTML='<div class="rhint">Video and photo clips</div>';
  clips.forEach(c=>{const e=itemEl('clip',c,'clip',c.start*pps,clipLen(c)*pps,`${c.name} · ${clipLen(c).toFixed(1)}s${c.kind==='video'&&c.speed!==1?' · '+c.speed+'×':''}`);if(c.thumb)e.style.backgroundImage=`url(${c.thumb})`;
    if(drag&&drag.mode==='move'&&drag.k==='clip'&&drag.obj===c){e.style.transform=`translateX(${drag.ds*pps}px)`;e.style.zIndex=5;e.style.opacity=.85}vr.append(e)});
  rows.append(vr);
  const tlns=lanes(texts);for(let l=0;l<tlns.n;l++){const rw=document.createElement('div');rw.className='trow';if(!texts.length)rw.innerHTML='<div class="rhint">Text</div>';tlns.out.filter(o=>o[1]===l).forEach(([t])=>rw.append(itemEl('text',t,'txt',t.start*pps,t.len*pps,t.t.split('\n')[0]||'(empty)')));rows.append(rw)}
  const alns=lanes(audios);for(let l=0;l<alns.n;l++){const rw=document.createElement('div');rw.className='arow';if(!audios.length)rw.innerHTML='<div class="rhint">Music and sounds</div>';
    alns.out.filter(o=>o[1]===l).forEach(([a])=>{const w=a.len*pps,e=itemEl('audio',a,'aud',a.start*pps,w,(a.loop?'↻ ':'')+a.name);e.prepend(wave(a,Math.max(6,w),36));rw.append(e)});rows.append(rw)}
  movePH();
}
function movePH(){$('#ph').style.left=T*pps+'px';$('#vTime').textContent=fmt(T)+' / '+fmt(duration());if(playing){const px=T*pps;if(px<tl.scrollLeft+40||px>tl.scrollLeft+tl.clientWidth-60)tl.scrollLeft=px-80}}
let drag=null;
const tAt=e=>(e.clientX-tlIn.getBoundingClientRect().left)/pps;
tl.addEventListener('pointerdown',e=>{
  if(exporting||e.button>0)return;const it=e.target.closest('.it');tl.setPointerCapture(e.pointerId);
  if(!it){drag={mode:'seek'};seek(tAt(e));return}
  const k=it.dataset.k,obj=find(k,+it.dataset.id);select(k,obj.id);
  const mode=e.target.classList.contains('hl')?'l':e.target.classList.contains('hr')?'r':'move';
  drag={mode,k,obj,x0:e.clientX,orig:{...obj},ds:0,moved:false};
});
tl.addEventListener('pointermove',e=>{
  if(!drag)return;if(drag.mode==='seek'){seek(tAt(e));return}
  const ds=(e.clientX-drag.x0)/pps;if(!drag.moved&&Math.abs(e.clientX-drag.x0)<4)return;drag.moved=true;drag.ds=ds;
  const o=drag.obj,O=drag.orig,{k,mode}=drag;
  if(k==='clip'){
    if(mode==='l'){if(o.kind==='video')o.in=clamp(O.in+ds*o.speed,0,o.out-.1);else o.len=clamp(O.len-ds,.3,120)}
    else if(mode==='r'){if(o.kind==='video')o.out=clamp(O.out+ds*o.speed,o.in+.1,o.dur);else o.len=clamp(O.len+ds,.3,120)}
  }else if(k==='text'){
    if(mode==='move')o.start=Math.max(0,O.start+ds);
    else if(mode==='l'){const ns=clamp(O.start+ds,0,O.start+O.len-.3);o.len=O.len-(ns-O.start);o.start=ns}
    else o.len=Math.max(.3,O.len+ds);
  }else{
    if(mode==='move')o.start=Math.max(0,O.start+ds);
    else if(mode==='l'){const lim=O.start+O.len-.1;let ns=clamp(O.start+ds,Math.max(0,O.start-O.in),lim);if(o.loop)ns=clamp(O.start+ds,0,lim);const d2=ns-O.start;o.start=ns;o.in=o.loop?((O.in+d2)%o.buf.duration+o.buf.duration)%o.buf.duration:O.in+d2;o.len=O.len-d2}
    else o.len=clamp(O.len+ds,.1,o.loop?3600:o.buf.duration-o.in);
  }
  renderTL();if(!playing)drawFrame(T);
});
const endTL=()=>{
  if(!drag)return;const d=drag;drag=null;
  if(d.mode!=='seek'&&d.moved){
    if(d.k==='clip'&&d.mode==='move'){const c=d.obj,mid=c.start+clipLen(c)/2+d.ds,rest=clips.filter(q=>q!==c);let idx=rest.filter(q=>q.start+clipLen(q)/2<mid).length;rest.splice(idx,0,c);clips=rest}
    commit();if(playing)startAudio(T);
  }
  renderTL();drawFrame(T);renderProps();
};
tl.addEventListener('pointerup',endTL);tl.addEventListener('pointercancel',endTL);
$('#vZoom').addEventListener('input',e=>{pps=+e.target.value;renderTL()});

/* drag text on the preview */
let pdrag=null;
const cpt=e=>{const r=vcan.getBoundingClientRect();return{x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}};
vcan.addEventListener('pointerdown',e=>{
  if(exporting)return;const p=cpt(e);const hit=[...texts].reverse().find(t=>t._bb&&p.x>=t._bb.x-10&&p.x<=t._bb.x+t._bb.w+10&&p.y>=t._bb.y-10&&p.y<=t._bb.y+t._bb.h+10);
  if(hit){select('text',hit.id);pdrag={t:hit,dx:p.x/W-hit.x,dy:p.y/H-hit.y,moved:false};vcan.setPointerCapture(e.pointerId)}
  else{const c=clipAt(T);if(c)select('clip',c.id)}
  drawFrame(T);
});
vcan.addEventListener('pointermove',e=>{if(!pdrag)return;const p=cpt(e);pdrag.t.x=clamp(p.x/W-pdrag.dx,0,1);pdrag.t.y=clamp(p.y/H-pdrag.dy,0,1);pdrag.moved=true;drawFrame(T)});
const endP=()=>{if(pdrag&&pdrag.moved)commit();pdrag=null};vcan.addEventListener('pointerup',endP);vcan.addEventListener('pointercancel',endP);

/* ---------- selection & properties ---------- */
function setVTab(v){$$('#vtabs button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));$$('#videoApp .pane').forEach(p=>p.classList.toggle('on',p.id==='v-'+v))}
$('#vtabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setVTab(b.dataset.v)});
function select(k,id){sel={k,id};renderTL();renderProps();setVTab('edit')}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const chips=(id,list,cur)=>`<div class="chips" id="${id}">${list.map(([v,n])=>`<button class="chip${String(v)===String(cur)?' on':''}" data-v="${v}">${n}</button>`).join('')}</div>`;
const slider=(id,label,min,max,step,val,out)=>`<div class="sl"><label for="${id}">${label}</label><output id="${id}O">${out}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
function renderProps(){
  const P=$('#vProps'),o=sel&&find(sel.k,sel.id);
  if(!o){P.innerHTML='<p class="note" style="margin-top:4px">Select a clip, text or sound on the timeline to edit it here.</p>';return}
  let h='';const btns=`<div class="row" style="margin-top:14px"><button class="btn" id="pSplit">Split at playhead</button><button class="btn" id="pDup">Duplicate</button></div><div class="row" style="margin-top:8px">${sel.k==='clip'?'<button class="btn" id="pL">Move left</button><button class="btn" id="pR">Move right</button>':''}<button class="btn" id="pDel">Delete</button></div>`;
  if(sel.k==='clip'){
    h+=`<h3 style="margin-top:4px">${o.kind==='video'?'Video clip':'Photo clip'}</h3><p class="note" id="pName" style="margin-top:0"></p>`;
    if(o.kind==='video'){h+=`<p class="note">Uses ${fmt(o.in)} to ${fmt(o.out)} of ${fmt(o.dur)}. Drag the clip edges on the timeline to trim.</p><h3>Speed</h3>`+chips('pSpeed',[[.5,'0.5×'],[1,'1×'],[1.5,'1.5×'],[2,'2×'],[3,'3×']],o.speed)+slider('pVol','Volume',0,200,5,Math.round(o.vol*100),Math.round(o.vol*100)+'%')}
    else h+=slider('pLen','Duration',.5,15,.5,o.len,o.len.toFixed(1)+' s')+`<label class="chk"><input type="checkbox" id="pKb"${o.kb?' checked':''}> Slow zoom (Ken Burns)</label>`;
    if(FILTER_OK)h+='<h3>Look</h3>'+chips('pLook',LOOKS.map(l=>[l[0],l[1]]),o.look);
    h+='<h3>Fit</h3>'+chips('pFit',[['fill','Fill frame'],['fit','Show whole']],o.fit);
  }else if(sel.k==='text'){
    h+=`<h3 style="margin-top:4px">Text</h3><textarea id="pT">${esc(o.t)}</textarea><div class="grid2" style="margin-top:10px"><label class="field">Style<select id="pStyle">${Object.entries(TSTYLES).map(([k,s])=>`<option value="${k}"${k===o.style?' selected':''}>${s.n}</option>`).join('')}</select></label><label class="field">Color<input type="color" id="pColor" value="${o.color}"></label></div>`
      +slider('pSize','Size',2,20,.5,+(o.size*100).toFixed(1),Math.round(o.size*100))+slider('pTLen','Duration',.3,30,.1,+o.len.toFixed(1),o.len.toFixed(1)+' s')
      +`<h3>Animation</h3><div class="grid2"><label class="field">Effect<select id="pAnim">${ANIMS.map(([k,n])=>`<option value="${k}"${k===o.anim?' selected':''}>${n}</option>`).join('')}</select></label><label class="field">Speed<select id="pAspd"><option value="1">Normal</option><option value="2"${o.aspd==2?' selected':''}>Fast</option><option value="3"${o.aspd==3?' selected':''}>Very fast</option></select></label></div><p class="note">Pop in, Slide in, Fade and Slow zoom play across the text's time on screen. The others repeat while it shows.</p>`+'<h3>Position</h3><div class="row"><button class="btn" data-y=".14">Top</button><button class="btn" data-y=".5">Middle</button><button class="btn" data-y=".85">Bottom</button></div><p class="note">You can also drag text on the video.</p>';
  }else{
    h+=`<h3 style="margin-top:4px">Sound</h3><p class="note" id="pName" style="margin-top:0"></p>`+slider('pVol','Volume',0,200,5,Math.round(o.vol*100),Math.round(o.vol*100)+'%')
      +slider('pFi','Fade in',0,5,.1,o.fi,o.fi.toFixed(1)+' s')+slider('pFo','Fade out',0,5,.1,o.fo,o.fo.toFixed(1)+' s')
      +`<label class="chk"><input type="checkbox" id="pLoop"${o.loop?' checked':''}> Loop (repeat to fill its length)</label><div class="row" style="margin-top:8px"><button class="btn" id="pFill">Stretch to video end</button></div>`;
  }
  P.innerHTML=h+btns;if($('#pName'))$('#pName').textContent=o.name;bindProps(o);
}
function bindProps(o){
  const live=(id,fn,fmtO)=>{const e=$('#'+id);if(!e)return;e.addEventListener('input',()=>{fn(e);if(fmtO)$('#'+id+'O').textContent=fmtO(e);renderTL();drawFrame(T)});e.addEventListener('change',()=>{commit();if(playing)startAudio(T)})};
  const chipsOn=(id,fn)=>{const e=$('#'+id);if(!e)return;e.addEventListener('click',ev=>{const b=ev.target.closest('.chip');if(!b)return;$$('#'+id+' .chip').forEach(c=>c.classList.toggle('on',c===b));fn(b.dataset.v);renderTL();drawFrame(T);commit();if(playing){t0=performance.now()-T*1000;startAudio(T)}})};
  live('pVol',e=>o.vol=e.value/100,e=>e.value+'%');live('pLen',e=>o.len=+e.value,e=>(+e.value).toFixed(1)+' s');
  live('pFi',e=>o.fi=+e.value,e=>(+e.value).toFixed(1)+' s');live('pFo',e=>o.fo=+e.value,e=>(+e.value).toFixed(1)+' s');
  live('pSize',e=>o.size=e.value/100,e=>Math.round(e.value));live('pTLen',e=>o.len=+e.value,e=>(+e.value).toFixed(1)+' s');
  live('pT',e=>o.t=e.value);live('pColor',e=>o.color=e.value);
  const st=$('#pStyle');if(st)st.addEventListener('change',()=>{o.style=st.value;o.color=TSTYLES[st.value].fill;$('#pColor').value=o.color;document.fonts.load(`40px "${TSTYLES[st.value].font}"`).then(()=>drawFrame(T));drawFrame(T);commit()});
  chipsOn('pSpeed',v=>o.speed=+v);chipsOn('pLook',v=>o.look=v);chipsOn('pFit',v=>o.fit=v);['pAnim','pAspd'].forEach(id=>{const e=$('#'+id);if(e)e.addEventListener('change',()=>{if(id==='pAnim')o.anim=e.value;else o.aspd=+e.value;drawFrame(T);commit()})});
  const kb=$('#pKb');if(kb)kb.addEventListener('change',()=>{o.kb=kb.checked;drawFrame(T);commit()});
  const lp=$('#pLoop');if(lp)lp.addEventListener('change',()=>{o.loop=lp.checked;if(!o.loop)o.len=Math.min(o.len,o.buf.duration-o.in);renderTL();commit()});
  const fl=$('#pFill');if(fl)fl.addEventListener('click',()=>{const end=Math.max(layout(),...texts.map(t=>t.start+t.len));if(end<=o.start+.1)return G.toast('Add clips first, then stretch the sound to match');o.loop=true;o.len=end-o.start;renderTL();renderProps();commit()});
  $$('#vProps [data-y]').forEach(b=>b.addEventListener('click',()=>{o.y=+b.dataset.y;o.x=.5;drawFrame(T);commit()}));
  const on=(id,fn)=>{const e=$('#'+id);if(e)e.addEventListener('click',fn)};
  on('pSplit',split);on('pDel',del);on('pDup',dup);
  on('pL',()=>{const i=clips.indexOf(o);if(i>0){[clips[i-1],clips[i]]=[clips[i],clips[i-1]];commit();drawFrame(T)}});
  on('pR',()=>{const i=clips.indexOf(o);if(i<clips.length-1){[clips[i+1],clips[i]]=[clips[i],clips[i+1]];commit();drawFrame(T)}});
}
function split(){
  if(!sel)return G.toast('Select something on the timeline first');const o=find(sel.k,sel.id);layout();
  if(sel.k==='clip'){const lt=T-o.start,L=clipLen(o);if(lt<.1||lt>L-.1)return G.toast('Move the playhead inside the clip to split it');
    const n={...o,id:nid()};if(o.kind==='video'){const cut=o.in+lt*o.speed;n.in=cut;n.m=mkMedia(o.m.url,o.m.file);o.out=cut}else{n.len=L-lt;o.len=lt}clips.splice(clips.indexOf(o)+1,0,n)}
  else{const lt=T-o.start;if(lt<.1||lt>o.len-.1)return G.toast('Move the playhead inside it to split');const n={...o,id:nid(),start:T,len:o.len-lt};if(sel.k==='audio')n.in=o.loop?(o.in+lt)%o.buf.duration:o.in+lt;o.len=lt;(sel.k==='text'?texts:audios).push(n)}
  commit();drawFrame(T);G.toast('Split');
}
function del(){if(!sel)return;const k=sel.k,arr=k==='clip'?clips:k==='text'?texts:audios,i=arr.findIndex(o=>o.id===sel.id);if(i<0)return;arr.splice(i,1);sel=null;commit();if(playing)startAudio(T);drawFrame(T)}
function dup(){if(!sel)return;const o=find(sel.k,sel.id);let n;if(sel.k==='clip'){n={...o,id:nid()};if(o.kind==='video')n.m=mkMedia(o.m.url,o.m.file);clips.splice(clips.indexOf(o)+1,0,n)}else{n={...o,id:nid(),start:o.start+o.len};(sel.k==='text'?texts:audios).push(n)}sel={k:sel.k,id:n.id};commit();drawFrame(T)}
$('#vSplit').addEventListener('click',split);$('#vDel').addEventListener('click',del);
$('#vUndo').addEventListener('click',undo);$('#vRedo').addEventListener('click',redo);
function updUI(){renderTL();renderProps();$('#vUndo').disabled=hist.length<2;$('#vRedo').disabled=!fut.length}

/* ---------- project settings ---------- */
$('#vAspect').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;aspect=b.dataset.a;$$('#vAspect .chip').forEach(c=>c.classList.toggle('on',c===b));setRes()});
$('#vFade').addEventListener('change',()=>drawFrame(T));
const vbgGrid=G.colorGrid($('#vBgGrid'),{value:vbg,onPick:v=>{vbg=v;try{localStorage.setItem('glint.vbg',v)}catch{}drawFrame(T)}});

/* ---------- sound library, synthesized in the browser ---------- */
const SR=44100;
function noise(o,len){const b=o.createBuffer(1,Math.ceil(len*SR),SR),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;const s=o.createBufferSource();s.buffer=b;return s}
function env(p,t,a,peak,d,end=0.0001){p.setValueAtTime(0.0001,t);p.exponentialRampToValueAtTime(peak,t+a);p.exponentialRampToValueAtTime(end,t+a+d)}
function osc(o,type,f,t,dur,peak,a=.005,out=o.destination){const s=o.createOscillator(),g=o.createGain();s.type=type;s.frequency.setValueAtTime(f,t);s.connect(g).connect(out);env(g.gain,t,a,peak,dur);s.start(t);s.stop(t+a+dur+.05);return s}
function nz(o,t,dur,peak,ftype,freq,q=1,out=o.destination){const s=noise(o,dur+.1),f=o.createBiquadFilter(),g=o.createGain();f.type=ftype;f.frequency.setValueAtTime(freq,t);f.Q.value=q;s.connect(f).connect(g).connect(out);env(g.gain,t,.005,peak,dur);s.start(t);s.stop(t+dur+.05);return f}
const kick=(o,t,out,v=1)=>{const s=osc(o,'sine',150,t,.35,v,.002,out);s.frequency.exponentialRampToValueAtTime(42,t+.3)};
const snare=(o,t,out,v=.5)=>{nz(o,t,.18,v,'highpass',1500,.7,out);osc(o,'triangle',190,t,.1,v*.5,.002,out)};
const hat=(o,t,out,v=.18)=>nz(o,t,.04,v,'highpass',8000,.7,out);
const SFX=[
  ['Pop',.25,(o)=>{const s=osc(o,'sine',380,0,.12,.7,.002);s.frequency.exponentialRampToValueAtTime(950,.08)}],
  ['Ding',1.6,(o)=>{osc(o,'sine',1318,0,1.4,.5,.003);osc(o,'sine',2637,0,.8,.15,.003)}],
  ['Whoosh',.8,(o)=>{const f=nz(o,0,.65,.7,'bandpass',300,1.2);f.frequency.exponentialRampToValueAtTime(3500,.5)}],
  ['Swoosh down',.8,(o)=>{const f=nz(o,0,.6,.7,'bandpass',3500,1.2);f.frequency.exponentialRampToValueAtTime(250,.55)}],
  ['Boing',.9,(o)=>{const s=osc(o,'sine',180,0,.75,.6,.004);const l=o.createOscillator(),lg=o.createGain();l.frequency.value=22;lg.gain.setValueAtTime(70,0);lg.gain.exponentialRampToValueAtTime(1,.7);l.connect(lg).connect(s.frequency);l.start(0);l.stop(.8)}],
  ['Click',.1,(o)=>{nz(o,0,.025,.8,'highpass',2500)}],
  ['Laser',.4,(o)=>{const s=osc(o,'square',1600,0,.3,.25,.002);s.frequency.exponentialRampToValueAtTime(180,.3)}],
  ['Drum hit',.5,(o)=>{kick(o,0,o.destination,1)}],
  ['Notification',.7,(o)=>{osc(o,'sine',880,0,.25,.45,.004);osc(o,'sine',1320,.14,.45,.45,.004)}],
  ['Bass drop',2,(o)=>{const s=osc(o,'sine',140,0,1.8,.9,.01,o.destination);s.frequency.exponentialRampToValueAtTime(35,1.6);nz(o,0,.4,.3,'lowpass',600)}],
  ['Ta-da',1.6,(o)=>{[523,659,784,1047].forEach((f,i)=>osc(o,'triangle',f,i*.09,i===3?1.2:.25,.35,.004))}],
  ['Applause',2.6,(o)=>{for(let i=0;i<140;i++){const t=Math.random()*2.2;nz(o,t,.03+Math.random()*.03,.05+Math.random()*.12,'bandpass',1500+Math.random()*2500,1.5)}}],
  ['Camera shutter',.35,(o)=>{nz(o,0,.04,.8,'highpass',3000);nz(o,.09,.05,.6,'highpass',2000)}],
  ['Glitch',.6,(o)=>{for(let i=0;i<8;i++)osc(o,'square',200+Math.random()*1800,i*.06,.04,.18,.001)}],
];
function beat(o,bpm,bars,style){
  const sp=60/bpm/4,out=o.createGain();out.gain.value=.8;out.connect(o.destination);
  const prog=style==='chill'?[[220,261.6,329.6],[174.6,220,261.6],[196,246.9,293.7],[164.8,207.7,246.9]]:[[261.6,329.6,392],[220,261.6,329.6],[174.6,220,261.6],[196,246.9,293.7]];
  for(let b=0;b<bars;b++){const t0=b*16*sp,ch=prog[b%4];
    for(let s=0;s<16;s++){const t=t0+s*sp;
      if(style==='chill'){if(s===0||s===10)kick(o,t,out,.8);if(s===4||s===12)snare(o,t,out,.28);if(s%2===0)hat(o,t,out,s%4===2?.12:.07)}
      else{if(s%4===0)kick(o,t,out,.9);if(s===4||s===12)snare(o,t,out,.38);hat(o,t,out,s%2?.12:.06)}
      if(style==='up'&&s%2===0)osc(o,'sawtooth',ch[0]/2,t,sp*1.6,.07,.005,out);
    }
    if(style==='chill'){osc(o,'triangle',ch[0]/2,t0,16*sp*.9,.22,.02,out);ch.forEach(f=>osc(o,'sine',f,t0,16*sp*.95,.06,.3,out))}
    else ch.forEach((f,i)=>[0,6,8,14].forEach(s=>osc(o,'square',f*(i===2?1:1),t0+s*sp,sp*1.5,.025,.004,out)));
  }
}
const BEATS=[['Chill lo-fi beat',85,4,'chill'],['Upbeat pop beat',118,4,'up']];
const sndCache=new Map();
async function render(name,len,fn){
  if(sndCache.has(name))return sndCache.get(name);ensureAC();
  const O=window.OfflineAudioContext||window.webkitOfflineAudioContext,o=new O(2,Math.ceil(len*SR),SR);fn(o);
  const b=await new Promise((res,rej)=>{const p=o.startRendering();if(p&&p.then)p.then(res,rej);else o.oncomplete=e=>res(e.renderedBuffer)});sndCache.set(name,b);return b;
}
function preview(buf){ensureAC();const s=ac.createBufferSource();s.buffer=buf;s.connect(ac.destination);s.start();setTimeout(()=>{try{s.stop()}catch{}},Math.min(6000,buf.duration*1000+100))}
const sfxHTML=list=>list.map(([n])=>`<div><button data-n="${n}"></button><button data-p="${n}" aria-label="Preview ${n}">▶</button></div>`).join('');
$('#vSfx').innerHTML=sfxHTML(SFX);$('#vBeats').innerHTML=sfxHTML(BEATS);
$$('#vSfx [data-n],#vBeats [data-n]').forEach(b=>b.textContent=b.dataset.n);
const getSnd=n=>{const s=SFX.find(q=>q[0]===n);if(s)return render(n,s[1],s[2]);const b=BEATS.find(q=>q[0]===n);return render(n,b[2]*16*60/b[1]/4,o=>beat(o,b[1],b[2],b[3]))};
['#vSfx','#vBeats'].forEach(id=>$(id).addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;const n=b.dataset.n||b.dataset.p,buf=await getSnd(n);
  if(b.dataset.p)return preview(buf);
  const isBeat=id==='#vBeats',vidEnd=layout();
  addAudioBuf(buf,n,isBeat?0:T,isBeat?{loop:true,len:vidEnd>1?vidEnd:buf.duration,vol:.6,kind:'beat',src:{synth:n}}:{kind:'sfx',src:{synth:n}});
  commit();G.toast(isBeat?'Beat added under your video':'Sound added at the playhead');
}));

/* voiceover */
let recSt=null;
$('#vRec').addEventListener('click',async()=>{
  if(recSt){recSt.r.stop();return}
  try{
    ensureAC();const st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    const r=new MediaRecorder(st),ch=[],start=T;r.ondataavailable=e=>{if(e.data.size)ch.push(e.data)};
    r.onstop=async()=>{st.getTracks().forEach(t=>t.stop());recSt=null;$('#vRec').textContent='Record voiceover';$('#vRec').classList.remove('pri');
      try{const vb=new Blob(ch,{type:r.mimeType}),buf=await decode(vb);addAudioBuf(buf,'Voiceover',start,{kind:'voice',src:{blob:vb}});commit();G.toast('Voiceover added')}catch{G.toast('Could not save the recording')}};
    r.start();recSt={r};$('#vRec').textContent='Stop recording';$('#vRec').classList.add('pri');G.toast('Recording. Press play to talk over the video.');
  }catch{G.toast('Microphone not available here. Open the site from your own link (like GitHub Pages) and allow the mic.')}
});

/* ---------- export ---------- */
const MIMES=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1,mp4a','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
const mime=window.MediaRecorder&&MediaRecorder.isTypeSupported?MIMES.find(m=>MediaRecorder.isTypeSupported(m)):null;
$('#vFmt').textContent=!mime||!vcan.captureStream?'This browser cannot export video. Try Chrome, Edge, Firefox or Safari.':mime.startsWith('video/mp4')?'Saves as MP4, which plays everywhere.':'Saves as WebM. It plays in browsers, YouTube and Discord. For MP4, export from Chrome, Edge or Safari.';
$('#vQual').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b||exporting)return;quality=+b.dataset.q;$$('#vQual .chip').forEach(c=>c.classList.toggle('on',c===b));setRes()});
let lastVid=null,cancelX=null;
$('#vExport').addEventListener('click',async()=>{
  const d=duration();if(d<=0)return G.toast('Add something to the timeline first');if(!mime||!vcan.captureStream)return G.toast('This browser cannot export video');
  if(exporting)return;ensureAC();stop();exporting=true;sel=null;$('#vProg').style.display='block';$('#vExport').disabled=true;
  const stream=vcan.captureStream(30);if(recDest)recDest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
  const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:quality>=1080?10e6:6e6,audioBitsPerSecond:192000}),ch=[];let cancelled=false;
  rec.ondataavailable=e=>{if(e.data.size)ch.push(e.data)};
  T=0;syncVideos(false);await sleep(400);drawFrame(0);rec.start(250);await sleep(150);
  await new Promise(res=>{onEnd=res;cancelX=()=>{cancelled=true;onEnd=null;stop();res()};play()});
  await sleep(250);const stopped=new Promise(r=>rec.onstop=r);rec.stop();await stopped;
  stream.getVideoTracks().forEach(t=>t.stop());exporting=false;cancelX=null;$('#vProg').style.display='none';$('#vExport').disabled=false;$('#vProgBar').style.width='0';
  if(cancelled)return G.toast('Export cancelled');
  const blob=new Blob(ch,{type:mime.split(';')[0]});if(lastVid)URL.revokeObjectURL(lastVid.url);lastVid={blob,url:URL.createObjectURL(blob),ext:mime.startsWith('video/mp4')?'mp4':'webm'};
  $('#vResV').src=lastVid.url;$('#vResInfo').textContent=`${W} × ${H} · ${fmt(d)} · ${(blob.size/1048576).toFixed(1)} MB · ${lastVid.ext.toUpperCase()}`;$('#vRes').classList.add('on');
});
$('#vCancel').addEventListener('click',()=>cancelX&&cancelX());
$('#vResSave').addEventListener('click',()=>lastVid&&G.saveFile('glint-video.'+lastVid.ext,lastVid.blob));

/* ---------- keyboard, drop ---------- */
document.addEventListener('keydown',e=>{
  if(document.body.dataset.mode!=='video')return;const inF=/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'');
  if(e.key==='Escape'){$$('.modal').forEach(m=>m.classList.remove('on'));return}
  if(inF||exporting||$('.modal.on'))return;
  if(e.key===' '){e.preventDefault();playing?stop():play()}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo()}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo()}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){e.preventDefault();dup()}
  else if(e.key==='Delete'||e.key==='Backspace')del();
  else if(e.key.toLowerCase()==='s'&&!e.ctrlKey&&!e.metaKey)split();
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(T+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?1:1/30))}
  else if(e.key==='Home')seek(0);else if(e.key==='End')seek(duration());
});
addEventListener('drop',e=>{if(document.body.dataset.mode!=='video')return;e.preventDefault();const fs=[...(e.dataTransfer?.files||[])];if(fs.length)addFiles(fs)});
addEventListener('resize',()=>{if(document.body.dataset.mode==='video')movePH()});

/* ---------- save / load for the projects module ---------- */
G.setMode=setMode;
G.video={
  serialize(){return{aspect,quality,vbg,fade:$('#vFade').checked,
    clips:clips.map(c=>c.kind==='video'?{kind:'video',name:c.name,file:c.m.file,dur:c.dur,in:c.in,out:c.out,speed:c.speed,vol:c.vol,look:c.look,fit:c.fit,thumb:c.thumb}:{kind:'image',name:c.name,img:c.img,len:c.len,kb:c.kb,look:c.look,fit:c.fit,thumb:c.thumb}),
    texts:texts.map(t=>Object.fromEntries(Object.entries(t).filter(([k])=>k[0]!=='_'))),audios:audios.filter(a=>a.src).map(({buf,...a})=>a)}},
  async load(d){
    stop();sel=null;clips=[];texts=[];audios=[];
    if(d){aspect=d.aspect||'16:9';quality=d.quality||720;vbg=d.vbg||'#000000';$('#vFade').checked=d.fade!==false;
      for(const c of d.clips||[]){try{
        if(c.kind==='video'&&c.file){const m=mkMedia(URL.createObjectURL(c.file),c.file);await once(m.el,'loadedmetadata');const{file,...rest}=c;clips.push({...rest,id:nid(),m})}
        else if(c.img)clips.push({...c,id:nid(),img:await canvasFrom(c.img)})}catch{}}
      texts=(d.texts||[]).map(t=>({...t,anim:t.anim==='up'?'slide':t.anim,id:nid()}));
      for(const a of d.audios||[]){try{const buf=a.src.synth?await getSnd(a.src.synth):await decode(a.src.blob);audios.push({...a,id:nid(),buf})}catch{}}}
    else{aspect='16:9';quality=720}
    $$('#vAspect .chip').forEach(c=>c.classList.toggle('on',c.dataset.a===aspect));$$('#vQual .chip').forEach(c=>c.classList.toggle('on',+c.dataset.q===quality));vbgGrid.set(vbg);
    hist=[snap()];fut=[];T=0;setRes();updUI();drawFrame(0);
  },
  clear(){return G.video.load(null)},
  hasWork:()=>!!(clips.length||texts.length||audios.length),
  thumbURL(){if(!clips.length&&!texts.length)return'';drawFrame(Math.min(1,duration()/2));const c=cv(240,240*H/W);c.getContext('2d').drawImage(vcan,0,0,c.width,c.height);drawFrame(T);return c.toDataURL('image/jpeg',.75)}
};

/* ---------- start ---------- */
setRes();updUI();updPlay();
let m0='photo';try{m0=localStorage.getItem('glint.mode')||'photo'}catch{}
if(m0==='video')setMode('video');
}
