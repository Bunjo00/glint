/* Glint photo editor module: adjustments, looks, cutout, layers, crop, GIF maker */

{
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const TAU=Math.PI*2;
const cv=(w,h)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c};
const cx=c=>c.getContext('2d',{willReadFrequently:true});
const clone=s=>{const c=cv(s.width,s.height);cx(c).drawImage(s,0,0);return c};
const tick=()=>new Promise(r=>setTimeout(r,0));
const store={get(k,d){try{const v=localStorage.getItem('glint.'+k);return v==null?d:v}catch{return d}},set(k,v){try{localStorage.setItem('glint.'+k,v)}catch{}}};

/* ---------- state ---------- */
const GEO=['straight','pad','sfill'];const keepGeo=a=>({straight:a.straight||0,pad:a.pad||0,sfill:a.sfill??1});
const A0={straight:0,pad:0,sfill:1,bright:0,contrast:0,shadow:0,hilite:0,sat:0,hue:0,warm:0,sharp:0,sepia:0,fade:0,vig:0,grain:0,blur:0,pixel:0,invert:0};
let docs=[],cur=-1;
let base=null,pristine=null,baseVer=0,adj={...A0},bg={mode:'none',c1:'#ff5a36',c2:'#2747d8',img:null},layers=[],sel=-1;
let hist=[],fut=[],isSample=false,tab='adjust',tool='move',gsrc='animate',fx='pulse',compareOn=false,busy=false,cancel=false;
let crop={x:0,y:0,w:1,h:1},cropAR=0,photos=[],framesVer=0;
const view=$('#view'),vx=view.getContext('2d'),vid=$('#vid');

/* ---------- color math ---------- */
const I=[1,0,0,0,0,1,0,0,0,0,1,0];
function mul(A,B){const R=new Array(12);for(let i=0;i<3;i++){for(let j=0;j<3;j++)R[i*4+j]=A[i*4]*B[j]+A[i*4+1]*B[4+j]+A[i*4+2]*B[8+j];R[i*4+3]=A[i*4]*B[3]+A[i*4+1]*B[7]+A[i*4+2]*B[11]+A[i*4+3]}return R}
function hueM(deg){const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);return[.213+c*.787-s*.213,.715-c*.715-s*.715,.072-c*.072+s*.928,0,.213-c*.213+s*.143,.715+c*.285+s*.14,.072-c*.072-s*.283,0,.213-c*.213-s*.787,.715-c*.715+s*.715,.072+c*.928+s*.072,0]}
const lerpM=(A,B,k)=>A.map((v,i)=>v+(B[i]-v)*k);
const isI=M=>M.every((v,i)=>Math.abs(v-I[i])<1e-6);
function matrixFor(a){
  let M=I;
  if(a.bright){const s=1+a.bright/100;M=mul([s,0,0,0,0,s,0,0,0,0,s,0],M)}
  if(a.contrast){const f=a.contrast>0?1+a.contrast/50:1+a.contrast/110,o=128*(1-f);M=mul([f,0,0,o,0,f,0,o,0,0,f,o],M)}
  if(a.sat){const v=1+a.sat/100,r=.2126*(1-v),g=.7152*(1-v),b=.0722*(1-v);M=mul([r+v,g,b,0,r,g+v,b,0,r,g,b+v,0],M)}
  if(a.hue)M=mul(hueM(a.hue),M);
  if(a.warm){const w=a.warm/100;M=mul([1+.18*w,0,0,8*w,0,1+.03*w,0,0,0,0,1-.18*w,-8*w],M)}
  if(a.sepia)M=mul(lerpM(I,[.393,.769,.189,0,.349,.686,.168,0,.272,.534,.131,0],a.sepia/100),M);
  if(a.fade){const k=a.fade/100*.35;M=mul([1-k,0,0,255*k*.55,0,1-k,0,255*k*.5,0,0,1-k,255*k*.6],M)}
  if(a.invert)M=mul([-1,0,0,255,0,-1,0,255,0,0,-1,255],M);
  return M;
}
function toneLut(s,hl){
  if(!s&&!hl)return null;const L=new Float32Array(256);s/=100;hl/=100;
  for(let v=0;v<256;v++){const x=v/255,y=x+s*.5*(1-x)**2*(1-(1-x)**6)+hl*.5*x*x*(1-x**6)*(hl<0?1.4:1);L[v]=Math.min(255,Math.max(0,y*255))}
  return L;
}
function pix(x,w,h,M,vig,grain,seed,lut){
  const id=x.getImageData(0,0,w,h),d=id.data,ident=isI(M),cxp=w/2||1,cyp=h/2||1,vk=vig/100,gk=grain/100*70;
  let rs=(seed||1)>>>0;
  const [m0,m1,m2,m3,m4,m5,m6,m7,m8,m9,m10,m11]=M;
  for(let y=0;y<h;y++){const dy=(y-cyp)/cyp;for(let xx=0;xx<w;xx++){const i=(y*w+xx)*4;if(d[i+3]===0)continue;
    let r=d[i],g=d[i+1],b=d[i+2];
    if(!ident){const nr=m0*r+m1*g+m2*b+m3,ng=m4*r+m5*g+m6*b+m7,nb=m8*r+m9*g+m10*b+m11;r=nr;g=ng;b=nb}
    if(lut){r=lut[r<0?0:r>255?255:r|0];g=lut[g<0?0:g>255?255:g|0];b=lut[b<0?0:b>255?255:b|0]}
    if(vk){const dx=(xx-cxp)/cxp,dd=(dx*dx+dy*dy)/2;const t=dd<.18?0:Math.min(1,(dd-.18)/.82);const f=1-vk*.85*t*t*(3-2*t);r*=f;g*=f;b*=f}
    if(gk){rs=(Math.imul(rs,1664525)+1013904223)>>>0;const n=((rs>>>24)/255-.5)*gk;r+=n;g+=n;b+=n}
    d[i]=r;d[i+1]=g;d[i+2]=b}}
  x.putImageData(id,0,0);
}
const tint=(s,M)=>{const c=clone(s);pix(cx(c),c.width,c.height,M,0,0);return c};
const FILTER_OK=(()=>{try{const c=cv(6,6),x=cx(c);if(!('filter' in x))return false;x.filter='blur(2px)';x.fillStyle='#000';x.fillRect(3,3,1,1);return x.getImageData(1,3,1,1).data[3]>0}catch{return false}})();
function blurC(src,r){
  const w=src.width,h=src.height,c=cv(w,h),x=cx(c);
  const opaque=cx(src).getImageData(0,0,1,1).data[3]===255;
  if(opaque)x.drawImage(src,0,0);
  if(FILTER_OK){x.filter=`blur(${r}px)`;x.drawImage(src,0,0);x.filter='none';return c}
  const f=Math.max(1,r/1.2),sw=Math.max(1,Math.round(w/f)),sh=Math.max(1,Math.round(h/f)),s=cv(sw,sh),sx=cx(s);
  sx.imageSmoothingQuality='high';sx.drawImage(src,0,0,sw,sh);x.clearRect(0,0,w,h);x.imageSmoothingQuality='high';x.drawImage(s,0,0,w,h);return c;
}
function layer(src,w,h,a,seed=7){
  let c=cv(w,h),x=cx(c);x.imageSmoothingQuality='high';w=c.width;h=c.height;
  if(a.straight||a.pad){const r=(a.straight||0)*Math.PI/180,ca=Math.abs(Math.cos(r)),sa=Math.abs(Math.sin(r)),cover=a.sfill?Math.max(ca+sa*h/w,ca+sa*w/h):1,k=cover*(1-2*(a.pad||0)/100);
    x.save();x.translate(w/2,h/2);x.rotate(r);x.scale(k,k);x.drawImage(src,-w/2,-h/2,w,h);x.restore()}
  else x.drawImage(src,0,0,w,h);
  if(a.pixel>0){const bs=Math.max(2,Math.round(a.pixel/100*Math.max(w,h)/16)),s=cv(Math.ceil(w/bs),Math.ceil(h/bs));cx(s).drawImage(c,0,0,s.width,s.height);x.clearRect(0,0,w,h);x.imageSmoothingEnabled=false;x.drawImage(s,0,0,w,h);x.imageSmoothingEnabled=true}
  if(a.sharp>0){const b=blurC(c,Math.max(.8,Math.max(w,h)/700)),o=x.getImageData(0,0,w,h),bd=cx(b).getImageData(0,0,w,h).data,d=o.data,k=a.sharp/100*1.8;for(let i=0;i<d.length;i+=4){d[i]+=k*(d[i]-bd[i]);d[i+1]+=k*(d[i+1]-bd[i+1]);d[i+2]+=k*(d[i+2]-bd[i+2])}x.putImageData(o,0,0)}
  if(a.blur>0){c=blurC(c,a.blur/100*Math.max(w,h)/28);x=cx(c)}
  const M=matrixFor(a),lut=toneLut(a.shadow||0,a.hilite||0);if(!isI(M)||a.vig||a.grain||lut)pix(x,w,h,M,a.vig,a.grain,seed,lut);
  return c;
}
function drawCover(x,img,w,h){const s=Math.max(w/img.width,h/img.height);x.drawImage(img,(w-img.width*s)/2,(h-img.height*s)/2,img.width*s,img.height*s)}
function drawBg(x,w,h,b){
  if(!b)return;
  if(b.mode==='color'){x.fillStyle=b.c1;x.fillRect(0,0,w,h)}
  else if(b.mode==='grad'){const g=x.createLinearGradient(0,0,w*.35,h);g.addColorStop(0,b.c1);g.addColorStop(1,b.c2);x.fillStyle=g;x.fillRect(0,0,w,h)}
  else if(b.mode==='image'&&b.img)drawCover(x,b.img,w,h);
}
const FONTS=['Anton','Bebas Neue','Outfit','Pacifico','Permanent Marker','Press Start 2P'];
function textMetrics(x,L,W){
  const fs=Math.max(4,L.size*W);x.font=`${L.font==='Outfit'?'700 ':''}${fs}px "${L.font}", Impact, sans-serif`;
  const lines=(L.upper?L.t.toUpperCase():L.t).split('\n'),lh=fs*1.12,tw=Math.max(fs*.6,...lines.map(l=>x.measureText(l).width));
  return{fs,lines,lh,w:tw+fs*.4,h:lines.length*lh+fs*.1};
}
function shapePath(x,k,w,h){
  x.beginPath();
  if(k==='circle')x.ellipse(0,0,w/2,h/2,0,0,TAU);
  else if(k==='star'){for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?.42:1;x.lineTo(Math.cos(a)*r*w/2,Math.sin(a)*r*h/2+h*.05)}x.closePath()}
  else if(k==='heart'){const W=w/2,H=h/2;x.moveTo(0,H);x.bezierCurveTo(-W*1.3,-H*.15,-W*.55,-H*1.25,0,-H*.45);x.bezierCurveTo(W*.55,-H*1.25,W*1.3,-H*.15,0,H)}
  else if(k==='arrow'){const t=h*.32;x.moveTo(-w/2,-t/2);x.lineTo(w/2-h*.55,-t/2);x.lineTo(w/2-h*.55,-h/2);x.lineTo(w/2,0);x.lineTo(w/2-h*.55,h/2);x.lineTo(w/2-h*.55,t/2);x.lineTo(-w/2,t/2);x.closePath()}
  else if(k==='line')x.rect(-w/2,-h/2,w,h);
  else{const r=Math.min(w,h)*(k==='pill'?.5:.14);x.roundRect(-w/2,-h/2,w,h,r)}
}
function layerBox(x,L,W){
  if(L.type==='image')return{w:L.w*W,h:L.w*W*L.img.height/L.img.width};
  if(L.type==='shape')return{w:L.w*W,h:L.h*W};
  return textMetrics(x,L,W);
}
/* one effect list shared by the photo and every layer */
const ANIM_LIST=[['none','No animation'],['pulse','Pulse'],['heartbeat','Heartbeat'],['pop','Pop in'],['slide','Slide in'],['zoom','Slow zoom'],['shake','Shake'],['spin','Spin'],['flip','Coin flip'],['bounce','Bounce'],['swing','Swing'],['jelly','Jelly'],['float','Float'],['wave','Wave'],['rainbow','Rainbow'],['glitch','Glitch'],['flicker','Flicker'],['blink','Blink'],['fade','Fade in & out'],['sparkle','Sparkles'],['snow','Snow']];
const LANIMS=ANIM_LIST;
const eob=p=>{const c=1.7;return 1+(c+1)*(p-1)**3+c*(p-1)**2};
const LADJ=[['bright','Brightness',-100,100],['contrast','Contrast',-100,100],['sat','Saturation',-100,100],['warm','Warmth',-100,100],['hue','Hue',-180,180],['shadow','Shadows',-100,100],['blur','Blur',0,100]];
function adjImg(L){
  const a=L.adj;if(!a||!Object.values(a).some(v=>v))return L.img;
  const key=JSON.stringify(a)+'|'+(L.img._id||(L.img._id=++uid));
  if(L._ak!==key){const k=Math.min(1,1600/Math.max(L.img.width,L.img.height));L._ac=layer(L.img,L.img.width*k,L.img.height*k,{...A0,...a},5);L._ak=key}
  return L._ac;
}
function paintLayer(x,L,m){
  const sh=k=>{x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=k*.2;x.shadowOffsetY=k*.06};
  if(L.type==='image'){if(L.shadow)sh(Math.min(m.w,m.h)*.4);x.scale(L.flip?-1:1,1);x.drawImage(adjImg(L),-m.w/2,-m.h/2,m.w,m.h)}
  else if(L.type==='shape'){if(L.shadow)sh(Math.min(m.w,m.h)*.4);shapePath(x,L.kind,m.w,m.h);x.fillStyle=L.color;x.fill()}
  else{
    const{fs,lines,lh}=m,y0=-(lines.length-1)*lh/2;x.textAlign='center';x.textBaseline='middle';x.lineJoin='round';x.miterLimit=2;
    if(L.sw>0){if(L.shadow)sh(fs);x.lineWidth=fs*L.sw;x.strokeStyle=L.stroke;lines.forEach((l,j)=>x.strokeText(l,0,y0+j*lh));x.shadowColor='transparent'}
    else if(L.shadow)sh(fs);
    x.fillStyle=L.color;lines.forEach((l,j)=>x.fillText(l,0,y0+j*lh));
  }
}
/* an animated layer is drawn into its own padded sprite, then run through the same effect as the photo */
function animLayer(x,L,m,w,h,at){
  const S=Math.max(8,Math.ceil(Math.hypot(m.w,m.h)*1.4)),key=S+'|'+JSON.stringify(L,(k,v)=>k[0]==='_'||['x','y','rot','op','anim','aspd','hide'].includes(k)?undefined:k==='img'?(v._id||(v._id=++uid)):v);
  if(L._spk!==key){const c=cv(S,S),g=c.getContext('2d');g.font=x.font;g.translate(S/2,S/2);const mm=layerBox(g,L,w);paintLayer(g,L,mm);L._sp=c;L._spP=prep(c);L._spk=key;L._fc=cv(S,S)}
  const f=L._fc,fg=f.getContext('2d'),t=((at.t*(L.aspd||1))%1+1)%1;fg.clearRect(0,0,S,S);FX[L.anim](fg,L._sp,t,S,S,at.k??.6,L._spP);
  x.save();x.globalAlpha=L.op??1;x.translate(L.x*w,L.y*h);x.rotate(L.rot||0);x.drawImage(f,-S/2,-S/2);x.restore();
}
function drawLayers(x,w,h,list,bbs,at){
  list.forEach((L,i)=>{
    if(L.hide)return;x.save();const m=layerBox(x,L,w);
    if(at&&L.anim&&L.anim!=='none'&&FX[L.anim]){x.restore();animLayer(x,L,m,w,h,at)}
    else{x.globalAlpha=L.op??1;x.translate(L.x*w,L.y*h);x.rotate(L.rot||0);paintLayer(x,L,m);x.restore()}
    if(bbs)bbs[i]={x:L.x*w,y:L.y*h,w:m.w,h:m.h,r:L.rot||0};
  });
}
let uid=0;const layKey=()=>JSON.stringify(layers,(k,v)=>k==='img'?(v._id||(v._id=++uid)):v);
function compose(w,h,o={}){
  const c=cv(w,h),x=cx(c);drawBg(x,c.width,c.height,o.bg===undefined?bg:o.bg);
  x.drawImage(layer(o.src||base,c.width,c.height,o.a||adj,o.seed||7),0,0);
  if(!o.noText)drawLayers(x,c.width,c.height,o.layers||layers);
  return c;
}

