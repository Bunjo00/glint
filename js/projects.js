/* Glint projects module: autosave to this browser (IndexedDB), a projects library,
   and editable project files (.glint.zip) you can reopen or share.
   Uses only window.Glint (photo, video, zip, toast, saveFile, setMode). */
{
const G=window.Glint;
const $=s=>document.querySelector(s);
let db=null,curId=null,projName='',timer=0,chain=Promise.resolve(),suppress=false,armed=null;
const store={get(k){try{return localStorage.getItem('glint.'+k)}catch{return null}},set(k,v){try{v==null?localStorage.removeItem('glint.'+k):localStorage.setItem('glint.'+k,v)}catch{}}};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ---------- storage ---------- */
function openDB(){return new Promise((res,rej)=>{try{const r=indexedDB.open('glint',1);r.onupgradeneeded=()=>r.result.createObjectStore('projects',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}})}
const tx=(mode,fn)=>new Promise((res,rej)=>{const t=db.transaction('projects',mode),q=fn(t.objectStore('projects'));t.oncomplete=()=>res(q&&q.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)});
const put=p=>tx('readwrite',s=>s.put(p)),get=id=>tx('readonly',s=>s.get(id)),all=()=>tx('readonly',s=>s.getAll()),del=id=>tx('readwrite',s=>s.delete(id));

/* canvases become PNG blobs (cached per canvas, canvases are replaced rather than edited) */
const pngOf=c=>c._png||(c._png=new Promise(r=>c.toBlob(r,'image/png')));
async function deep(o){
  if(o instanceof HTMLCanvasElement)return await pngOf(o);
  if(o instanceof Blob)return o;
  if(Array.isArray(o))return Promise.all(o.map(deep));
  if(o&&typeof o==='object'){const r={};for(const k in o)if(k[0]!=='_')r[k]=await deep(o[k]);return r}
  return o;
}
async function snapshot(){return{photo:await deep(G.photo.serialize()),video:await deep(G.video.serialize()),mode:document.body.dataset.mode||'photo'}}
const hasWork=()=>G.photo.hasWork()||G.video.hasWork();
const thumbURL=()=>(document.body.dataset.mode==='video'&&G.video.thumbURL())||G.photo.thumbURL()||G.video.thumbURL();
const defName=()=>G.photo.firstName()||'Untitled project';

/* ---------- autosave ---------- */
function status(t){const s=$('#saveState');if(s)s.textContent=t;const m=$('#pjState');if(m)m.textContent=t}
function saveNow(){
  clearTimeout(timer);
  chain=chain.then(async()=>{
    if(!db||!hasWork())return;status('Saving…');
    try{
      const data=await snapshot();
      if(!curId){curId='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);projName=projName||defName();store.set('current',curId)}
      const old=await get(curId);
      await put({id:curId,name:projName,created:old?old.created:Date.now(),updated:Date.now(),thumb:thumbURL(),data});
      status('Saved');if($('#projM').classList.contains('on'))renderList();
    }catch(e){console.warn(e);status('Not saved');G.toast('Could not save. Your browser storage may be full. Download a project file instead.')}
  });
  return chain;
}
G.changed=()=>{if(suppress)return;status(db?'Saving soon…':'');clearTimeout(timer);timer=setTimeout(saveNow,1200)};
addEventListener('pagehide',()=>{if(timer)saveNow()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&timer)saveNow()});

/* ---------- open / new ---------- */
async function loadData(d,name,id){
  suppress=true;
  try{await G.photo.load(d.photo||{docs:[]});await G.video.load(d.video||null);if(d.mode)G.setMode(d.mode)}
  finally{suppress=false}
  curId=id;projName=name;store.set('current',id);status(id?'Saved':'');syncName();
}
async function openProject(id){
  if(id===curId){$('#projM').classList.remove('on');return}
  await saveNow();const p=await get(id);if(!p)return G.toast('That project is gone');
  G.toast('Opening '+p.name+'…');await loadData(p.data,p.name,id);$('#projM').classList.remove('on');G.toast('Opened '+p.name);
}
async function newProject(){
  await saveNow();suppress=true;try{G.photo.clear();await G.video.clear()}finally{suppress=false}
  curId=null;projName='';store.set('current',null);status('');syncName();$('#projM').classList.remove('on');G.toast('New project started. It saves by itself as you work.');
}
async function copyProject(id){
  await saveNow();const p=await get(id||curId);if(!p)return G.toast('Save something first');
  const n={...p,id:'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:p.name+' copy',created:Date.now(),updated:Date.now()};
  await put(n);renderList();G.toast('Made a copy: '+n.name);
}
async function removeProject(id,btn){
  if(armed!==id){armed=id;btn.textContent='Tap again to delete';btn.classList.add('pri');setTimeout(()=>{if(armed===id){armed=null;renderList()}},3500);return}
  armed=null;await del(id);if(id===curId){curId=null;store.set('current',null);status('')}renderList();G.toast('Project deleted');
}

/* ---------- project files (.glint.zip) ---------- */
const extOf=t=>({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/mp4':'m4a','audio/ogg':'ogg','audio/webm':'webm'}[t]||'bin');
async function packFile(name,data){
  const files=[];let n=0;
  const walk=async o=>{
    if(o instanceof Blob){const f=`media/${++n}.${extOf((o.type||'').split(';')[0])}`;files.push({name:f,data:new Uint8Array(await o.arrayBuffer())});return{$blob:f,type:o.type||''}}
    if(Array.isArray(o)){const r=[];for(const v of o)r.push(await walk(v));return r}
    if(o&&typeof o==='object'){const r={};for(const k in o)r[k]=await walk(o[k]);return r}
    return o;
  };
  const json=await walk(data);files.unshift({name:'project.json',data:new TextEncoder().encode(JSON.stringify({glint:1,name,saved:new Date().toISOString(),data:json}))});
  return G.zip(files);
}
function unzip(buf){
  const dv=new DataView(buf),u8=new Uint8Array(buf),out={},dec=new TextDecoder();let p=0;
  while(p+30<=u8.length&&dv.getUint32(p,true)===0x04034b50){
    const method=dv.getUint16(p+8,true),size=dv.getUint32(p+18,true),nl=dv.getUint16(p+26,true),el=dv.getUint16(p+28,true),name=dec.decode(u8.subarray(p+30,p+30+nl)),st=p+30+nl+el;
    if(method!==0)throw new Error('compressed');out[name]=u8.slice(st,st+size);p=st+size;
  }
  return out;
}
async function downloadProject(){
  await saveNow();if(!hasWork())return G.toast('Nothing to save yet');
  G.toast('Packing your project…');const name=projName||defName(),z=await packFile(name,await snapshot());
  G.saveFile(name.replace(/[^\p{L}\p{N} _-]/gu,'').trim().slice(0,60)+'.glint.zip',z);
}
async function importFile(f){
  try{
    const files=unzip(await f.arrayBuffer()),pj=files['project.json'];if(!pj)throw new Error('not a project');
    const meta=JSON.parse(new TextDecoder().decode(pj));
    const revive=o=>{if(o&&typeof o==='object'){if(o.$blob)return new Blob([files[o.$blob]||new Uint8Array()],{type:o.type||''});if(Array.isArray(o))return o.map(revive);const r={};for(const k in o)r[k]=revive(o[k]);return r}return o};
    await saveNow();const data=revive(meta.data),name=meta.name||f.name.replace(/\.glint\.zip$|\.zip$/i,'');
    let id=null;if(db){id='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);await put({id,name,created:Date.now(),updated:Date.now(),thumb:'',data})}
    await loadData(data,name,id);if(db)saveNow();$('#projM').classList.remove('on');G.toast('Opened '+name+'. Keep editing!');
  }catch(e){console.warn(e);G.toast(String(e&&e.message)==='compressed'?'This zip was re-compressed. Use the original Glint project file.':'That is not a Glint project file')}
}
$('#pjImport').addEventListener('click',()=>$('#pjFile').click());
$('#pjFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)importFile(f)});
addEventListener('drop',e=>{const f=[...(e.dataTransfer?.files||[])].find(f=>/\.zip$/i.test(f.name));if(!f)return;e.preventDefault();e.stopImmediatePropagation();document.body.classList.remove('drop');importFile(f)},true);

/* ---------- projects window ---------- */
function syncName(){const i=$('#pjName');if(i)i.value=projName||(hasWork()?defName():'')}
const when=t=>{const d=new Date(t),now=new Date();return d.toDateString()===now.toDateString()?'Today '+d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString([],{day:'numeric',month:'short',year:d.getFullYear()===now.getFullYear()?undefined:'numeric'})};
async function renderList(){
  const L=$('#pjList');
  if(!db){L.innerHTML='<p class="note">This browser is not letting the page store projects (private mode or blocked storage). You can still download project files and open them later.</p>';return}
  const ps=(await all()).sort((a,b)=>b.updated-a.updated);
  if(!ps.length){L.innerHTML='<p class="note">No saved projects yet. Start editing and your work saves here by itself.</p>';return}
  L.innerHTML=ps.map(p=>`<div class="pj${p.id===curId?' on':''}" data-id="${esc(p.id)}"><button class="pjo" data-a="open">${p.thumb&&p.thumb.startsWith('data:image/')?`<img alt="" src="${esc(p.thumb)}">`:'<span class="pjx"></span>'}<b></b><small>${esc(when(p.updated))}${p.id===curId?' · open now':''}</small></button><div class="row"><button class="mini" data-a="copy" title="Make a copy">Copy</button><button class="mini" data-a="del" title="Delete">Delete</button></div></div>`).join('');
  L.querySelectorAll('.pj').forEach((el,i)=>el.querySelector('b').textContent=ps[i].name);
}
$('#pjList').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const id=b.closest('.pj').dataset.id,a=b.dataset.a;if(a==='open')openProject(id);else if(a==='copy')copyProject(id);else if(a==='del')removeProject(id,b)});
$('#projBtn').addEventListener('click',()=>{syncName();renderList();$('#projM').classList.add('on')});
$('#pjNew').addEventListener('click',newProject);
$('#pjCopy').addEventListener('click',()=>copyProject());
$('#pjDown').addEventListener('click',downloadProject);
$('#expProj')?.addEventListener('click',()=>{$('#exp').classList.remove('on');downloadProject()});
$('#pjName').addEventListener('input',e=>{projName=e.target.value.trim()||'';G.changed()});

/* ---------- start: reopen the last project ---------- */
(async()=>{
  try{db=await openDB()}catch{db=null;status('')}
  if(!db)return;
  const id=store.get('current');if(!id)return;
  try{const p=await get(id);if(p&&!hasWork()){await loadData(p.data,p.name,id);G.toast('Welcome back. Your last project is open.')}}catch(e){console.warn(e)}
})();
}