/* ---------- preview ---------- */
let raf=0,bbs=[],hover=null,lc={k:'',c:null},lasso=[],guides={};
const hk=()=>{const r=view.getBoundingClientRect();return r.width?view.width/r.width:1};
const draw=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;paint()})};
function pvSize(src=base){const s=Math.min(1,1000/Math.max(src.width,src.height));return[Math.max(1,Math.round(src.width*s)),Math.max(1,Math.round(src.height*s))]}
function cachedLayer(w,h){const k=baseVer+'|'+w+'|'+h+'|'+JSON.stringify(adj);if(lc.k!==k)lc={k,c:layer(base,w,h,adj,7)};return lc.c}
function sizeView(w,h){if(view.width!==w||view.height!==h){view.width=w;view.height=h}}
function paint(){
  $('#selBar').hidden=true;
  if(anim||!base||view.style.display==='none')return;
  const[w,h]=pvSize();sizeView(w,h);vx.clearRect(0,0,w,h);
  if(compareOn){vx.drawImage(base,0,0,w,h);return}
  drawBg(vx,w,h,bg);vx.drawImage(cachedLayer(w,h),0,0);bbs=[];drawLayers(vx,w,h,layers,bbs);
  // overlays
  if(tab==='crop'){
    const r={x:crop.x*w,y:crop.y*h,w:crop.w*w,h:crop.h*h};
    vx.save();vx.fillStyle='rgba(0,0,0,.55)';vx.beginPath();vx.rect(0,0,w,h);vx.rect(r.x,r.y,r.w,r.h);vx.fill('evenodd');
    vx.strokeStyle='rgba(255,255,255,.45)';vx.lineWidth=1;vx.beginPath();for(let i=1;i<3;i++){vx.moveTo(r.x+r.w*i/3,r.y);vx.lineTo(r.x+r.w*i/3,r.y+r.h);vx.moveTo(r.x,r.y+r.h*i/3);vx.lineTo(r.x+r.w,r.y+r.h*i/3)}vx.stroke();
    vx.strokeStyle='#fff';vx.lineWidth=2;vx.strokeRect(r.x,r.y,r.w,r.h);
    const hs=Math.max(10,w/60);vx.fillStyle='#fff';[[r.x,r.y],[r.x+r.w,r.y],[r.x,r.y+r.h],[r.x+r.w,r.y+r.h]].forEach(([a,b])=>vx.fillRect(a-hs/2,b-hs/2,hs,hs));vx.restore();
  }else if((tool==='erase'||tool==='restore')&&hover){
    const r=brushR()*w/base.width;vx.save();vx.strokeStyle='#fff';vx.lineWidth=1.5;vx.setLineDash([4,3]);vx.beginPath();vx.arc(hover.x*w,hover.y*h,r,0,TAU);vx.stroke();vx.strokeStyle='#000';vx.lineDashOffset=3.5;vx.stroke();vx.restore();
  }else if(tool==='lasso'&&lasso.length>1){
    vx.save();vx.beginPath();lasso.forEach(p=>vx.lineTo(p.x*w,p.y*h));vx.closePath();vx.fillStyle='rgba(255,90,54,.15)';vx.fill();vx.setLineDash([6,4]);vx.lineWidth=2;vx.strokeStyle='#fff';vx.stroke();vx.strokeStyle='#ff5a36';vx.lineDashOffset=5;vx.stroke();vx.restore();
  }else if(tool==='move'&&sel>=0&&bbs[sel]){
    const b=bbs[sel],k=hk();vx.save();vx.translate(b.x,b.y);vx.rotate(b.r);
    vx.strokeStyle='#ff5a36';vx.lineWidth=2*k;vx.strokeRect(-b.w/2,-b.h/2,b.w,b.h);
    vx.beginPath();vx.moveTo(0,-b.h/2);vx.lineTo(0,-b.h/2-26*k);vx.stroke();
    vx.fillStyle='#fff';vx.lineWidth=2*k;
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,c])=>{vx.beginPath();vx.rect(a*b.w/2-6*k,c*b.h/2-6*k,12*k,12*k);vx.fill();vx.stroke()});
    vx.beginPath();vx.arc(0,-b.h/2-26*k,8*k,0,TAU);vx.fill();vx.stroke();vx.restore();
    if(guides.x||guides.y){vx.save();vx.strokeStyle='#ff2d87';vx.lineWidth=1.5*k;vx.setLineDash([5*k,4*k]);vx.beginPath();if(guides.x){vx.moveTo(w/2,0);vx.lineTo(w/2,h)}if(guides.y){vx.moveTo(0,h/2);vx.lineTo(w,h/2)}vx.stroke();vx.restore()}
  }
  if(tool==='move'&&sel>=0)placeSelBar();
}

/* ---------- history ---------- */
const snap=()=>({base,pristine,adj:{...adj},bg:{...bg},layers:layers.map(t=>({...t}))});
function commit(){if(isSample){isSample=false;updHint()}hist.push(snap());if(hist.length>60)hist.shift();fut=[];updUndo();thumbSoon();changed()}
const changed=()=>{if(window.Glint&&Glint.changed)Glint.changed()};
function restoreSnap(s){base=s.base;pristine=s.pristine;adj={...s.adj};bg={...s.bg};layers=s.layers.map(t=>({...t}));if(sel>=layers.length)sel=layers.length-1;baseVer++;syncUI();draw()}
function undo(){if(hist.length<2)return;fut.push(hist.pop());restoreSnap(hist[hist.length-1]);updUndo();thumbSoon();changed()}
function redo(){if(!fut.length)return;const s=fut.pop();hist.push(s);restoreSnap(s);updUndo();thumbSoon();changed()}
function updUndo(){$('#undoBtn').disabled=hist.length<2;$('#redoBtn').disabled=!fut.length}
function setBase(c,geom){base=c;baseVer++;if(geom||!pristine||pristine.width!==c.width||pristine.height!==c.height)pristine=c;syncResize();lookDirty=true}

/* ---------- loading ---------- */
async function fileToCanvas(f,max=3000){
  let img;
  try{img=await createImageBitmap(f)}catch{img=await new Promise((res,rej)=>{const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{res(im);URL.revokeObjectURL(u)};im.onerror=rej;im.src=u})}
  const s=Math.min(1,max/Math.max(img.width,img.height)),c=cv(img.width*s,img.height*s),x=cx(c);x.imageSmoothingQuality='high';x.drawImage(img,0,0,c.width,c.height);return c;
}
/* ---------- photos (documents) ---------- */
function newDoc(c,name,tx=[]){
  const d={name:name||'photo',base:c,pristine:c,adj:{...A0},bg:{mode:'none',c1:'#ff5a36',c2:'#2747d8',img:null},layers:tx,sel:-1,fut:[],th:cv(128,128)};
  d.hist=[{base:c,pristine:c,adj:{...A0},bg:{...d.bg},layers:tx.map(t=>({...t}))}];docs.push(d);return d;
}
function stash(){if(cur>=0&&docs[cur])Object.assign(docs[cur],{base,pristine,adj,bg,layers,hist,fut,sel})}
function activate(i){
  stash();cur=i;const d=docs[i];
  if(!d){base=null;pristine=null;layers=[];hist=[];fut=[];sel=-1}else({base,pristine,adj,bg,layers,hist,fut,sel}=d);
  baseVer++;lookDirty=true;resetCrop();syncUI();refreshStage();renderStrip();updHint();draw();
}
async function openImages(files){
  const list=[...files].filter(f=>f.type.startsWith('image/')||/\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name));
  if(!list.length)return toast('Pick image files');
  if(isSample){docs=[];cur=-1;isSample=false}
  const first=docs.length;let ok=0;showBusy('Opening photos…',0);
  for(let i=0;i<list.length;i++){try{newDoc(await fileToCanvas(list[i]),list[i].name.replace(/\.[^.]+$/,''));ok++}catch{}setBusy(`Opening photos… ${i+1} of ${list.length}`,(i+1)/list.length);await tick()}
  hideBusy();
  if(!ok)return toast('Those files could not be opened as images');
  stash();cur=-1;activate(first);docs.forEach(updThumb);toast(ok===1?'Opened '+docs[first].name:`Added ${ok} photos`);
}
function removeDoc(i){
  stash();const [gone]=docs.splice(i,1),wasCur=cur;
  if(!docs.length){cur=-1;activate(-1)}else{cur=-1;activate(Math.min(i,docs.length-1))}
  changed();
  toast(`Removed ${gone.name}`,'Undo',()=>{stash();docs.splice(Math.min(i,docs.length),0,gone);cur=-1;activate(i);updThumb(gone);changed()});
}
const docState=(d,i)=>i===cur?{src:base,a:adj,bg,layers}:{src:d.base,a:d.adj,bg:d.bg,layers:d.layers};
function updThumb(d){const i=docs.indexOf(d);if(i<0)return;const s=docState(d,i),b=s.src,k=128/Math.min(b.width,b.height),w=b.width*k,h=b.height*k,img=compose(w,h,s),x=d.th.getContext('2d');x.clearRect(0,0,128,128);x.drawImage(img,(128-w)/2,(128-h)/2)}
let thT=0;function thumbSoon(){clearTimeout(thT);thT=setTimeout(()=>{if(docs[cur])updThumb(docs[cur])},250)}
function renderStrip(){
  const s=$('#strip');s.textContent='';
  docs.forEach((d,i)=>{const b=document.createElement('button');b.className='th'+(i===cur?' on':'');b.title=d.name;b.setAttribute('aria-label','Photo '+(i+1)+': '+d.name);b.append(d.th);const x=document.createElement('span');x.className='x';x.textContent='✕';x.title='Remove photo';b.append(x);
    b.addEventListener('click',e=>{if(e.target===x){removeDoc(i);return}if(i!==cur)activate(i)});s.append(b)});
  const a=document.createElement('button');a.className='th add';a.textContent='+';a.title='Add photos';a.setAttribute('aria-label','Add photos');a.addEventListener('click',()=>$('#file').click());s.append(a);
  $('#stripN').textContent=docs.length===1?'1 photo':docs.length+' photos';
  $('#allBtn').style.display=docs.length>1?'':'none';$('#aiAll').style.display=docs.length>1?'':'none';
  $('#escopeW').style.display=docs.length>1?'':'none';$('#escAll').textContent=`All photos (${docs.length})`;
  s.querySelector('.th.on')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function sample(){
  const w=1200,h=800,c=cv(w,h),x=cx(c);
  let g=x.createLinearGradient(0,0,0,h*.7);g.addColorStop(0,'#1d2b64');g.addColorStop(.5,'#c94b6d');g.addColorStop(1,'#ffb36b');x.fillStyle=g;x.fillRect(0,0,w,h);
  g=x.createRadialGradient(w*.62,h*.52,10,w*.62,h*.52,h*.5);g.addColorStop(0,'rgba(255,236,180,.95)');g.addColorStop(.18,'rgba(255,210,130,.7)');g.addColorStop(1,'rgba(255,170,100,0)');x.fillStyle=g;x.fillRect(0,0,w,h);
  x.fillStyle='#fff1cf';x.beginPath();x.arc(w*.62,h*.52,h*.085,0,TAU);x.fill();
  const hills=[['#7a3456',.58,90,.004],['#4c2346',.66,70,.006],['#2a1631',.76,55,.009]];
  hills.forEach(([col,yb,amp,fr],k)=>{x.fillStyle=col;x.beginPath();x.moveTo(0,h);for(let i=0;i<=w;i+=6)x.lineTo(i,h*yb-Math.sin(i*fr+k*2)*amp-Math.sin(i*fr*2.7+k)*amp*.4);x.lineTo(w,h);x.fill()});
  x.fillStyle='#160c1c';x.fillRect(0,h*.86,w,h*.14);
  x.strokeStyle='#2a1631';x.lineWidth=3;x.lineCap='round';[[.3,.3],[.34,.27],[.27,.34]].forEach(([a,b])=>{x.beginPath();x.moveTo(w*a-14,h*b);x.quadraticCurveTo(w*a-6,h*b-8,w*a,h*b);x.quadraticCurveTo(w*a+6,h*b-8,w*a+14,h*b);x.stroke()});
  isSample=true;docs=[];cur=-1;
  const d=newDoc(c,'sample',[{type:'text',t:'Golden hour',x:.5,y:.15,rot:0,op:1,hide:false,size:.085,font:'Anton',color:'#ffffff',stroke:'#1a0f24',sw:.12,upper:true,shadow:false}]);
  activate(0);updThumb(d);
}

/* ---------- UI: tabs ---------- */
const hints={adjust:'Slide to tune light and color. Hold <b>Before</b> to compare.',looks:'Tap a look, then fine-tune it in Adjust.',layers:'Tap something to select it. <b>Drag</b> to move, corners resize, round handle rotates.',crop:'Drag the corners or draw a new box, then <b>Apply crop</b>.',gif:''};
function setTab(t){
  tab=t;store.set('tab',t);$$('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));$$('#photoApp .pane').forEach(p=>p.classList.toggle('on',p.id==='p-'+t));
  if(t!=='cutout')setTool('move');
  if(t==='looks')renderLooks();if(t==='gif')renderGL();
  refreshStage();updHint();draw();
}
function updHint(){
  let h=hints[tab]||'';
  if(tab==='cutout')h={move:'Pick a touch-up tool, or remove the background above.',wand:'<b>Click</b> a color to erase it.',erase:'<b>Paint</b> over areas to erase them.',restore:'<b>Paint</b> to bring erased areas back.',lasso:'<b>Draw around</b> anything to cut it into its own layer.'}[tool];
  if(tab==='gif')h=gsrc==='animate'?'Live preview. Press <b>Make GIF</b> when it looks right.':gsrc==='frames'?(photos.length?'Preview of your slideshow.':''):'';
  if(isSample&&tab!=='gif')h='Sample picture. <b>Open</b> or drop your own photo. · '+h;
  $('#hint').innerHTML=h;
}
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setTab(b.dataset.tab)});

/* ---------- color grid component (shared with the video module) ---------- */
function hsl(h,s,l){s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>Math.round(255*(l-a*Math.max(-1,Math.min(k(n)-3,9-k(n),1)))).toString(16).padStart(2,'0');return'#'+f(0)+f(8)+f(4)}
const PALETTE=[...[100,92,82,70,58,46,34,22,12,0].map(l=>hsl(0,0,l)),...[88,72,56,42,28].flatMap(l=>[0,22,42,56,95,150,185,212,262,318].map(h=>hsl(h,l>80?90:78,l)))];
function colorGrid(el,o){
  let val=o.value;const specials=[];
  if(o.transparent)specials.push(['transparent','Transparent','chk-bg']);
  if(o.photo)specials.push(['photo','Same as photo','']);
  el.className='cg';
  el.innerHTML=(specials.length?`<div class="sp2">${specials.map(([v,n,c])=>`<button class="spc" data-v="${v}"><i class="${c}"${v==='photo'?' style="background:linear-gradient(135deg,#ff9a5a,#2747d8)"':''}></i>${n}</button>`).join('')}</div>`:'')
    +`<div class="grid">${PALETTE.map(c=>`<button class="sw" data-v="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}</div>`
    +`<div class="cur"><input type="color" aria-label="Custom color"><span>Any color</span>${window.EyeDropper?'<button class="spc" data-eye>Pick from screen</button>':''}</div>`;
  const inp=el.querySelector('input[type=color]');
  const mark=()=>{el.querySelectorAll('[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v.toLowerCase()===String(val).toLowerCase()));if(/^#/.test(val))inp.value=val};
  const pick=(v,done)=>{val=v;mark();o.onPick(v,done)};
  el.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-eye')){try{const r=await new EyeDropper().open();pick(r.sRGBHex,true)}catch{}return}
    pick(b.dataset.v,true)});
  inp.addEventListener('input',()=>pick(inp.value,false));inp.addEventListener('change',()=>pick(inp.value,true));
  mark();return{set(v){val=v;mark()}};
}

/* ---------- adjust ---------- */
const SL=[['bright','Brightness',-100,100],['contrast','Contrast',-100,100],['shadow','Shadows',-100,100],['hilite','Highlights',-100,100],['sat','Saturation',-100,100],['hue','Hue',-180,180],['warm','Warmth',-100,100],['sharp','Sharpen',0,100],['sepia','Sepia',0,100],['fade','Fade',0,100],['vig','Vignette',0,100],['grain','Grain',0,100],['blur','Blur',0,100],['pixel','Pixelate',0,100]];
$('#sliders').innerHTML=SL.map(([k,l,a,b])=>`<div class="sl"><label for="s-${k}">${l}</label><output id="o-${k}">0</output><input type="range" id="s-${k}" data-k="${k}" min="${a}" max="${b}" value="0"></div>`).join('');
$('#sliders').addEventListener('input',e=>{const k=e.target.dataset.k;if(!k)return;adj[k]=+e.target.value;$('#o-'+k).textContent=e.target.value;draw()});
$('#sliders').addEventListener('change',e=>{if(e.target.dataset.k){commit();lookSel()}});
$('#sliders').addEventListener('dblclick',e=>{const k=e.target.dataset.k;if(!k)return;adj[k]=0;syncUI();draw();commit()});
$('#invert').addEventListener('change',e=>{adj.invert=e.target.checked?1:0;draw();commit()});
$('#adjReset').addEventListener('click',()=>{adj={...A0,...keepGeo(adj)};syncUI();draw();commit()});

/* ---------- looks ---------- */
const LOOKS=[['Original',{}],['Vivid',{sat:35,contrast:15,bright:3}],['Warm',{warm:45,sat:10}],['Cool',{warm:-45,sat:5}],['Mono',{sat:-100,contrast:15}],['Noir',{sat:-100,contrast:45,vig:55,bright:-5}],['Sepia',{sepia:80,vig:25}],['Vintage',{sepia:35,fade:45,contrast:-10,vig:35,grain:25}],['Faded',{fade:60,sat:-20}],['Pop',{sat:70,contrast:25}],['Dreamy',{bright:10,fade:30,warm:15,sat:-10,blur:6}],['Cyber',{hue:-40,sat:40,contrast:20,warm:-30}],['Sunset',{warm:60,hue:-10,sat:25,vig:30}],['Film',{grain:45,contrast:10,fade:15}],['Retro pixel',{pixel:30,sat:25}],['Invert',{invert:1}]];
let lookDirty=true;
$('#looks').innerHTML=LOOKS.map(([n],i)=>`<button class="look" data-i="${i}"><canvas width="1" height="1"></canvas><span>${n}</span></button>`).join('');
function renderLooks(){
  if(!base||!lookDirty)return lookSel();lookDirty=false;
  const s=96/Math.min(base.width,base.height),sw=Math.round(base.width*s),sh=Math.round(base.height*s),src=cv(96,96);
  cx(src).drawImage(base,(96-sw)/2,(96-sh)/2,sw,sh);
  $$('.look canvas').forEach((c,i)=>{c.width=96;c.height=96;const x=c.getContext('2d');x.clearRect(0,0,96,96);x.drawImage(layer(src,96,96,{...A0,...LOOKS[i][1]},3),0,0)});
  lookSel();
}
function lookSel(){const cur=JSON.stringify({...adj,...keepGeo(A0)});$$('.look').forEach((b,i)=>b.classList.toggle('on',JSON.stringify({...A0,...LOOKS[i][1]})===cur))}
$('#looks').addEventListener('click',e=>{const b=e.target.closest('.look');if(!b)return;adj={...A0,...LOOKS[+b.dataset.i][1],...keepGeo(adj)};syncUI();draw();commit();lookSel()});

/* ---------- cutout ---------- */
function setTool(t){tool=t;$$('#tools .chip').forEach(b=>b.classList.toggle('on',b.dataset.tool===t));view.style.cursor=t==='wand'||t==='lasso'?'crosshair':t==='move'?'default':'none';if(t!=='move'){sel=-1}updHint();draw()}
$('#tools').addEventListener('click',e=>{const b=e.target.closest('.chip');if(b)setTool(b.dataset.tool)});
$('#tol').addEventListener('input',e=>$('#tolO').textContent=e.target.value);
$('#brush').addEventListener('input',e=>{$('#brushO').textContent=e.target.value;draw()});
const brushR=()=>+$('#brush').value/1000*Math.max(base.width,base.height)/2;
function floodClear(src,seeds,ref,tolV,contig){
  const w=src.width,h=src.height,c=clone(src),x=cx(c),id=x.getImageData(0,0,w,h),d=id.data,T=tolV*1.7,S=T*.35+8,[rr,rg,rb]=ref;
  const dist=p=>d[p+3]===0?0:Math.max(Math.abs(d[p]-rr),Math.abs(d[p+1]-rg),Math.abs(d[p+2]-rb));
  const soft=(p,dd)=>{const a=Math.round(255*(dd-T)/S);if(a<d[p+3])d[p+3]=a};
  if(!contig){for(let p=0;p<d.length;p+=4){const dd=dist(p);if(dd<=T)d[p+3]=0;else if(dd<T+S)soft(p,dd)}}
  else{
    const seen=new Uint8Array(w*h),st=new Int32Array(w*h);let sp=0;
    for(const s of seeds){if(!seen[s]&&dist(s*4)<=T){seen[s]=1;st[sp++]=s}}
    while(sp){const i=st[--sp];d[i*4+3]=0;const xx=i%w;
      const nb=[xx>0?i-1:-1,xx<w-1?i+1:-1,i-w,i+w];
      for(const n of nb){if(n<0||n>=w*h||seen[n])continue;seen[n]=1;const p=n*4,dd=dist(p);if(dd<=T)st[sp++]=n;else if(dd<T+S)soft(p,dd)}}
  }
  x.putImageData(id,0,0);return c;
}
function wandAt(p){
  const w=base.width,h=base.height,X=Math.min(w-1,Math.floor(p.x*w)),Y=Math.min(h-1,Math.floor(p.y*h)),px=cx(base).getImageData(X,Y,1,1).data;
  if(px[3]===0)return toast('That spot is already clear');
  setBase(floodClear(base,[Y*w+X],[px[0],px[1],px[2]],+$('#tol').value,$('#contig').checked));commit();draw();
}
function autoCut(src,tol){
  const w=src.width,h=src.height,d=cx(src).getImageData(0,0,w,h).data,seeds=[],cnt=new Map();
  const add=i=>{seeds.push(i);const p=i*4;if(d[p+3]<200)return;const k=(d[p]>>4)<<8|(d[p+1]>>4)<<4|(d[p+2]>>4);cnt.set(k,(cnt.get(k)||0)+1)};
  for(let x=0;x<w;x++){add(x);add((h-1)*w+x)}for(let y=1;y<h-1;y++){add(y*w);add(y*w+w-1)}
  if(!cnt.size)return null;
  let best=0,bk=0;cnt.forEach((v,k)=>{if(v>best){best=v;bk=k}});
  let sr=0,sg=0,sb=0,n=0;for(const i of seeds){const p=i*4;if(d[p+3]<200)continue;const k=(d[p]>>4)<<8|(d[p+1]>>4)<<4|(d[p+2]>>4);if(k===bk){sr+=d[p];sg+=d[p+1];sb+=d[p+2];n++}}
  return floodClear(src,seeds,[sr/n,sg/n,sb/n],Math.max(18,tol),true);
}
$('#autoBtn').addEventListener('click',()=>{
  if(!base)return;const c=autoCut(base,+$('#tol').value);if(!c)return toast('The edges are already transparent');
  setBase(c);commit();draw();toast('Background removed. Use Eraser or Restore to touch up.');
});
/* change every photo: fn(canvas) -> canvas or null */
async function eachDoc(label,fn){
  stash();let n=0;showBusy(label,0);
  try{for(let i=0;i<docs.length;i++){if(cancel)break;const d=docs[i],c=await fn(d.base,d);
      if(c){d.base=c;if(d.pristine.width!==c.width||d.pristine.height!==c.height)d.pristine=c;d.hist.push({base:d.base,pristine:d.pristine,adj:{...d.adj},bg:{...d.bg},layers:d.layers.map(t=>({...t}))});d.fut=[];n++}
      setBusy(`${label} ${i+1} of ${docs.length}`,(i+1)/docs.length);await tick()}}
  finally{hideBusy();const c=cur;cur=-1;activate(c);docs.forEach(updThumb)}
  return n;
}
let bgr=null;
async function aiCut(src,onp){
  bgr=bgr||await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.4.5/+esm');
  const blob=await new Promise(r=>src.toBlob(r,'image/png'));
  const out=await bgr.removeBackground(blob,{model:$('#aiModel').value,proxyToWorker:false,progress:(k,c,t)=>{if(t&&onp)onp(k,c/t)}});
  const bmp=await createImageBitmap(out),c=cv(src.width,src.height);cx(c).drawImage(bmp,0,0,c.width,c.height);return c;
}
const aiFail=err=>{console.warn(err);$('#aiNote').innerHTML='The AI model could not load here. It works when this page is opened from your own website or computer with internet access. Meanwhile, try <b>Remove solid background</b> or the Magic wand.';toast('AI background removal is unavailable here')};
$('#aiBtn').addEventListener('click',async()=>{
  if(!base||busy)return;showBusy('Loading the AI model…',0);
  try{const c=await aiCut(base,(k,p)=>setBusy(k.includes('fetch')?'Downloading AI model (first time only)…':'Finding the subject…',p));if(cancel)return;
    setBase(c);commit();draw();toast('Background removed');$('#aiNote').textContent='Done. Use Restore to bring back anything the AI missed.'}
  catch(err){aiFail(err)}finally{hideBusy()}
});
$('#aiLift').addEventListener('click',async()=>{
  if(!base||busy)return;showBusy('Loading the AI model…',0);
  try{const c=await aiCut(base,(k,p)=>setBusy(k.includes('fetch')?'Downloading AI model (first time only)…':'Finding the subject…',p));if(cancel)return;
    const t=trim(layer(c,base.width,base.height,adj,7));if(!t)throw 'empty';
    layers.push({type:'image',img:t.c,x:(t.x+t.w/2)/base.width,y:(t.y+t.h/2)/base.height,w:t.w/base.width,rot:0,op:1,hide:false,shadow:false,name:'Subject'});sel=layers.length-1;commit();setTab('layers');syncLayers();draw();
    toast('Subject is now its own layer. Text below it in the list sits behind the subject.')}
  catch(err){aiFail(err)}finally{hideBusy()}
});
$('#aiAll').addEventListener('click',async()=>{
  if(busy||docs.length<2)return;
  try{showBusy('Loading the AI model…',0);await aiCut(cv(8,8));hideBusy()}catch(err){hideBusy();return aiFail(err)}
  const n=await eachDoc('Removing backgrounds…',s=>aiCut(s));toast(`Removed the background from ${n} photos`);
});
$('#bgs').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;if(b.dataset.bg==='image'&&!bg.img)return $('#bgFile').click();bg={...bg,mode:b.dataset.bg};syncUI();draw();commit()});
$('#bg1').addEventListener('input',e=>{bg.c1=e.target.value;if(bg.mode==='none')bg.mode='color';syncBg();draw()});
$('#bg2').addEventListener('input',e=>{bg.c2=e.target.value;if(bg.mode==='none'||bg.mode==='color')bg.mode='grad';syncBg();draw()});
$('#bg1').addEventListener('change',commit);$('#bg2').addEventListener('change',commit);
$('#bgImgBtn').addEventListener('click',()=>$('#bgFile').click());
$('#bgFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;bg={...bg,img:await fileToCanvas(f,2400),mode:'image'};syncUI();draw();commit()});

/* ---------- text ---------- */
/* ---------- layers ---------- */
$('#tFont').innerHTML=FONTS.map(f=>`<option>${f}</option>`).join('');
const SHAPES=[['rect','Square'],['pill','Pill'],['circle','Circle'],['star','Star'],['heart','Heart'],['arrow','Arrow'],['line','Line']];
const STICKERS=['😀','😂','😍','🥰','🥳','😎','🤩','😭','😡','🤯','👍','👏','🙌','💪','🔥','✨','💯','❤️','💔','💖','⭐','🌈','☀️','🌙','⚡','🎉','🎁','🎂','🍕','☕','🐶','🐱','🦋','🌸','🌴','💎','👑','🚀','📸','💬','✅','❌'];
const isText=L=>L&&(L.type==='text'||!L.type);
function scaleLayer(L,f){if(isText(L))L.size*=f;else{L.w*=f;if(L.type==='shape')L.h*=f}}
function trim(c){const w=c.width,h=c.height,d=cx(c).getImageData(0,0,w,h).data;let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(d[(y*w+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  if(x1<0)return null;const tw=x1-x0+1,th=y1-y0+1,o=cv(tw,th);cx(o).drawImage(c,x0,y0,tw,th,0,0,tw,th);return{c:o,x:x0,y:y0,w:tw,h:th}}
function pushLayer(L){if(!base)return;layers.push({x:.5,y:.5,rot:0,op:1,hide:false,shadow:false,...L});sel=layers.length-1;setTool('move');syncLayers();draw();commit()}
function addText(){pushLayer({type:'text',t:'Your text here',size:.09,font:'Anton',color:'#ffffff',stroke:'#000000',sw:.12,upper:true,y:layers.some(isText)?.5:.86});if(tab!=='layers')setTab('layers');$('#tT').focus();$('#tT').select()}
function addImageLayer(c,name){
  const W=base.width,H=base.height,w=Math.min(.6,.6*H*c.width/(W*c.height));pushLayer({type:'image',img:c,w,name:name||'Image'});
}
const picks={sh:$('#shPick'),st:$('#stPick')};
function togglePick(k){Object.entries(picks).forEach(([n,el])=>{el.hidden=n!==k||!el.hidden});$('#shAdd').classList.toggle('on',!picks.sh.hidden);$('#stAdd').classList.toggle('on',!picks.st.hidden)}
$('#tAdd').addEventListener('click',addText);
$('#iAdd').addEventListener('click',()=>$('#iFile').click());
$('#iFile').addEventListener('change',async e=>{const fs=[...e.target.files];e.target.value='';for(const f of fs){try{addImageLayer(await fileToCanvas(f,2000),f.name.replace(/\.[^.]+$/,''))}catch{toast('Could not open '+f.name)}}});
$('#shAdd').addEventListener('click',()=>togglePick('sh'));$('#stAdd').addEventListener('click',()=>togglePick('st'));
picks.sh.innerHTML=SHAPES.map(([k,n])=>`<button data-k="${k}" title="${n}" aria-label="${n}"><canvas width="80" height="80"></canvas></button>`).join('');
$$('#shPick canvas').forEach((c,i)=>{const x=c.getContext('2d'),k=SHAPES[i][0];x.translate(40,40);shapePath(x,k,k==='line'?64:k==='arrow'||k==='pill'?64:56,k==='line'?6:k==='arrow'?36:k==='pill'?30:56);x.fillStyle='#ff5a36';x.fill()});
picks.sh.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;togglePick('');const k=b.dataset.k;pushLayer({type:'shape',kind:k,w:k==='line'?.5:k==='arrow'||k==='pill'?.4:.3,h:k==='line'?.012:k==='arrow'?.2:k==='pill'?.14:.3,color:'#ff5a36'})});
picks.st.innerHTML=STICKERS.map(s=>`<button data-s="${s}" aria-label="Sticker ${s}">${s}</button>`).join('');
picks.st.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;togglePick('');pushLayer({type:'text',t:b.dataset.s,size:.16,font:'Outfit',color:'#000000',stroke:'#ffffff',sw:0,upper:false,sticker:true})});
$('#docPick').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;stash();const i=+b.dataset.i,st=docState(docs[i],i),k=Math.min(1,1600/Math.max(st.src.width,st.src.height));addImageLayer(compose(st.src.width*k,st.src.height*k,{...st,bg:st.bg.mode==='none'?null:st.bg}),docs[i].name)});
function layerName(L){return isText(L)?(L.sticker?'Sticker '+L.t:(L.t.split('\n')[0]||'(empty text)')):L.type==='image'?(L.name||'Image'):(SHAPES.find(s=>s[0]===L.kind)||['','Shape'])[1]}
function layerThumb(L){const c=cv(80,80),x=c.getContext('2d'),C={...L,x:.5,y:.5,rot:0,hide:false,shadow:false,op:1},m=layerBox(x,C,80);scaleLayer(C,Math.min(70/m.w,70/m.h));drawLayers(x,80,80,[C]);return c}
function syncLayers(){if(tab==='gif')renderGL();
  if(sel>=layers.length)sel=layers.length-1;
  const list=$('#lList');list.textContent='';
  for(let i=layers.length-1;i>=0;i--){const L=layers[i],r=document.createElement('div');r.className='lr'+(i===sel?' on':'')+(L.hide?' hid':'');
    r.append(layerThumb(L));const n=document.createElement('span');n.textContent=layerName(L);r.append(n);
    const g=document.createElement('div');g.className='row';
    [['eye',L.hide?'Show':'Hide',L.hide?'◌':'●'],['up','Move up','↑'],['dn','Move down','↓'],['del','Delete','✕']].forEach(([a,t,ic])=>{const b=document.createElement('button');b.className='mini';b.dataset.a=a;b.title=t;b.setAttribute('aria-label',t);b.textContent=ic;g.append(b)});
    r.append(g);r.addEventListener('click',e=>{const b=e.target.closest('button');
      if(b){const a=b.dataset.a;if(a==='del'){layers.splice(i,1);if(sel===i)sel=-1;else if(sel>i)sel--;commit();syncLayers();draw();toast('Layer deleted','Undo',undo);return}if(a==='eye')L.hide=!L.hide;else{const j=i+(a==='up'?1:-1);if(j<0||j>=layers.length)return;[layers[i],layers[j]]=[layers[j],layers[i]];if(sel===i)sel=j;else if(sel===j)sel=i}commit()}
      else{sel=i;setTool('move')}
      syncLayers();draw()});
    list.append(r)}
  if(base){const r=document.createElement('div');r.className='lr base';const c=cv(80,80);const k=Math.min(80/base.width,80/base.height);c.getContext('2d').drawImage(base,(80-base.width*k)/2,(80-base.height*k)/2,base.width*k,base.height*k);r.append(c);const n=document.createElement('span');n.textContent=base._blank?'Background (color is in Crop)':'Photo (edit it in Adjust and Cutout)';r.append(n);if(!base._blank){const mv=document.createElement('button');mv.className='mini';mv.textContent='Make movable';mv.style.padding='0 8px';mv.title='Turn the photo into a layer you can move and resize';mv.addEventListener('click',photoToLayer);r.append(mv)}list.append(r)}
  $('#fromDocs').hidden=docs.length<2;
  if(docs.length>1){$('#docPick').innerHTML=docs.map((d,i)=>i===cur?'':`<button data-i="${i}" aria-label="Add ${d.name.replace(/[<>&"']/g,'')}"><canvas width="1" height="1"></canvas></button>`).join('');$$('#docPick button').forEach(b=>{const c=b.querySelector('canvas'),t=docs[+b.dataset.i].th;c.width=t.width;c.height=t.height;c.getContext('2d').drawImage(t,0,0)})}
  const L=layers[sel];$('#props').style.display=L?'block':'none';if(!L)return;
  $('#propH').textContent='Selected: '+(isText(L)?(L.sticker?'sticker':'text'):L.type==='image'?'image':'shape');
  $('#pText').style.display=isText(L)&&!L.sticker?'block':'none';$('#pShape').style.display=L.type==='shape'?'block':'none';$('#pImg').style.display=L.type==='image'?'block':'none';
  if(isText(L)){$('#tT').value=L.t;$('#tFont').value=L.font;$('#tColor').value=L.color;$('#tStroke').value=L.stroke;$('#tSw').value=Math.round(L.sw*100);$('#tSwO').textContent=Math.round(L.sw*100);$('#tUpper').checked=!!L.upper}
  if(L.type==='shape')$('#shColor').value=L.color;
  const op=Math.round((L.op??1)*100),rd=Math.round((L.rot||0)*180/Math.PI);$('#lOp').value=op;$('#lOpO').textContent=op+'%';$('#lRot').value=rd;$('#lRotO').textContent=rd+'°';$('#lShadow').checked=!!L.shadow;LADJ.forEach(([k])=>{const v=(L.adj&&L.adj[k])||0;$('#la-'+k).value=v;$('#lao-'+k).textContent=v});$('#lAnim').value=L.anim||'none';$('#lAspd').value=L.aspd||1;
}
$('#lAdj').innerHTML=LADJ.map(([k,n,a,b])=>`<div class="sl"><label for="la-${k}">${n}</label><output id="lao-${k}">0</output><input type="range" id="la-${k}" data-k="${k}" min="${a}" max="${b}" value="0"></div>`).join('');
$('#lAdj').addEventListener('input',e=>{const k=e.target.dataset.k,L=layers[sel];if(!k||!L)return;L.adj={...(L.adj||{}),[k]:+e.target.value};$('#lao-'+k).textContent=e.target.value;draw()});
$('#lAdj').addEventListener('change',e=>{if(e.target.dataset.k){commit();syncLayers()}});
$('#lAdj').addEventListener('dblclick',e=>{const k=e.target.dataset.k,L=layers[sel];if(!k||!L)return;L.adj={...(L.adj||{}),[k]:0};syncLayers();draw();commit()});
$('#lAdjReset').addEventListener('click',()=>{const L=layers[sel];if(!L)return;L.adj=null;syncLayers();draw();commit()});
$('#lAdjMatch').addEventListener('click',()=>{const L=layers[sel];if(!L)return;const o={};['bright','contrast','shadow','hilite','sat','hue','warm','sepia','fade'].forEach(k=>{if(adj[k])o[k]=adj[k]});L.adj=o;syncLayers();draw();commit();toast('This layer now uses the same color settings as the photo')});
$('#lAnim').innerHTML=LANIMS.map(([k,n])=>`<option value="${k}">${n}</option>`).join('');
const lset=(k,v)=>{const L=layers[sel];if(!L)return;L[k]=v;if(k==='font')document.fonts.load(`40px "${v}"`).then(draw);draw()};
$('#tT').addEventListener('input',e=>{lset('t',e.target.value);const n=$('#lList .lr.on span');if(n)n.textContent=e.target.value.split('\n')[0]||'(empty text)'});
$('#tFont').addEventListener('input',e=>lset('font',e.target.value));
$('#tColor').addEventListener('input',e=>lset('color',e.target.value));
$('#tStroke').addEventListener('input',e=>lset('stroke',e.target.value));
$('#shColor').addEventListener('input',e=>lset('color',e.target.value));
$('#tSw').addEventListener('input',e=>{lset('sw',e.target.value/100);$('#tSwO').textContent=e.target.value});
$('#tUpper').addEventListener('change',e=>lset('upper',e.target.checked));
$('#lOp').addEventListener('input',e=>{lset('op',e.target.value/100);$('#lOpO').textContent=e.target.value+'%'});
$('#lRot').addEventListener('input',e=>{lset('rot',e.target.value*Math.PI/180);$('#lRotO').textContent=e.target.value+'°'});
$('#lShadow').addEventListener('change',e=>lset('shadow',e.target.checked));
$('#lAnim').addEventListener('input',e=>lset('anim',e.target.value));$('#lAspd').addEventListener('input',e=>lset('aspd',+e.target.value));
['#tT','#tFont','#tColor','#tStroke','#shColor','#tSw','#tUpper','#lOp','#lRot','#lShadow','#lAnim','#lAspd'].forEach(q=>$(q).addEventListener('change',()=>{commit();syncLayers()}));
const withSel=fn=>()=>{const L=layers[sel];if(!L)return;fn(L);syncLayers();draw();commit()};
$('#lFront').addEventListener('click',withSel(L=>{layers.splice(sel,1);layers.push(L);sel=layers.length-1}));
$('#lBack').addEventListener('click',withSel(L=>{layers.splice(sel,1);layers.unshift(L);sel=0}));
$('#lCenter').addEventListener('click',withSel(L=>{L.x=.5;L.y=.5}));
$('#lDup').addEventListener('click',withSel(L=>{layers.push({...L,x:Math.min(.95,L.x+.04),y:Math.min(.95,L.y+.04)});sel=layers.length-1}));
$('#lDel').addEventListener('click',withSel(()=>{layers.splice(sel,1);sel=-1}));
$('#imFlip').addEventListener('click',withSel(L=>{L.flip=!L.flip}));
$('#imCut').addEventListener('click',async()=>{
  const L=layers[sel];if(!L||L.type!=='image'||busy)return;showBusy('Removing the background…',0);let c=null;
  try{c=await aiCut(L.img,(k,p)=>setBusy(k.includes('fetch')?'Downloading AI model (first time only)…':'Removing the background…',p))}catch{c=autoCut(L.img,+$('#tol').value);if(c)toast('Used plain-background removal (AI unavailable here)')}
  hideBusy();if(!c)return toast('Could not find a background to remove');
  const t=trim(c);if(!t)return toast('Nothing left after removing the background');
  const W=base.width,H=base.height,s=L.w*W/L.img.width,ox=(t.x+t.w/2-L.img.width/2)*s*(L.flip?-1:1),oy=(t.y+t.h/2-L.img.height/2)*s,r=L.rot||0;
  L.x+=(ox*Math.cos(r)-oy*Math.sin(r))/W;L.y+=(ox*Math.sin(r)+oy*Math.cos(r))/H;L.w=t.w*s/W;L.img=t.c;syncLayers();draw();commit();
});
function nudge(dx,dy){const L=layers[sel];if(!L)return;L.x+=dx;L.y+=dy;draw();clearTimeout(nT);nT=setTimeout(commit,400)}let nT=0;

/* ---------- crop & transform ---------- */
function resetCrop(){crop={x:0,y:0,w:1,h:1};if(cropAR&&base)fitAR()}
function fitAR(){const W=base.width,H=base.height;let w=1,h=W/cropAR/H;if(h>1){h=1;w=H*cropAR/W}crop={x:(1-w)/2,y:(1-h)/2,w,h}}
$('#ars').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;cropAR=+b.dataset.ar;$$('#ars .chip').forEach(c=>c.classList.toggle('on',c===b));resetCrop();draw()});
$('#cReset').addEventListener('click',()=>{resetCrop();draw()});
$('#cApply').addEventListener('click',()=>{
  if(!base)return;const W=base.width,H=base.height,sx=Math.round(crop.x*W),sy=Math.round(crop.y*H),sw=Math.max(1,Math.round(crop.w*W)),sh=Math.max(1,Math.round(crop.h*H));
  if(sw===W&&sh===H)return toast('Drag the box corners to choose an area first');
  const cut=s=>{const c=cv(sw,sh);cx(c).drawImage(s,sx,sy,sw,sh,0,0,sw,sh);return c};
  const np=cut(pristine);layers.forEach(t=>{t.x=(t.x-crop.x)/crop.w;t.y=(t.y-crop.y)/crop.h;scaleLayer(t,1/crop.w)});
  setBase(cut(base),true);pristine=np;resetCrop();commit();draw();toast('Cropped');
});
function xform(fn){const a=fn(base),b=pristine===base?a:fn(pristine);setBase(a,true);pristine=b;resetCrop();commit();draw()}
const rot=dir=>s=>{const c=cv(s.height,s.width),x=cx(c);x.translate(c.width/2,c.height/2);x.rotate(dir*Math.PI/2);x.drawImage(s,-s.width/2,-s.height/2);return c};
const flip=(h)=>s=>{const c=cv(s.width,s.height),x=cx(c);x.translate(h?s.width:0,h?0:s.height);x.scale(h?-1:1,h?1:-1);x.drawImage(s,0,0);return c};
const rotLayers=dir=>{const f=base.width/base.height;layers.forEach(L=>{const x=L.x,y=L.y;if(dir>0){L.x=1-y;L.y=x}else{L.x=y;L.y=1-x}scaleLayer(L,f);L.rot=(L.rot||0)+dir*Math.PI/2})};
$('#rotL').addEventListener('click',()=>{if(!base)return;rotLayers(-1);xform(rot(-1))});$('#rotR').addEventListener('click',()=>{if(!base)return;rotLayers(1);xform(rot(1))});
$('#flipH').addEventListener('click',()=>{if(!base)return;layers.forEach(t=>{t.x=1-t.x;t.rot=-(t.rot||0);if(t.type==='image')t.flip=!t.flip});xform(flip(true))});
$('#flipV').addEventListener('click',()=>{if(!base)return;layers.forEach(t=>{t.y=1-t.y;if(t.type==='image'){t.flip=!t.flip;t.rot=Math.PI-(t.rot||0)}else t.rot=-(t.rot||0)});xform(flip(false))});
const geoIn=(id,key,f,o)=>{$(id).addEventListener('input',e=>{adj[key]=f(e.target);$(id+'O').textContent=o(e.target);draw()});$(id).addEventListener('change',()=>{commit();thumbSoon()})};
geoIn('#cStr','straight',e=>+e.value,e=>(+e.value).toFixed(1).replace('.0','')+'°');geoIn('#cPad','pad',e=>+e.value,e=>e.value+'%');
$('#cFill').addEventListener('change',e=>{adj.sfill=e.target.checked?1:0;draw();commit()});
$('#cStr').addEventListener('dblclick',()=>{adj.straight=0;syncGeo();draw();commit()});
function syncGeo(){$('#cStr').value=adj.straight||0;$('#cStrO').textContent=(adj.straight||0)+'°';$('#cPad').value=adj.pad||0;$('#cPadO').textContent=(adj.pad||0)+'%';$('#cFill').checked=(adj.sfill??1)==1}
const bgVal=()=>bg.mode==='none'?'transparent':bg.mode==='color'?bg.c1:'';
const setBgFromGrid=(v,done)=>{if(v==='transparent')bg={...bg,mode:'none'};else bg={...bg,mode:'color',c1:v};syncBg();draw();if(done)commit()};
const bgGrids=[colorGrid($('#bgGrid'),{value:'transparent',transparent:true,onPick:setBgFromGrid}),colorGrid($('#cBgGrid'),{value:'transparent',transparent:true,onPick:setBgFromGrid})];
function syncResize(){if(base){$('#rw').value=base.width;$('#rh').value=base.height;$('#cvW').value=base.width;$('#cvH').value=base.height}}
$('#rw').addEventListener('input',e=>{if(base)$('#rh').value=Math.round(e.target.value*base.height/base.width)||''});
$('#rh').addEventListener('input',e=>{if(base)$('#rw').value=Math.round(e.target.value*base.width/base.height)||''});
/* canvas size: scale photo and layers together */
let cvMode='fit';
function syncCv(){if(base){$('#cvW').value=base.width;$('#cvH').value=base.height}}
$('#cvSizes').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;$('#cvW').value=b.dataset.w;$('#cvH').value=b.dataset.h;$$('#cvSizes .chip').forEach(c=>c.classList.toggle('on',c===b))});
$('#cvMode').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;cvMode=b.dataset.m;$$('#cvMode .chip').forEach(c=>c.classList.toggle('on',c===b))});
['#cvW','#cvH'].forEach(s=>$(s).addEventListener('input',()=>$$('#cvSizes .chip').forEach(c=>c.classList.remove('on'))));
$('#cvApply').addEventListener('click',()=>{
  if(!base)return;const W=Math.round(+$('#cvW').value),H=Math.round(+$('#cvH').value);
  if(!(W>=16&&H>=16&&W<=8000&&H<=8000))return toast('Pick a size between 16 and 8000 pixels');
  const W0=base.width,H0=base.height,s=(cvMode==='fill'?Math.max:Math.min)(W/W0,H/H0),ox=(W-W0*s)/2,oy=(H-H0*s)/2;
  const f=c=>{const n=cv(W,H),x=cx(n);x.imageSmoothingQuality='high';x.drawImage(c,ox,oy,W0*s,H0*s);return n};
  layers.forEach(L=>{L.x=(L.x*W0*s+ox)/W;L.y=(L.y*H0*s+oy)/H;scaleLayer(L,W0*s/W)});
  const nb=f(base),np=pristine===base?nb:f(pristine);setBase(nb,true);pristine=np;resetCrop();commit();draw();syncCv();
  toast(`Canvas is now ${W} × ${H}`+(cvMode==='fit'&&(Math.abs(W/H-W0/H0)>.01)?'. Pick a fill color above for the empty space.':''));
});
/* turn the main photo into a movable layer */
function photoToLayer(){
  if(!base)return;const W=base.width,H=base.height,t=trim(layer(base,W,H,adj,7));
  if(!t)return toast('The photo is empty already. Everything is in layers.');
  layers.unshift({type:'image',img:t.c,x:(t.x+t.w/2)/W,y:(t.y+t.h/2)/H,w:t.w/W,rot:0,op:1,hide:false,shadow:false,name:'Main photo'});
  const bl=cv(W,H);bl._blank=true;setBase(bl,true);adj={...A0};sel=0;commit();setTab('layers');syncUI();draw();
  toast('The photo is now a layer. Drag it, or use the corners to resize.');
}
$('#toLayer').addEventListener('click',photoToLayer);

$('#rApply').addEventListener('click',()=>{
  if(!base)return;const w=Math.round(+$('#rw').value),h=Math.round(+$('#rh').value);
  if(!(w>0&&h>0&&w<=8000&&h<=8000))return toast('Pick a size between 1 and 8000 pixels');
  xform(s=>{const c=cv(w,h),x=cx(c);x.imageSmoothingQuality='high';x.drawImage(s,0,0,w,h);return c});toast(`Resized to ${w} × ${h}`);
});

/* ---------- pointer ---------- */
let drag=null;
const pt=e=>{const r=view.getBoundingClientRect();return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height)),r}};
const pvp=p=>({x:p.x*view.width,y:p.y*view.height});
function toLocal(P,b){const dx=P.x-b.x,dy=P.y-b.y,c=Math.cos(-b.r),s=Math.sin(-b.r);return{x:dx*c-dy*s,y:dx*s+dy*c}}
function hitLayer(P){const pad=4*hk();for(let i=layers.length-1;i>=0;i--){const b=bbs[i];if(!b)continue;const l=toLocal(P,b);if(Math.abs(l.x)<=b.w/2+pad&&Math.abs(l.y)<=b.h/2+pad)return i}return -1}
function handleAt(P){if(sel<0||!bbs[sel])return null;const b=bbs[sel],l=toLocal(P,b),k=hk(),R=16*k;
  if(Math.hypot(l.x,l.y+b.h/2+26*k)<R)return'rot';
  for(const[a,c]of[[-1,-1],[1,-1],[-1,1],[1,1]])if(Math.hypot(l.x-a*b.w/2,l.y-c*b.h/2)<R)return'scale';return null}
function doLasso(){
  const W=base.width,H=base.height,m=cv(W,H),mx=cx(m);mx.beginPath();lasso.forEach(q=>mx.lineTo(q.x*W,q.y*H));mx.closePath();mx.fillStyle='#000';mx.fill();
  const piece=layer(base,W,H,adj,7),px=cx(piece);px.globalCompositeOperation='destination-in';px.drawImage(m,0,0);
  const t=trim(piece);if(!t)return toast('Nothing there to cut');
  if(!$('#lassoCopy').checked){const nb=clone(base),nx=cx(nb);nx.globalCompositeOperation='destination-out';nx.drawImage(m,0,0);setBase(nb)}
  layers.push({type:'image',img:t.c,x:(t.x+t.w/2)/W,y:(t.y+t.h/2)/H,w:t.w/W,rot:0,op:1,hide:false,shadow:false,name:$('#lassoCopy').checked?'Copied piece':'Cut piece'});
  sel=layers.length-1;commit();setTab('layers');syncLayers();draw();toast('Now a layer. Drag it anywhere, resize or rotate it.');
}
function rectFrom(A,P){
  const sx=P.x<A.x?-1:1,sy=P.y<A.y?-1:1,mw=sx<0?A.x:1-A.x,mh=sy<0?A.y:1-A.y;let w=Math.abs(P.x-A.x),h=Math.abs(P.y-A.y);
  if(cropAR){const k=base.width/base.height/cropAR;if(h>w*k)w=h/k;h=w*k;let s=1;if(w>mw)s=Math.min(s,mw/w);if(h>mh)s=Math.min(s,mh/h);w*=s;h*=s}
  else{w=Math.min(w,mw);h=Math.min(h,mh)}
  return{x:sx<0?A.x-w:A.x,y:sy<0?A.y-h:A.y,w,h};
}
function paintBrush(a,b){
  const x=cx(base),r=brushR(),W=base.width,H=base.height,ax=a.x*W,ay=a.y*H,bx=b.x*W,by=b.y*H,steps=Math.max(1,Math.ceil(Math.hypot(bx-ax,by-ay)/(r/3)));
  x.save();
  if(tool==='erase'){x.globalCompositeOperation='destination-out';x.fillStyle='#000';x.beginPath();for(let i=0;i<=steps;i++){const px=ax+(bx-ax)*i/steps,py=ay+(by-ay)*i/steps;x.moveTo(px+r,py);x.arc(px,py,r,0,TAU)}x.fill()}
  else{x.beginPath();for(let i=0;i<=steps;i++){const px=ax+(bx-ax)*i/steps,py=ay+(by-ay)*i/steps;x.moveTo(px+r,py);x.arc(px,py,r,0,TAU)}x.clip();x.clearRect(0,0,W,H);x.drawImage(pristine,0,0)}
  x.restore();baseVer++;base._png=null;
}
view.addEventListener('pointerdown',e=>{
  if(!base||anim||busy)return;const p=pt(e);view.setPointerCapture(e.pointerId);
  if(tab==='crop'){
    const W=p.r.width,H=p.r.height,cs=[[crop.x,crop.y],[crop.x+crop.w,crop.y],[crop.x,crop.y+crop.h],[crop.x+crop.w,crop.y+crop.h]];
    const ci=cs.findIndex(([a,b])=>Math.hypot((a-p.x)*W,(b-p.y)*H)<24);
    if(ci>=0)drag={type:'corner',A:{x:cs[3-ci][0],y:cs[3-ci][1]}};
    else if(p.x>crop.x&&p.x<crop.x+crop.w&&p.y>crop.y&&p.y<crop.y+crop.h)drag={type:'cmove',ox:p.x-crop.x,oy:p.y-crop.y};
    else drag={type:'corner',A:p};
  }else if(tab==='cutout'&&tool==='wand')wandAt(p);
  else if(tab==='cutout'&&(tool==='erase'||tool==='restore')){
    if(tool==='restore'&&(pristine===base))return toast('Nothing to restore yet');
    setBase(clone(base));drag={type:'brush',last:p};paintBrush(p,p);draw();
  }else if(tab==='cutout'&&tool==='lasso'){lasso=[p];drag={type:'lasso'}}
  else{
    const P=pvp(p),hd=handleAt(P);
    if(hd==='rot')drag={type:'rot',moved:false};
    else if(hd==='scale'){const b=bbs[sel];drag={type:'scale',d0:Math.max(1,Math.hypot(P.x-b.x,P.y-b.y)),L0:{...layers[sel]},moved:false}}
    else{const i=hitLayer(P);sel=i;if(i>=0){drag={type:'move',i,ox:p.x-layers[i].x,oy:p.y-layers[i].y,moved:false};if(['adjust','looks'].includes(tab)&&e.pointerType!=='touch')setTab('layers')}syncLayers();draw()}
  }
});
view.addEventListener('pointermove',e=>{
  if(!base||anim)return;const p=pt(e);hover=p;
  if(!drag){if(tool==='erase'||tool==='restore')draw();else if(tab!=='crop'&&tool==='move'){const P=pvp(p),hd=handleAt(P);view.style.cursor=hd==='rot'?'alias':hd==='scale'?'nwse-resize':hitLayer(P)>=0?'move':'default'}return}
  if(drag.type==='move'){const L=layers[drag.i];let nx=p.x-drag.ox,ny=p.y-drag.oy;guides={x:Math.abs(nx-.5)<.012,y:Math.abs(ny-.5)<.012};if(guides.x)nx=.5;if(guides.y)ny=.5;L.x=nx;L.y=ny;drag.moved=true}
  else if(drag.type==='scale'){const P=pvp(p),b=bbs[sel],f=Math.max(.05,Math.hypot(P.x-b.x,P.y-b.y)/drag.d0),L=layers[sel],L0=drag.L0;if(isText(L))L.size=L0.size*f;else{L.w=L0.w*f;if(L.type==='shape')L.h=L0.h*f}drag.moved=true}
  else if(drag.type==='rot'){const P=pvp(p),b=bbs[sel];let a=Math.atan2(P.y-b.y,P.x-b.x)+Math.PI/2;const q=Math.round(a/(Math.PI/4))*Math.PI/4;if(Math.abs(a-q)<.07)a=q;a=Math.atan2(Math.sin(a),Math.cos(a));layers[sel].rot=a;drag.moved=true}
  else if(drag.type==='lasso'){const l=lasso[lasso.length-1];if(Math.hypot(p.x-l.x,p.y-l.y)>.004)lasso.push(p)}
  else if(drag.type==='corner')crop=rectFrom(drag.A,p);
  else if(drag.type==='cmove'){crop.x=Math.min(1-crop.w,Math.max(0,p.x-drag.ox));crop.y=Math.min(1-crop.h,Math.max(0,p.y-drag.oy))}
  else if(drag.type==='brush'){paintBrush(drag.last,p);drag.last=p}
  draw();
});
const endDrag=()=>{if(!drag)return;guides={};if(drag.type==='lasso'){const ok=lasso.length>4;if(ok)doLasso();lasso=[]}if(drag.type==='brush'||drag.moved){commit();syncLayers()}if(drag.type==='corner'&&(crop.w<.02||crop.h<.02))resetCrop();drag=null;draw()};
view.addEventListener('pointerup',endDrag);view.addEventListener('pointercancel',endDrag);
view.addEventListener('pointerleave',()=>{hover=null;if(!drag)draw()});

/* ---------- new design ---------- */
const SIZES=[['Instagram post',1080,1080],['Story / Reel',1080,1920],['Portrait post',1080,1350],['YouTube thumbnail',1280,720],['Wide 16:9',1920,1080],['Poster A4',1240,1754],['Facebook cover',1640,624],['Wallpaper (phone)',1170,2532]];
$('#sizes').innerHTML=SIZES.map(([n,w,h],i)=>`<button class="chip${i?'':' on'}" data-i="${i}">${n}<br><small>${w} × ${h}</small></button>`).join('');
$('#sizes').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;const[,w,h]=SIZES[+b.dataset.i];$('#nw').value=w;$('#nh').value=h;$$('#sizes .chip').forEach(c=>c.classList.toggle('on',c===b))});
$('#newBtn').addEventListener('click',()=>$('#newM').classList.add('on'));
/* ---------- combine photos (collage) ---------- */
let colSrc=[],colOrder=[],colLay='',colW=1080,colH=1080,colBgV='#ffffff';
const R=(x,y,w,h,f)=>[x,y,w,h,f];
function gridRects(n,rowsFirst){const cols=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/cols),out=[];for(let i=0;i<n;i++){const r=Math.floor(i/cols),inRow=r===rows-1?n-r*cols:cols,c=i-r*cols;out.push(R(c/inRow,r/rows,1/inRow,1/rows))}return out}
function layoutsFor(n){
  if(n<=1)return[['full','Full',[R(0,0,1,1)]]];
  if(n===2)return[['side','Side by side',[R(0,0,.5,1),R(.5,0,.5,1)]],['stack','Top & bottom',[R(0,0,1,.5),R(0,.5,1,.5)]],['pip','Photo in photo',[R(0,0,1,1,'full'),R(.56,.56,.38,.38,'pip')]],['blend','Blend together',[R(0,0,1,1,'full'),R(0,0,1,1,'blend')]]];
  const rows=n=>Array.from({length:n},(_,i)=>R(i/n,0,1/n,1)),cols=n=>Array.from({length:n},(_,i)=>R(0,i/n,1,1/n));
  if(n===3)return[['bigL','Big + 2',[R(0,0,.6,1),R(.6,0,.4,.5),R(.6,.5,.4,.5)]],['bigT','Big top + 2',[R(0,0,1,.6),R(0,.6,.5,.4),R(.5,.6,.5,.4)]],['row','In a row',rows(3)],['col','Stacked',cols(3)]];
  if(n===4)return[['grid','Grid',gridRects(4)],['bigL','Big + 3',[R(0,0,.62,1),R(.62,0,.38,1/3),R(.62,1/3,.38,1/3),R(.62,2/3,.38,1/3)]],['bigT','Big top + 3',[R(0,0,1,.62),R(0,.62,1/3,.38),R(1/3,.62,1/3,.38),R(2/3,.62,1/3,.38)]],['row','In a row',rows(4)]];
  return[['grid','Grid',gridRects(n)],['row','In a row',rows(n)],['col','Stacked',cols(n)]];
}
function cellImg(src,w,h,rad){
  const c=cv(w,h),x=cx(c),k=Math.max(w/src.width,h/src.height);x.imageSmoothingQuality='high';
  if(rad>0){x.beginPath();x.roundRect(0,0,w,h,rad);x.clip()}
  x.drawImage(src,(w-src.width*k)/2,(h-src.height*k)/2,src.width*k,src.height*k);return c;
}
function collageCells(W,H){
  const lay=layoutsFor(colOrder.length).find(l=>l[0]===colLay)||layoutsFor(colOrder.length)[0],g=+$('#colGap').value*W/1080,rp=+$('#colRad').value/100;
  return lay[2].map((r,i)=>{let x0,y0,w,h;const f=r[4];
    if(f==='full'||f==='blend'){x0=0;y0=0;w=W;h=H}
    else if(f==='pip'){const m=Math.min(W,H);w=r[2]*m*1.15;h=w*H/W;x0=W-w-Math.max(g,W*.05);y0=H-h-Math.max(g,H*.05)}
    else{x0=r[0]*(W-g)+g;y0=r[1]*(H-g)+g;w=r[2]*(W-g)-g;h=r[3]*(H-g)-g}
    w=Math.max(4,w);h=Math.max(4,h);const rad=f==='pip'?Math.min(w,h)*Math.max(rp,.08)/2:f==='full'||f==='blend'?0:Math.min(w,h)*rp/2;
    return{x0,y0,w,h,rad,f,src:colSrc[colOrder[i]].c,name:colSrc[colOrder[i]].name};
  });
}
function colPreview(){
  const pv=$('#colPv'),s=260/Math.max(colW,colH),W=Math.round(colW*s),H=Math.round(colH*s);pv.width=W;pv.height=H;const x=pv.getContext('2d');x.clearRect(0,0,W,H);
  if(colBgV!=='transparent'){x.fillStyle=colBgV;x.fillRect(0,0,W,H)}
  if(!colOrder.length){$('#colInfo').textContent='Tap photos on the left to add them.';return}
  collageCells(W,H).forEach(c=>{x.save();x.globalAlpha=c.f==='blend'?.5:1;if(c.f==='pip'){x.shadowColor='rgba(0,0,0,.45)';x.shadowBlur=8}x.drawImage(cellImg(c.src,Math.round(c.w),Math.round(c.h),c.rad),c.x0,c.y0);x.restore()});
  $('#colInfo').textContent=`${colOrder.length} photo${colOrder.length>1?'s':''} · ${colW} × ${colH}`;
}
function colLays(){
  const ls=layoutsFor(colOrder.length);if(!ls.find(l=>l[0]===colLay))colLay=ls[0][0];
  $('#colLay').innerHTML=ls.map(([k,n])=>`<button class="chip${k===colLay?' on':''}" data-k="${k}">${n}</button>`).join('');
}
function colRender(){
  $('#colPick').innerHTML=colSrc.map((s,i)=>{const o=colOrder.indexOf(i);return`<button data-i="${i}" class="${o>=0?'on':''}" aria-label="Photo ${i+1}"><canvas width="1" height="1"></canvas>${o>=0?`<b>${o+1}</b>`:''}</button>`}).join('');
  $$('#colPick canvas').forEach((c,i)=>{c.width=c.height=96;drawCover(c.getContext('2d'),colSrc[i].c,96,96)});
  colLays();colPreview();$('#colGo').disabled=colOrder.length<1;
}
const capC=c=>{const k=Math.min(1,2200/Math.max(c.width,c.height));if(k===1)return c;const o=cv(c.width*k,c.height*k);cx(o).drawImage(c,0,0,o.width,o.height);return o};
function openCollage(){
  stash();colSrc=docs.map((d,i)=>{const st=docState(d,i),k=Math.min(1,2200/Math.max(st.src.width,st.src.height));return{c:compose(st.src.width*k,st.src.height*k,{...st,bg:st.bg.mode==='none'?null:st.bg}),name:d.name}});
  colOrder=colSrc.length>=2&&!isSample?[0,1]:[];colRender();$('#colM').classList.add('on');
}
$('#colBtn').addEventListener('click',openCollage);
$('#nCol').addEventListener('click',()=>{$('#newM').classList.remove('on');openCollage()});
$('#colPick').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const i=+b.dataset.i,o=colOrder.indexOf(i);if(o>=0)colOrder.splice(o,1);else colOrder.push(i);colRender()});
$('#colAdd').addEventListener('click',()=>$('#colFile').click());
$('#colFile').addEventListener('change',async e=>{const fs=[...e.target.files];e.target.value='';for(const f of fs){try{colSrc.push({c:await fileToCanvas(f,2200),name:f.name.replace(/\.[^.]+$/,'')});colOrder.push(colSrc.length-1)}catch{toast('Could not open '+f.name)}}colRender()});
$('#colLay').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;colLay=b.dataset.k;colLays();colPreview()});
$('#colSize').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;colW=+b.dataset.w;colH=+b.dataset.h;$$('#colSize .chip').forEach(c=>c.classList.toggle('on',c===b));colPreview()});
$('#colGap').addEventListener('input',e=>{$('#colGapO').textContent=e.target.value+' px';colPreview()});
$('#colRad').addEventListener('input',e=>{$('#colRadO').textContent=e.target.value+'%';colPreview()});
colorGrid($('#colBg'),{value:colBgV,transparent:true,onPick:v=>{colBgV=v;colPreview()}});
$('#colGo').addEventListener('click',()=>{
  if(!colOrder.length)return toast('Pick at least one photo');
  const W=colW,H=colH,cells=collageCells(W,H),ls=cells.map((c,i)=>({type:'image',img:cellImg(capC(c.src),Math.round(c.w),Math.round(c.h),c.rad),x:(c.x0+c.w/2)/W,y:(c.y0+c.h/2)/H,w:c.w/W,rot:0,op:c.f==='blend'?.5:1,hide:false,shadow:c.f==='pip',name:c.name||('Photo '+(i+1))}));
  if(isSample){docs=[];cur=-1;isSample=false}stash();
  const d=newDoc(cv(W,H),'collage',ls);if(colBgV!=='transparent'){d.bg={mode:'color',c1:colBgV,c2:'#2747d8',img:null};d.hist[0].bg={...d.bg}}
  $('#colM').classList.remove('on');cur=-1;activate(docs.length-1);updThumb(d);setTab('layers');changed();
  toast('Done. Each photo is its own layer: drag, resize, adjust it or remove its background.');
});

$('#nGo').addEventListener('click',()=>{
  const w=Math.round(+$('#nw').value),h=Math.round(+$('#nh').value);if(!(w>=16&&h>=16&&w<=6000&&h<=6000))return toast('Pick a size between 16 and 6000 pixels');
  $('#newM').classList.remove('on');if(isSample){docs=[];cur=-1;isSample=false}stash();
  const d=newDoc(cv(w,h),'design');if(!$('#ntr').checked){d.bg={mode:'color',c1:$('#ncol').value,c2:'#2747d8',img:null};d.hist[0].bg={...d.bg}}
  cur=-1;activate(docs.length-1);updThumb(d);setTab('layers');toast('Blank design ready. Add text, images, shapes or stickers.');
});

/* ---------- compare / keys / drop / paste ---------- */
const cmp=v=>{compareOn=v;draw()};
$('#cmpBtn').addEventListener('pointerdown',()=>cmp(true));['pointerup','pointerleave','pointercancel'].forEach(ev=>$('#cmpBtn').addEventListener(ev,()=>cmp(false)));
$('#undoBtn').addEventListener('click',undo);$('#redoBtn').addEventListener('click',redo);
document.addEventListener('keydown',e=>{
  if(document.body.dataset.mode==='video')return;
  const inField=/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'');
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!inField){e.preventDefault();e.shiftKey?redo():undo()}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'&&!inField){e.preventDefault();redo()}
  else if((e.key==='Delete'||e.key==='Backspace')&&!inField&&sel>=0){layers.splice(sel,1);sel=-1;syncLayers();draw();commit()}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'&&!inField&&sel>=0){e.preventDefault();$('#lDup').click()}
  else if(e.key.startsWith('Arrow')&&!inField&&sel>=0&&!$('.modal.on')){e.preventDefault();const d=e.shiftKey?.03:.004;nudge(e.key==='ArrowLeft'?-d:e.key==='ArrowRight'?d:0,e.key==='ArrowUp'?-d:e.key==='ArrowDown'?d:0)}
  else if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&!inField&&docs.length>1&&!busy&&!$('.modal.on')){const j=cur+(e.key==='ArrowRight'?1:-1);if(j>=0&&j<docs.length)activate(j)}
  else if(e.key==='Escape')$$('.modal').forEach(m=>m.classList.remove('on'));
});
$('#openBtn').addEventListener('click',()=>$('#file').click());
$('#file').addEventListener('change',e=>{const fs=[...e.target.files];e.target.value='';if(fs.length)openImages(fs)});
let dc=0;
addEventListener('dragenter',e=>{e.preventDefault();dc++;document.body.classList.add('drop')});
addEventListener('dragleave',()=>{if(--dc<=0){dc=0;document.body.classList.remove('drop')}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{
  e.preventDefault();if(document.body.dataset.mode==='video'){dc=0;document.body.classList.remove('drop');return}dc=0;document.body.classList.remove('drop');const fs=[...e.dataTransfer.files];if(!fs.length)return;
  const v=fs.find(f=>f.type.startsWith('video/'));if(v){setTab('gif');setG('video');return loadVideo(v)}
  const imgs=fs.filter(f=>f.type.startsWith('image/'));if(!imgs.length)return toast('Drop an image or a video');
  if(tab==='gif'&&gsrc==='frames')addFrames(imgs);else openImages(imgs);
});
addEventListener('paste',e=>{if(document.body.dataset.mode==='video')return;const f=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('image/'));if(f){e.preventDefault();openImages([f])}});

/* ---------- saving ---------- */
let dl=null;
(async()=>{try{if(window.claude&&typeof window.claude.use==='function')dl=await window.claude.use('downloads')}catch{dl=null}})();
async function saveFile(name,blob){
  if(dl){try{await dl.save({filename:name,data:blob});toast('Saved '+name);return}catch(err){if(err&&err.code==='declined')return;if(err&&err.code==='rate_limited')return toast('One moment, then try again')}}
  const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),5000);toast('Saved '+name);
}
let efmt='png',esz=1;
$('#saveBtn').addEventListener('click',()=>{if(tab==='gif'&&lastGif){$('#res').classList.add('on');return}if(!base)return;$('#exp').classList.add('on')});
$('#efmt').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;efmt=b.dataset.f;$$('#efmt .chip').forEach(c=>c.classList.toggle('on',c===b));$('#eqRow').style.display=efmt==='png'?'none':'grid';$('#efmtN').textContent=efmt==='png'?'PNG keeps transparent backgrounds.':efmt==='jpg'?'JPG is smallest for photos. Transparent areas turn white.':'WebP is small and keeps transparency.'});
$('#esz').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;esz=+b.dataset.s;$$('#esz .chip').forEach(c=>c.classList.toggle('on',c===b))});
$('#eq').addEventListener('input',e=>$('#eqO').textContent=e.target.value);
$('#eqRow').style.display='none';
let escope='one';
$('#escope').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;escope=b.dataset.s;$$('#escope .chip').forEach(c=>c.classList.toggle('on',c===b));$('#ename').closest('label').style.display=escope==='all'?'none':''});
function exportBlob(st=docState(docs[cur],cur)){
  const w=Math.max(1,Math.round(st.src.width*esz)),h=Math.max(1,Math.round(st.src.height*esz));let c=compose(w,h,st);
  if(efmt==='jpg'){const j=cv(w,h),x=cx(j);x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(c,0,0);c=j}
  const type={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[efmt];return new Promise(r=>c.toBlob(r,type,+$('#eq').value/100));
}
const clean=n=>n.replace(/[^\p{L}\p{N} ._-]/gu,'').trim()||'photo';
$('#eSave').addEventListener('click',async()=>{
  if(escope==='all'&&docs.length>1){
    stash();showBusy('Preparing your photos…',0);const files=[],used=new Set();
    try{for(let i=0;i<docs.length;i++){if(cancel)return;const b=await exportBlob(docState(docs[i],i));let n=clean(docs[i].name)+'-edited',m=n,k=2;while(used.has(m))m=n+'-'+k++;used.add(m);files.push({name:m+'.'+efmt,data:new Uint8Array(await b.arrayBuffer())});setBusy(`Preparing your photos… ${i+1} of ${docs.length}`,(i+1)/docs.length);await tick()}}
    finally{hideBusy()}
    return saveFile('glint-photos.zip',zip(files));
  }
  const b=await exportBlob();saveFile(clean($('#ename').value||'glint-photo')+'.'+efmt,b);
});
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(d){let c=0xffffffff;for(let i=0;i<d.length;i++)c=CRC[(c^d[i])&255]^(c>>>8);return(c^0xffffffff)>>>0}
function zip(files){
  const enc=new TextEncoder(),parts=[],cd=[];let off=0,cds=0;
  for(const f of files){const nm=enc.encode(f.name),crc=crc32(f.data),sz=f.data.length;
    const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(12,0x21,true);h.setUint32(14,crc,true);h.setUint32(18,sz,true);h.setUint32(22,sz,true);h.setUint16(26,nm.length,true);parts.push(h,nm,f.data);
    const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,0x21,true);c.setUint32(16,crc,true);c.setUint32(20,sz,true);c.setUint32(24,sz,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);cd.push(c,nm);
    off+=30+nm.length+sz;cds+=46+nm.length}
  const e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cds,true);e.setUint32(16,off,true);
  return new Blob([...parts,...cd,e],{type:'application/zip'});
}
$('#eCopy').addEventListener('click',async()=>{try{const c=compose(base.width*esz,base.height*esz);const b=await new Promise(r=>c.toBlob(r,'image/png'));await navigator.clipboard.write([new ClipboardItem({'image/png':b})]);toast('Copied. Paste it anywhere.')}catch{toast('Copying images is blocked here. Use Save instead.')}});
$('#allBtn').addEventListener('click',()=>{if(docs.length>1)$('#allM').classList.add('on')});
$('#allGo').addEventListener('click',async()=>{
  $('#allM').classList.remove('on');const A=$('#allAdj').checked,T=$('#allTxt').checked,B=$('#allBg').checked,C=$('#allCut').checked,me=cur;
  if(!A&&!T&&!B&&!C)return;stash();const src=docs[me],tol=+$('#tol').value;
  const n=await eachDoc('Applying to all photos…',(s,d)=>{const i=docs.indexOf(d);
    if(i!==me){if(A)d.adj={...src.adj};if(T)d.layers=src.layers.map(t=>({...t}));if(B)d.bg={...src.bg}}
    return (C?autoCut(s,tol):null)||(i!==me&&(A||T||B)?s:null)});
  toast(`Applied to ${n} photo${n===1?'':'s'}`);
});
$$('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('.modal').classList.remove('on')));
$$('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)m.classList.remove('on')}));

/* ---------- GIF encoder ---------- */
function BW(){let b=new Uint8Array(1<<16),n=0;const o={byte(v){if(n>=b.length){const nb=new Uint8Array(b.length*2);nb.set(b);b=nb}b[n++]=v},u16(v){o.byte(v&255);o.byte(v>>8&255)},str(s){for(let i=0;i<s.length;i++)o.byte(s.charCodeAt(i))},done:()=>b.slice(0,n)};return o}
function medianCut(px,n){
  const stat=b=>{let r0=255,r1=0,g0=255,g1=0,b0=255,b1=0;for(let i=b.s;i<b.e;i++){const v=px[i],r=v>>16&255,g=v>>8&255,bl=v&255;if(r<r0)r0=r;if(r>r1)r1=r;if(g<g0)g0=g;if(g>g1)g1=g;if(bl<b0)b0=bl;if(bl>b1)b1=bl}
    const rr=(r1-r0)*1.2,gr=(g1-g0)*1.4,br=b1-b0;b.ch=rr>=gr&&rr>=br?16:gr>=br?8:0;b.score=Math.max(rr,gr,br)*Math.sqrt(b.e-b.s);return b};
  const boxes=[stat({s:0,e:px.length})];
  while(boxes.length<n){let bi=-1,best=0;for(let i=0;i<boxes.length;i++)if(boxes[i].e-boxes[i].s>1&&boxes[i].score>best){best=boxes[i].score;bi=i}
    if(bi<0)break;const b=boxes[bi],sh=b.ch;px.subarray(b.s,b.e).sort((x,y)=>((x>>sh)&255)-((y>>sh)&255));const m=b.s+((b.e-b.s)>>1);boxes.splice(bi,1,stat({s:b.s,e:m}),stat({s:m,e:b.e}))}
  return boxes.map(b=>{let r=0,g=0,bl=0;for(let i=b.s;i<b.e;i++){const v=px[i];r+=v>>16&255;g+=v>>8&255;bl+=v&255}const c=b.e-b.s||1;return[Math.round(r/c),Math.round(g/c),Math.round(bl/c)]});
}
function quantize(d,n,tr){
  const total=d.length/4,step=Math.max(1,Math.floor(total/40000)),s=[];
  for(let i=0;i<total;i+=step){const p=i*4;if(tr&&d[p+3]<128)continue;s.push(d[p]<<16|d[p+1]<<8|d[p+2])}
  if(!s.length)s.push(0);return medianCut(Uint32Array.from(s),n);
}
function mapPix(d,w,h,pal,tr,dither,tIdx){
  const out=new Uint8Array(w*h),cache=new Int16Array(32768).fill(-1),P=pal.length;
  const near=(r,g,b)=>{const k=(r>>3)<<10|(g>>3)<<5|(b>>3);let v=cache[k];if(v>=0)return v;let bd=1e9;for(let j=0;j<P;j++){const c=pal[j],dr=c[0]-r,dg=c[1]-g,db=c[2]-b,dd=dr*dr*3+dg*dg*4+db*db*2;if(dd<bd){bd=dd;v=j}}cache[k]=v;return v};
  if(!dither){for(let i=0;i<w*h;i++){const p=i*4;out[i]=tr&&d[p+3]<128?tIdx:near(d[p],d[p+1],d[p+2])}return out}
  let cur=new Float32Array((w+2)*3),nxt=new Float32Array((w+2)*3);const cl=v=>v<0?0:v>255?255:v;
  for(let y=0;y<h;y++){nxt.fill(0);for(let x=0;x<w;x++){const i=y*w+x,p=i*4;if(tr&&d[p+3]<128){out[i]=tIdx;continue}
    const e=(x+1)*3,r=cl(d[p]+cur[e]),g=cl(d[p+1]+cur[e+1]),b=cl(d[p+2]+cur[e+2]),k=near(r|0,g|0,b|0),c=pal[k];out[i]=k;
    const er=(r-c[0])*.8,eg=(g-c[1])*.8,eb=(b-c[2])*.8;
    cur[e+3]+=er*7/16;cur[e+4]+=eg*7/16;cur[e+5]+=eb*7/16;nxt[e-3]+=er*3/16;nxt[e-2]+=eg*3/16;nxt[e-1]+=eb*3/16;nxt[e]+=er*5/16;nxt[e+1]+=eg*5/16;nxt[e+2]+=eb*5/16;nxt[e+3]+=er/16;nxt[e+4]+=eg/16;nxt[e+5]+=eb/16}
    const t=cur;cur=nxt;nxt=t}
  return out;
}
const dict=new Int16Array(1<<20);
function lzw(ix,mcs,B){
  B.byte(mcs);const clear=1<<mcs,eoi=clear+1;let size=mcs+1,next=eoi+1,buf=0,cnt=0;dict.fill(-1);
  const chunk=new Uint8Array(255);let cl=0;
  const put=v=>{chunk[cl++]=v;if(cl===255){B.byte(255);for(let i=0;i<255;i++)B.byte(chunk[i]);cl=0}};
  const emit=c=>{buf|=c<<cnt;cnt+=size;while(cnt>=8){put(buf&255);buf>>>=8;cnt-=8}};
  emit(clear);let pre=ix[0];
  for(let i=1;i<ix.length;i++){const k=ix[i],key=(pre<<8)|k,v=dict[key];if(v>=0){pre=v;continue}
    emit(pre);
    if(next===4096){emit(clear);dict.fill(-1);size=mcs+1;next=eoi+1}
    else{if(next>=(1<<size))size++;dict[key]=next++}
    pre=k}
  emit(pre);emit(eoi);if(cnt>0)put(buf&255);
  if(cl){B.byte(cl);for(let i=0;i<cl;i++)B.byte(chunk[i])}B.byte(0);
}
function GifEnc(w,h,loop){
  const B=BW();B.str('GIF89a');B.u16(w);B.u16(h);B.byte(0);B.byte(0);B.byte(0);
  if(loop){B.byte(0x21);B.byte(0xff);B.byte(11);B.str('NETSCAPE2.0');B.byte(3);B.byte(1);B.u16(0);B.byte(0)}
  return{add(d,delay,o){const tr=o.transparent,pal=quantize(d,tr?Math.min(o.colors,255):o.colors,tr),tIdx=pal.length,ix=mapPix(d,w,h,pal,tr,o.dither,tIdx);
      B.byte(0x21);B.byte(0xf9);B.byte(4);B.byte(((tr?2:1)<<2)|(tr?1:0));B.u16(delay);B.byte(tr?tIdx:0);B.byte(0);
      B.byte(0x2c);B.u16(0);B.u16(0);B.u16(w);B.u16(h);B.byte(0x87);
      for(let i=0;i<256;i++){const c=pal[i]||[0,0,0];B.byte(c[0]);B.byte(c[1]);B.byte(c[2])}
      lzw(ix,8,B)},
    end(){B.byte(0x3b);return B.done()}};
}

/* ---------- animation effects ---------- */
const tr=(x,s,W,H,o)=>{x.save();x.globalAlpha=o.a??1;const ox=(o.ox??.5)*W,oy=(o.oy??.5)*H;x.translate(ox+(o.dx||0),oy+(o.dy||0));x.rotate(o.r||0);x.scale(o.sx??1,o.sy??1);x.drawImage(s,-ox,-oy,W,H);x.restore()};
const rnd=n=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)};
function star(x,px,py,r,a){x.save();x.translate(px,py);x.globalAlpha=a;x.fillStyle='#fff';x.shadowColor='rgba(255,255,255,.9)';x.shadowBlur=r*1.4;x.beginPath();for(let i=0;i<8;i++){const g=i*Math.PI/4,rr=i%2?r*.22:r;x.lineTo(Math.cos(g)*rr,Math.sin(g)*rr)}x.closePath();x.fill();x.restore()}
function prep(s){let ch=null;return{ch:()=>ch||(ch=(()=>{const w=s.width,h=s.height,r=clone(s),g=clone(s),rx=cx(r),gx=cx(g),a=rx.getImageData(0,0,w,h),b=gx.getImageData(0,0,w,h);for(let i=0;i<a.data.length;i+=4){a.data[i+1]=a.data[i+2]=0;b.data[i]=0}rx.putImageData(a,0,0);gx.putImageData(b,0,0);return{r,gb:g}})())}}
const FX={
  none:(x,s)=>x.drawImage(s,0,0),
  pop:(x,s,t,W,H)=>{const c=t<.25?Math.max(.01,eob(t/.25)):1;tr(x,s,W,H,{sx:c,sy:c,a:Math.min(1,t*12)})},
  slide:(x,s,t,W,H)=>tr(x,s,W,H,{dx:t<.3?-(1-eob(t/.3))*W:0,a:Math.min(1,t*8)}),
  blink:(x,s,t)=>{if(Math.sin(TAU*t*2)>-.4)x.drawImage(s,0,0)},
  pulse:(x,s,t,W,H,k)=>{const c=1+.12*k*Math.sin(TAU*t);tr(x,s,W,H,{sx:c,sy:c})},
  heartbeat:(x,s,t,W,H,k)=>{const b=Math.exp(-(((t-.15)/.06)**2))+.7*Math.exp(-(((t-.38)/.06)**2)),c=1+.18*k*b;tr(x,s,W,H,{sx:c,sy:c})},
  zoom:(x,s,t,W,H,k)=>{const e=.5-.5*Math.cos(TAU*t),c=1+.35*k*e;tr(x,s,W,H,{sx:c,sy:c})},
  shake:(x,s,t,W,H,k)=>tr(x,s,W,H,{dx:W*.035*k*Math.sin(TAU*t*6),dy:H*.03*k*Math.cos(TAU*t*9),r:.05*k*Math.sin(TAU*t*5),sx:1.06,sy:1.06}),
  spin:(x,s,t,W,H,k)=>{const c=1-.3*k;tr(x,s,W,H,{r:TAU*t,sx:c,sy:c})},
  flip:(x,s,t,W,H)=>{let c=Math.cos(TAU*t);if(Math.abs(c)<.02)c=c<0?-.02:.02;tr(x,s,W,H,{sx:c})},
  bounce:(x,s,t,W,H,k)=>{const p=Math.abs(Math.sin(TAU*t)),q=Math.max(0,1-p*5);tr(x,s,W,H,{oy:1,sx:.82*(1+.12*k*q),sy:.82*(1-.14*k*q),dy:-H*.16*k*p})},
  swing:(x,s,t,W,H,k)=>tr(x,s,W,H,{oy:0,r:.28*k*Math.sin(TAU*t),sx:.9,sy:.9}),
  jelly:(x,s,t,W,H,k)=>{const v=Math.sin(TAU*t*2)*.1*k;tr(x,s,W,H,{oy:1,sx:1+v,sy:1-v})},
  float:(x,s,t,W,H,k)=>tr(x,s,W,H,{dy:H*.05*k*Math.sin(TAU*t),r:.03*k*Math.sin(TAU*t+1),sx:.92,sy:.92}),
  wave:(x,s,t,W,H,k)=>{const st=Math.max(2,Math.round(H/120));for(let y=0;y<H;y+=st){const h=Math.min(st,H-y),o=Math.sin(y/H*TAU*2+TAU*t)*W*.035*k;x.drawImage(s,0,y,W,h,o,y,W,h)}},
  rainbow:(x,s,t)=>x.drawImage(tint(s,hueM(360*t)),0,0),
  flicker:(x,s,t,W,H,k)=>{const r=rnd(Math.floor(t*24)),f=r<.3*k?.3:1+.08*Math.sin(TAU*t*3);x.drawImage(tint(s,[f,0,0,0,0,f,0,0,0,0,f,0]),0,0)},
  glitch:(x,s,t,W,H,k,P)=>{const f=Math.floor(t*20);if(rnd(f)>.55*k+.15){x.drawImage(s,0,0);return}
    const ch=P.ch(),d=Math.round(W*.02*k*(1+rnd(f+3)*2)),tmp=cv(W,H),tx=cx(tmp);tx.globalCompositeOperation='lighter';tx.drawImage(ch.r,-d,0);tx.drawImage(ch.gb,d,0);x.drawImage(tmp,0,0);
    const n=3+Math.floor(rnd(f+7)*5);for(let j=0;j<n;j++){const sy=Math.floor(rnd(f*9+j)*H*.95),sh=Math.max(2,Math.floor(H*(.02+rnd(f*5+j)*.08))),o=(rnd(f*3+j)-.5)*W*.12*k;x.drawImage(tmp,0,sy,W,Math.min(sh,H-sy),o,sy,W,Math.min(sh,H-sy))}},
  fade:(x,s,t)=>{x.globalAlpha=Math.sin(Math.PI*t);x.drawImage(s,0,0);x.globalAlpha=1},
  sparkle:(x,s,t,W,H,k)=>{x.drawImage(s,0,0);const n=Math.round(6+16*k);for(let j=0;j<n;j++){const a=Math.max(0,Math.sin(TAU*(t+rnd(j*3.1))));if(a<.05)continue;star(x,rnd(j*1.7)*W,rnd(j*2.9)*H,Math.min(W,H)*(.025+.035*rnd(j*5.3))*a,a)}},
  snow:(x,s,t,W,H,k)=>{x.drawImage(s,0,0);const n=Math.round(30+100*k);x.fillStyle='#fff';for(let j=0;j<n;j++){const r=Math.min(W,H)*(.004+.009*rnd(j*4.7)),sp=1+Math.floor(rnd(j*8.1)*2),y=((rnd(j*2.3)+t*sp)%1)*(H+4*r)-2*r,xx=rnd(j*6.1)*W+Math.sin(TAU*(t*sp+rnd(j)))*W*.02;x.globalAlpha=.55+.45*rnd(j*9.9);x.beginPath();x.arc(xx,y,r,0,TAU);x.fill()}x.globalAlpha=1},
};
const FXN=ANIM_LIST.map(([k,n])=>[k,k==='none'?'No effect':n]);
$('#fxs').innerHTML=FXN.map(([k,n])=>`<button class="chip${k==='pulse'?' on':''}" data-fx="${k}">${n}</button>`).join('');
$('#fxs').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;fx=b.dataset.fx;$$('#fxs .chip').forEach(c=>c.classList.toggle('on',c===b));updInfo()});
$('#gk').addEventListener('input',e=>$('#gkO').textContent=e.target.value+'%');$('#gkO').textContent='60%';

/* ---------- GIF sources ---------- */
const G=()=>({w:+$('#gw').value,colors:+$('#gcol').value,dither:$('#gdith').checked,transparent:gifBg==='transparent',gbg:gifBg,boom:$('#gboom').checked,loop:$('#gloop').checked,k:+$('#gk').value/100,dur:+$('#gdur').value,fps:+$('#gfps').value,lmode:$('#gLm .on')?.dataset.m||'own'});
let gifBg='photo';try{gifBg=localStorage.getItem('glint.gifbg')||'photo'}catch{}
const bgFor=o=>o.transparent?null:o.gbg&&o.gbg!=='photo'?{mode:'color',c1:o.gbg}:(bg.mode==='none'?{mode:'color',c1:'#ffffff'}:bg);
colorGrid($('#gBgGrid'),{value:gifBg,transparent:true,photo:true,onPick:v=>{gifBg=v;store.set('gifbg',v);framesPv=null;pv=null;updInfo()}});
const even=v=>Math.max(2,Math.round(v/2)*2);
function fxStill(w,h,o){const L=layer(base,w,h,adj,7);if(o.lmode==='together'){const c=clone(L);drawLayers(cx(c),w,h,layers);return c}return L}
function fxFrame(x,w,h,t,still,P,o){x.clearRect(0,0,w,h);drawBg(x,w,h,bgFor(o));FX[fx](x,still,t,w,h,o.k,P);if(o.lmode!=='together')drawLayers(x,w,h,layers,null,{t,k:o.k})}
function frameShape(o){const f=$('#fshape').value,ar=f==='first'?photos[0].c.width/photos[0].c.height:+f;return[even(o.w),even(o.w/ar)]}
function frameComp(ph,W,H,o){
  const ed=$('#fedits').checked,c=cv(W,H),x=cx(c);drawBg(x,W,H,bgFor(o));
  const s=($('#ffit').value==='cover'?Math.max:Math.min)(W/ph.width,H/ph.height),dw=ph.width*s,dh=ph.height*s;
  x.drawImage(layer(ph,dw,dh,ed?adj:A0,7),(W-dw)/2,(H-dh)/2);if(ed)drawLayers(x,W,H,layers);return c;
}
function sources(o){
  if(gsrc==='animate'){
    if(!base)throw'Open a photo first';const W=even(o.w),H=even(o.w*base.height/base.width),n=Math.max(2,Math.round(o.dur*o.fps)),still=fxStill(W,H,o),P=prep(still),delay=100/o.fps;
    return{W,H,n,async frame(i){const c=cv(W,H);fxFrame(cx(c),W,H,i/n,still,P,o);return{c,delay}}};
  }
  if(gsrc==='frames'){
    if(!photos.length)throw'Add some photos first';const[W,H]=frameShape(o),comps=photos.map(p=>frameComp(p.c,W,H,o)),hold=+$('#fdelay').value/10,items=[],fade=$('#fxfade').checked&&comps.length>1;
    comps.forEach((c,i)=>{items.push({a:i,d:hold});if(fade&&(i<comps.length-1||o.loop))for(let s=1;s<=6;s++)items.push({a:i,b:(i+1)%comps.length,t:s/7,d:5})});
    return{W,H,n:items.length,async frame(i){const it=items[i];if(it.b===undefined)return{c:comps[it.a],delay:it.d};const c=cv(W,H),x=cx(c);x.drawImage(comps[it.a],0,0);x.globalAlpha=it.t;x.drawImage(comps[it.b],0,0);return{c,delay:it.d}}};
  }
  if(!vid.src||!vid.videoWidth)throw'Choose a video first';
  const W=even(o.w),H=even(o.w*vid.videoHeight/vid.videoWidth),fps=+$('#vfps').value,s0=+$('#vs').value,s1=+$('#ve').value,n=Math.max(1,Math.floor((s1-s0)*fps)),ed=$('#vedits').checked,tmp=cv(W,H),tx=cx(tmp),delay=100/(fps*+$('#vspeed').value);
  vid.pause();
  return{W,H,n,async frame(i){await seek(s0+i/fps);tx.drawImage(vid,0,0,W,H);return{c:compose(W,H,{src:tmp,a:ed?adj:A0,noText:!ed,bg:bgFor(o)}),delay}}};
}
function seek(t){return new Promise(r=>{let done=false;const fin=()=>{if(done)return;done=true;vid.removeEventListener('seeked',fin);r()};vid.addEventListener('seeked',fin);setTimeout(fin,2500);vid.currentTime=Math.min(t,Math.max(0,vid.duration-.01))})}
let lastGif=null;
async function makeGif(){
  if(busy)return;const o=G();let src;
  try{src=sources(o)}catch(m){return toast(typeof m==='string'?m:'Could not start')}
  const seq=[...Array(src.n).keys()];if(o.boom&&src.n>2)for(let i=src.n-2;i>0;i--)seq.push(i);
  if(seq.length>600)return toast(`That is ${seq.length} frames. Shorten the clip or lower the fps (max 600).`);
  stopAnim();showBusy('Making your GIF…',0);
  try{
    const enc=GifEnc(src.W,src.H,o.loop);
    for(let k=0;k<seq.length;k++){if(cancel)return;const{c,delay}=await src.frame(seq[k]);enc.add(cx(c).getImageData(0,0,src.W,src.H).data,Math.max(2,Math.round(delay)),o);setBusy(`Making your GIF… frame ${k+1} of ${seq.length}`,(k+1)/seq.length);await tick()}
    const blob=new Blob([enc.end()],{type:'image/gif'});
    if(lastGif)URL.revokeObjectURL(lastGif.url);lastGif={blob,url:URL.createObjectURL(blob)};
    $('#resImg').src=lastGif.url;$('#resInfo').textContent=`${src.W} × ${src.H} · ${seq.length} frames · ${(blob.size/1024/1024).toFixed(blob.size>1048576?1:2)} MB`;$('#res').classList.add('on');
  }catch(err){console.error(err);toast('Something went wrong making the GIF')}
  finally{hideBusy();refreshStage()}
}
$('#gMake').addEventListener('click',makeGif);
$('#resSave').addEventListener('click',()=>lastGif&&saveFile('glint-'+(gsrc==='animate'?fx:gsrc)+'.gif',lastGif.blob));
function updInfo(){
  const o=G();let n=0,txt='';
  try{if(gsrc==='animate'&&base){n=Math.round(o.dur*o.fps);txt=`${even(o.w)} × ${even(o.w*base.height/base.width)} px`}
    else if(gsrc==='frames'&&photos.length){const[W,H]=frameShape(o);n=photos.length*(($('#fxfade').checked&&photos.length>1)?7:1);txt=`${W} × ${H} px`}
    else if(gsrc==='video'&&vid.videoWidth){n=Math.max(1,Math.floor((+$('#ve').value-+$('#vs').value)*+$('#vfps').value));txt=`${even(o.w)} × ${even(o.w*vid.videoHeight/vid.videoWidth)} px`}}catch{}
  if(o.boom&&n>2)n=n*2-2;
  $('#gInfo').textContent=n?`${txt} · about ${n} frames`:'';
}
$('#p-gif').addEventListener('input',()=>{updInfo();framesPv=null});
$('#p-gif').addEventListener('change',()=>{updInfo();framesPv=null});

$('#gLm').addEventListener('click',e=>{const b=e.target.closest('.chip');if(!b)return;$$('#gLm .chip').forEach(c=>c.classList.toggle('on',c===b));pv=null;renderGL()});
function renderGL(){
  const el=$('#gLayers');if(!el)return;el.textContent='';const tog=($('#gLm .on')?.dataset.m||'own')==='together';
  if(!layers.length){el.innerHTML='<p class="note" style="margin:0">No layers yet. Add text or stickers in the Layers tab, then pick how each one moves here.</p>';return}
  if(tog){el.innerHTML='<p class="note" style="margin:0">All layers move with the photo effect above.</p>';return}
  for(let i=layers.length-1;i>=0;i--){const L=layers[i],r=document.createElement('div');r.className='lr';r.append(layerThumb(L));const n=document.createElement('span');n.textContent=layerName(L);r.append(n);
    const s=document.createElement('select');s.setAttribute('aria-label','Animation for '+layerName(L));s.innerHTML=$('#lAnim').innerHTML;s.value=L.anim||'none';
    s.addEventListener('change',()=>{L.anim=s.value;commit();syncLayers()});r.append(s);el.append(r)}
}
function setG(g){gsrc=g;$$('#gsrc .chip').forEach(c=>c.classList.toggle('on',c.dataset.g===g));['animate','frames','video'].forEach(k=>$('#g-'+k).style.display=k===g?'block':'none');renderGL();refreshStage();updHint();updInfo()}
$('#gsrc').addEventListener('click',e=>{const b=e.target.closest('.chip');if(b)setG(b.dataset.g)});

/* frames list */
async function addFrames(files){
  for(const f of files){try{photos.push({c:await fileToCanvas(f,1600),name:f.name})}catch{}}
  framesVer++;framesPv=null;renderFrames();refreshStage();updInfo();updHint();
}
function renderFrames(){
  $('#frList').innerHTML=photos.map((p,i)=>`<div class="fr"><img alt=""><span></span><div class="row"><button class="mini" data-m="-1" data-i="${i}" aria-label="Move up">↑</button><button class="mini" data-m="1" data-i="${i}" aria-label="Move down">↓</button><button class="mini" data-x="${i}" aria-label="Remove">✕</button></div></div>`).join('');
  $$('#frList .fr').forEach((el,i)=>{const t=cv(112,112),x=cx(t);drawCover(x,photos[i].c,112,112);el.querySelector('img').src=t.toDataURL('image/jpeg',.7);el.querySelector('span').textContent=`${i+1}. ${photos[i].name}`});
}
$('#frList').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  if(b.dataset.x!==undefined)photos.splice(+b.dataset.x,1);
  else{const i=+b.dataset.i,j=i+ +b.dataset.m;if(j<0||j>=photos.length)return;[photos[i],photos[j]]=[photos[j],photos[i]]}
  framesVer++;framesPv=null;renderFrames();refreshStage();updInfo()});
$('#frAdd').addEventListener('click',()=>$('#frFile').click());
$('#frFile').addEventListener('change',e=>{const fs=[...e.target.files];e.target.value='';addFrames(fs)});
$('#frAll').addEventListener('click',()=>{if(!docs.length)return;stash();photos=docs.map((d,i)=>{const st=docState(d,i);return{c:compose(st.src.width,st.src.height,{...st,bg:st.bg.mode==='none'?null:st.bg}),name:d.name}});$('#fedits').checked=false;framesVer++;framesPv=null;renderFrames();refreshStage();updInfo();updHint();toast(`Using your ${photos.length} edited photos`)});
$('#frCur').addEventListener('click',()=>{if(!base)return;photos.push({c:compose(base.width,base.height,{bg:bg.mode==='none'?null:bg}),name:'Edited photo'});framesVer++;framesPv=null;renderFrames();refreshStage();updInfo();toast('Added your edited photo as a frame')});

/* video */
let vidURL=null;
function loadVideo(f){
  if(vidURL)URL.revokeObjectURL(vidURL);vidURL=URL.createObjectURL(f);vid.src=vidURL;
  vid.onloadedmetadata=()=>{const d=vid.duration||1;['#vs','#ve'].forEach(s=>$(s).max=d.toFixed(2));$('#vs').value=0;$('#ve').value=Math.min(d,4).toFixed(2);vlab();refreshStage();updInfo();vid.play().catch(()=>{})};
  vid.onerror=()=>toast('This video format cannot be read by your browser');
}
function vlab(){$('#vsO').textContent=(+$('#vs').value).toFixed(1)+' s';$('#veO').textContent=(+$('#ve').value).toFixed(1)+' s'}
$('#vs').addEventListener('input',e=>{if(+e.target.value>=+$('#ve').value-.1)e.target.value=Math.max(0,+$('#ve').value-.1);vlab();vid.currentTime=+e.target.value});
$('#ve').addEventListener('input',e=>{if(+e.target.value<=+$('#vs').value+.1)e.target.value=+$('#vs').value+.1;vlab();vid.currentTime=+e.target.value});
vid.addEventListener('timeupdate',()=>{if(tab==='gif'&&gsrc==='video'&&!busy&&!vid.paused&&(vid.currentTime>+$('#ve').value||vid.currentTime<+$('#vs').value-.2))vid.currentTime=+$('#vs').value});
$('#vOpen').addEventListener('click',()=>$('#vFile').click());
$('#vFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)loadVideo(f)});

/* ---------- stage switching + live preview ---------- */
let anim=false,pv=null,framesPv=null;
function refreshStage(){
  const m=$('#msg');let show='view',msg='';
  if(tab==='gif'&&gsrc==='video'){if(vid.src&&vid.videoWidth)show='vid';else{show='msg';msg='<b>Turn a clip into a GIF</b>Choose a short video, or drop one here. Then pick the start and end.<br><button class="btn pri" id="msgV">Choose video…</button>'}}
  else if(tab==='gif'&&gsrc==='frames'&&!photos.length){show='msg';msg='<b>Make a slideshow GIF</b>Add two or more photos, or drop them here. They play in order.<br><button class="btn pri" id="msgF">Add photos…</button>'}
  else if(!base){show='msg';msg='<b>Open a photo to start</b>Drop it here, paste it, or choose a file. Or start from a blank design.<br><button class="btn pri" id="msgO">Open photo…</button> <button class="btn" id="msgN">New design</button>'}
  view.style.display=show==='view'?'block':'none';vid.style.display=show==='vid'?'block':'none';m.style.display=show==='msg'?'block':'none';
  if(show==='msg'){m.innerHTML=msg;$('#msgV')?.addEventListener('click',()=>$('#vFile').click());$('#msgF')?.addEventListener('click',()=>$('#frFile').click());$('#msgO')?.addEventListener('click',()=>$('#file').click());$('#msgN')?.addEventListener('click',()=>$('#newM').classList.add('on'))}
  if(show!=='vid')vid.pause();
  const want=!busy&&show==='view'&&tab==='gif'&&(gsrc==='animate'||gsrc==='frames');
  if(want&&!anim){anim=true;requestAnimationFrame(loop)}else if(!want)stopAnim();
}
function stopAnim(){if(anim){anim=false;pv=null;draw()}}
function placeSelBar(){
  const bar=$('#selBar'),b=bbs[sel];if(!b||compareOn||tab==='crop'||tool!=='move'||drag){bar.hidden=true;return}
  const vr=view.getBoundingClientRect(),sr=$('#stage').getBoundingClientRect(),k=vr.width/view.width,c=Math.abs(Math.cos(b.r)),s=Math.abs(Math.sin(b.r)),hh=(b.w*s+b.h*c)/2*k;
  let x=vr.left-sr.left+b.x*k,y=vr.top-sr.top+b.y*k-hh-38-46;
  if(y<6)y=vr.top-sr.top+b.y*k+hh+14;
  bar.hidden=false;bar.style.left=Math.max(90,Math.min(sr.width-90,x))+'px';bar.style.top=Math.min(sr.height-52,y)+'px';
}
$('#sbDel').addEventListener('click',()=>{if(sel<0)return;layers.splice(sel,1);sel=-1;syncLayers();draw();commit();toast('Layer deleted','Undo',undo)});
$('#sbDup').addEventListener('click',()=>$('#lDup').click());
function loop(now){
  if(!anim)return;const o=G();
  if(gsrc==='animate'&&base){
    const[w,h]=pvSize(),k=[w,h,baseVer,JSON.stringify(adj),layKey(),o.lmode].join('|');
    if(!pv||pv.k!==k){const still=fxStill(w,h,o);pv={k,still,P:prep(still)}}
    sizeView(w,h);const n=Math.max(2,Math.round(o.dur*o.fps));let t=(now/1000/o.dur)%1;if(o.boom)t=t<.5?t*2:2-t*2;t=Math.floor(t*n)/n;
    fxFrame(vx,w,h,t,pv.still,pv.P,{...o});
  }else if(gsrc==='frames'&&photos.length){
    const o2={...o,w:Math.min(720,o.w*1.5)},[W,H]=frameShape(o2);
    if(!framesPv||framesPv.W!==W||framesPv.H!==H||framesPv.v!==baseVer+JSON.stringify(adj)+layKey()+JSON.stringify(bg.mode)+o.gbg)framesPv={W,H,v:baseVer+JSON.stringify(adj)+layKey()+JSON.stringify(bg.mode)+o.gbg,c:photos.map(p=>frameComp(p.c,W,H,o2))};
    sizeView(W,H);const i=Math.floor(now/+$('#fdelay').value)%framesPv.c.length;vx.clearRect(0,0,W,H);vx.drawImage(framesPv.c[i],0,0);
  }
  requestAnimationFrame(loop);
}

/* ---------- busy / toast ---------- */
function showBusy(t,p){busy=true;cancel=false;$('#busy').style.display='flex';setBusy(t,p);refreshStage()}
function setBusy(t,p){$('#busyT').textContent=t;$('#busyBar').style.width=Math.round((p||0)*100)+'%'}
function hideBusy(){busy=false;$('#busy').style.display='none'}
$('#busyCancel').addEventListener('click',()=>{cancel=true;hideBusy();refreshStage();toast('Cancelled')});
let tt=0;function toast(m,label,fn){const t=$('#toast');t.textContent=m;t.style.pointerEvents=fn?'auto':'none';if(fn){const b=document.createElement('button');b.textContent=label;b.addEventListener('click',()=>{t.classList.remove('on');fn()});t.append(b)}t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),fn?6000:2600)}

/* ---------- sync ---------- */
function syncBg(){bgGrids&&bgGrids.forEach(g=>g.set(bgVal()));$$('#bgs .chip').forEach(c=>c.classList.toggle('on',c.dataset.bg===bg.mode));$('#bg1').value=bg.c1;$('#bg2').value=bg.c2}
function syncUI(){
  SL.forEach(([k])=>{$('#s-'+k).value=adj[k];$('#o-'+k).textContent=adj[k]});$('#invert').checked=!!adj.invert;
  syncBg();syncGeo();syncLayers();syncResize();updUndo();lookSel();updInfo();
  if(tab==='looks'){lookDirty=true;renderLooks()}
}

/* ---------- init ---------- */
document.fonts.ready.then(draw);FONTS.forEach(f=>document.fonts.load(`40px "${f}"`).then(draw).catch(()=>{}));
sample();
const t0=store.get('tab','adjust');setTab(['adjust','looks','cutout','layers','crop','gif'].includes(t0)?t0:'adjust');
updInfo();

/* ---------- shared API for other modules (video editor) ---------- */
window.Glint={toast,saveFile,FONTS,FILTER_OK,colorGrid,ANIM_LIST,FX,prep,
  getPhotos(){stash();return docs.map((d,i)=>{const st=docState(d,i);return{name:d.name,c:compose(st.src.width,st.src.height,{...st,bg:st.bg.mode==='none'?null:st.bg})}})},
  onHide(){stopAnim()},onShow(){refreshStage();draw()},zip,
  openExport(){if(base)$('#exp').classList.add('on')},
  photo:{
    serialize(){stash();return{cur,docs:docs.map(d=>({name:d.name,base:d.base,pristine:d.pristine===d.base?null:d.pristine,adj:{...d.adj},bg:{...d.bg},layers:d.layers.map(({_ac,_ak,...L})=>L)}))}},
    async load(p){
      const out=[];
      for(const d of (p&&p.docs)||[]){try{const base=await fileToCanvas(d.base,9000),pr=d.pristine?await fileToCanvas(d.pristine,9000):base,img=d.bg&&d.bg.img?await fileToCanvas(d.bg.img,9000):null,ls=[];
        for(const L of d.layers||[])if(L.type==='image'){if(L.img)ls.push({...L,img:await fileToCanvas(L.img,9000)})}else ls.push({...L});
        out.push({d,base,pr,bgo:{mode:'none',c1:'#ff5a36',c2:'#2747d8',...d.bg,img},ls})}catch{}}
      docs=[];cur=-1;isSample=false;
      for(const o of out){const nd=newDoc(o.base,o.d.name,o.ls);nd.pristine=o.pr;nd.adj={...A0,...o.d.adj};nd.bg=o.bgo;nd.hist=[{base:o.base,pristine:o.pr,adj:{...nd.adj},bg:{...nd.bg},layers:o.ls.map(l=>({...l}))}]}
      activate(docs.length?Math.min(p.cur||0,docs.length-1):-1);docs.forEach(updThumb);updHint();
    },
    clear(){docs=[];cur=-1;isSample=false;activate(-1)},
    isSample:()=>isSample,hasWork:()=>!isSample&&docs.length>0,
    thumbURL(){const d=docs[cur];if(!d||isSample)return'';updThumb(d);return d.th.toDataURL('image/jpeg',.75)},
    firstName:()=>docs[0]&&!isSample?docs[0].name:''
  }};
}

