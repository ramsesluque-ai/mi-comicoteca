'use strict';
const MC_IMPORT_TEST = new URLSearchParams(location.search).get('modo') === 'prueba-importacion';
function mcAccountStorageId(){
 // Resolve the account BEFORE opening IndexedDB. sessionStorage alone vanishes
 // with a browser tab, which previously selected an empty guest database.
 // Cached IDs only select a namespace; commercial-billing verifies auth + RLS.
 for(const storage of [localStorage,sessionStorage]){
  try{
   const s=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   const id=s?.user?.id;
   if(typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id)&&typeof s.access_token==='string'&&s.access_token)return id;
  }catch(_){}
 }
 return null;
}
const MC_ACCOUNT_ID=mcAccountStorageId();
const DBN=MC_IMPORT_TEST?'comicteca-importacion-prueba-v2':MC_ACCOUNT_ID?'comicteca-user-'+MC_ACCOUNT_ID:'comicteca-guest-v1', DBV=2, PAGE=50;let db,current='dashboard',page=1,filters={},masterCollection=null,deferredInstall=null;
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const num=v=>{const n=parseFloat(String(v??'').replace(',','.'));return Number.isFinite(n)?n:0}; const money=v=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(num(v));
function toast(t){
 if(/(?:\b(?:Supabase|IndexedDB|CacheStorage|CoverVault|PostgREST|SQLSTATE|bad_jwt|TypeError|ReferenceError|AbortError|DOMException|QuotaExceededError|HTTP\s*\d{3})\b|failed to fetch|networkerror|access_token|exceed_\w+_quota|unexpected token|cannot read properties)/i.test(String(t))){
   t='No se pudo completar la operación. Vuelve a intentarlo.';
 }
 const e=$('#toast');e.textContent=t;e.classList.remove('hidden');setTimeout(()=>e.classList.add('hidden'),2200)}
function busy(v,t='Procesando…'){$('#loadingText').textContent=t;$('#loading').classList.toggle('hidden',!v)}
function openDB(){return new Promise((res,rej)=>{const r=indexedDB.open(DBN,DBV);r.onupgradeneeded=()=>{const d=r.result;for(const n of ['comics','purchases','master','settings','sync_outbox','sync_baseline'])if(!d.objectStoreNames.contains(n))d.createObjectStore(n,{keyPath:n==='settings'?'key':'id'})};r.onsuccess=()=>{db=r.result;db.onversionchange=()=>{db.close();console.warn('MI COMICTECA: cierra otras pestañas y recarga para actualizar el almacenamiento');};res(db)};r.onblocked=()=>console.warn('MI COMICTECA: actualización de la base local bloqueada por otra pestaña');r.onerror=()=>rej(r.error)})}
function allStore(name){return new Promise((res,rej)=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>res(r.result||[]);r.onerror=()=>rej(r.error)})}
function getStore(name,id){return new Promise((res,rej)=>{const r=db.transaction(name).objectStore(name).get(id);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
// Each user save and its outbox entry commit atomically. A successful browser
// save never falsely implies cloud confirmation; upload is retried separately.
function mcOutboxEnabled(name){return name==='comics'&&!MC_IMPORT_TEST&&!!MC_ACCOUNT_ID&&DBN==='comicteca-user-'+MC_ACCOUNT_ID}
function mcOutboxEntry(id){return {id:String(id),uid:MC_ACCOUNT_ID,rev:'r'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),createdAt:new Date().toISOString()}}
function mcOutboxNotify(){try{window.dispatchEvent(new CustomEvent('mc-local-comic-saved'))}catch(_){}}
// Append-only recovery journal in the existing account-private settings store.
function mcJournalRecord(tx,{uid,rev,id,before,after,operation}){
 tx.objectStore('settings').add({key:'mc-history:'+uid+':'+rev,id:String(id),uid,rev,operation,at:new Date().toISOString(),before:before??null,after:after??null});
}
function mcQueueTrackedSave(tx,store,outbox,v){
 const before=store.get(v.id),queued=outbox.get(v.id);
 let haveBefore=false,haveQueued=false;
 const finish=()=>{
  if(!haveBefore||!haveQueued)return;
  try{
   const prior=queued.result;
   if(prior&&prior.uid!==MC_ACCOUNT_ID){tx.abort();return}
   const next=mcOutboxEntry(v.id);
   // First pre-edit record is only a candidate; server must match it exactly.
   if(prior){
    if(prior.op!=='delete'&&prior.op!=='remove'&&prior.preEditRecord)next.preEditRecord=prior.preEditRecord;
   }else if(before.result)next.preEditRecord=before.result;
   next.desiredRecord=v;
   mcJournalRecord(tx,{uid:MC_ACCOUNT_ID,rev:next.rev,id:v.id,before:before.result,after:v,operation:'save'});
   store.put(v);outbox.put(next);
  }catch(_){tx.abort()}
 };
 before.onsuccess=()=>{haveBefore=true;finish()};
 queued.onsuccess=()=>{haveQueued=true;finish()};
 before.onerror=queued.onerror=()=>tx.abort();
}
function putStore(name,v){return new Promise((res,rej)=>{
 try{
  const track=mcOutboxEnabled(name);
  if(track&&(!v?.id||typeof v.id!=='string')){rej(Error('No se puede guardar una ficha sin ID'));return}
  const tx=db.transaction(track?[name,'sync_outbox','settings']:[name],'readwrite');
  const store=tx.objectStore(name);
  if(!track)store.put(v);
  else mcQueueTrackedSave(tx,store,tx.objectStore('sync_outbox'),v);
  tx.oncomplete=()=>{res(v);if(track)mcOutboxNotify()};
  tx.onabort=()=>rej(tx.error||Error('El guardado local no se pudo completar. No se ha marcado como sincronizado.'));
  tx.onerror=()=>{};
 }catch(e){rej(e)}
})}
// Deleting locally is also a persistent pending intent; never infer it from
// a missing row. V4 will only upload a deletion after dedicated tombstone tests.
function mcQueueTrackedDelete(tx,store,outbox,id){
 const before=store.get(id),queued=outbox.get(id);
 let haveBefore=false,haveQueued=false;
 const finish=()=>{
  if(!haveBefore||!haveQueued)return;
  try{
   const prior=queued.result;
   if(prior&&prior.uid!==MC_ACCOUNT_ID){tx.abort();return}
   if(!before.result&&!prior)return; // Absence is never a deletion instruction.
   const entry={...mcOutboxEntry(id),op:'delete',deleteIntentVersion:before.result?2:1,deletedAt:new Date().toISOString()};
   // Retain the last local value for recovery, and the first unsent
   // edit's ancestor for future conditional tombstone reconciliation.
   const deletedRecord=before.result||prior?.deletedRecord;
   const preEditRecord=prior?prior.preEditRecord:before.result;
   if(deletedRecord)entry.deletedRecord=deletedRecord;
   if(preEditRecord)entry.preEditRecord=preEditRecord;
   mcJournalRecord(tx,{uid:MC_ACCOUNT_ID,rev:entry.rev,id,before:deletedRecord,after:null,operation:'delete'});
   store.delete(id);outbox.put(entry);
  }catch(_){tx.abort()}
 };
 before.onsuccess=()=>{haveBefore=true;finish()};
 queued.onsuccess=()=>{haveQueued=true;finish()};
 before.onerror=queued.onerror=()=>tx.abort();
}
function delStore(name,id){return new Promise((res,rej)=>{
 try{
  const track=mcOutboxEnabled(name);
  const tx=db.transaction(track?[name,'sync_outbox','settings']:[name],'readwrite');
  const store=tx.objectStore(name);
  if(!track)store.delete(id);
  else mcQueueTrackedDelete(tx,store,tx.objectStore('sync_outbox'),id);
  tx.oncomplete=()=>{res();if(track)mcOutboxNotify()};
  tx.onabort=()=>rej(tx.error||Error('El borrado local no pudo completarse'));
  tx.onerror=()=>{};
 }catch(e){rej(e)}
})}
function clearStore(name){if(name==='comics'&&!MC_IMPORT_TEST)return Promise.reject(Error('Protección activa: no se permite vaciar tu catálogo.'));return new Promise((res,rej)=>{const r=db.transaction(name,'readwrite').objectStore(name).clear();r.onsuccess=()=>res();r.onerror=()=>rej(r.error)})}
// Imports also enqueue changes; cloud rehydration uses its own add-only
// transaction and therefore NEVER uploads historical cloud rows as new edits.
async function bulkPut(name,rows){return new Promise((res,rej)=>{
 try{
  const track=mcOutboxEnabled(name);
  // Validate the entire batch before opening a write transaction, so an
  // invalid later row cannot leave an earlier partial import committed.
  if(track&&rows.some(row=>!row?.id||typeof row.id!=='string'))throw Error('Importación sin ID');
  // If the same ID occurs repeatedly, keep the final intended value and the
  // first pre-edit snapshot; duplicate reads must not reset pending history.
  const items=track?[...new Map(rows.map(row=>[row.id,row])).values()]:rows;
  const tx=db.transaction(track?[name,'sync_outbox','settings']:[name],'readwrite');
  const st=tx.objectStore(name),outbox=track?tx.objectStore('sync_outbox'):null;
  tx.oncomplete=()=>{res();if(track&&rows.length)mcOutboxNotify()};
  tx.onabort=()=>rej(tx.error||Error('Importación local revertida'));
  tx.onerror=()=>{};
  try{for(const row of items){if(track)mcQueueTrackedSave(tx,st,outbox,row);else st.put(row)}}catch(e){try{tx.abort()}catch(_){}rej(e)}
  return;
 }catch(e){rej(e)}
})}
// Atomic per-release checkpoint; retain previous checkpoints and all pending edits.
// Existing schema is unchanged. No writes to Supabase or image deletion.
function mcProtectionCheckpoint(release){
 if(!mcOutboxEnabled('comics'))return Promise.resolve({skipped:true});
 return new Promise((resolve,reject)=>{
  try{
   const tx=db.transaction(['comics','sync_outbox','sync_baseline','settings'],'readwrite');
   const settings=tx.objectStore('settings'),key='mc-checkpoint:'+MC_ACCOUNT_ID+':'+release;
   const existing=settings.get(key);
   existing.onsuccess=()=>{
    if(existing.result)return;
    const stores=['comics','sync_outbox','sync_baseline'],results={};
    for(const name of stores){
     const q=tx.objectStore(name).getAll();
     q.onsuccess=()=>{
      results[name]=q.result;
      if(Object.keys(results).length!==stores.length)return;
      try{
       for(const name of stores){
        const rows=results[name];
        if(name!=='comics'&&rows.some(r=>r.uid!==MC_ACCOUNT_ID)){tx.abort();return}
        for(let i=0;i<rows.length;i+=250)settings.add({key:key+':'+name+':'+i,uid:MC_ACCOUNT_ID,store:name,records:rows.slice(i,i+250)});
       }
       settings.add({key,uid:MC_ACCOUNT_ID,release,at:new Date().toISOString(),counts:Object.fromEntries(stores.map(n=>[n,results[n].length]))});
      }catch(_){tx.abort()}
     };
     q.onerror=()=>tx.abort();
    }
   };
   existing.onerror=()=>tx.abort();
   tx.oncomplete=()=>resolve({verified:true});
   tx.onabort=()=>reject(Error('No se pudo conservar el respaldo de actualización; no se ha modificado la colección.'));
   tx.onerror=()=>{};
  }catch(e){reject(e)}
 });
}
async function mcExportProtectedHistory(){
 if(!mcOutboxEnabled('comics')||mcAccountStorageId()!==MC_ACCOUNT_ID)throw Error('Cuenta no verificada');
 const snapshot=await new Promise((resolve,reject)=>{
  const tx=db.transaction(['comics','sync_outbox','sync_baseline','settings'],'readonly'),out={};
  for(const name of ['comics','sync_outbox','sync_baseline','settings']){
   const q=tx.objectStore(name).getAll();
   q.onsuccess=()=>{out[name]=q.result};q.onerror=()=>reject(q.error);
  }
  tx.oncomplete=()=>resolve(out);tx.onabort=()=>reject(tx.error||Error('Lectura cancelada'));
 });
 if(mcAccountStorageId()!==MC_ACCOUNT_ID)throw Error('Cambio de cuenta');
 const history=snapshot.settings.filter(x=>x.uid===MC_ACCOUNT_ID&&/^mc-(history|checkpoint):/.test(x.key));
 const payload={format:'mc-protected-history-v1',uid:MC_ACCOUNT_ID,createdAt:new Date().toISOString(),comics:snapshot.comics,pending:snapshot.sync_outbox.filter(x=>x.uid===MC_ACCOUNT_ID),baselines:snapshot.sync_baseline.filter(x=>x.uid===MC_ACCOUNT_ID),history};
 const content=JSON.stringify(payload),bytes=new TextEncoder().encode(content);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(mcAccountStorageId()!==MC_ACCOUNT_ID)throw Error('Cambio de cuenta');
 download('MI_COMICOTECA_HISTORIAL_'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify({sha256:hash,payload}),'application/json');
}
function uuid(prefix='c'){return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,9)}
function cleanComic(r={}){const a=r.authors&&typeof r.authors==='object'&&!Array.isArray(r.authors)?r.authors:{};return {...r,id:r.id||r.external_id||uuid(),publisher:r.publisher||'',series:r.series||r.catalogHeader||r.catalog_header||'',catalogHeader:r.catalogHeader||r.catalog_header||r.series||'',volume:r.volume||'',stage:r.stage||'',startYear:r.startYear||r.start_year||'',issue:r.issue??r.issue_number??r.issueNr??'',issueNr:r.issueNr??r.issue_number??r.issue??'',format:r.format||'',status:r.status??'',tags:Array.isArray(r.tags)?r.tags.join('; '):(r.tags||''),group:r.group||r.group_character||'',universe:r.universe||'',character:r.character||'',arc:r.arc||r.story_arc||'',subtitle:r.subtitle||'',title:r.title||'',purchaseDate:r.purchaseDate||r.purchase_date||'',paid:r.paid??r.price_paid??'',estimated:r.estimated??r.estimated_value??'',condition:r.condition||'',location:r.location||'',read:r.read??(r.is_read===true?'Sí':r.is_read===false?'No':''),priority:r.priority||'',seller:r.seller||'',notes:r.notes||'',review:r.review||r.review_status||'',coverUrl:r.coverUrl||r.cover_url||'',isbn:r.isbn||'',legalDeposit:r.legalDeposit||r.legal_deposit||'',publicationDate:r.publicationDate||r.publication_date||'',pages:r.pages||'',color:r.color||'',edition:r.edition||'',authors:{...a,cover_artist:a.cover_artist||a.portadista||'',writer:a.writer||a.guionista||'',inker:a.inker||a.entintador||'',artist:a.artist||a.dibujante||a.dibujantes||'',colorist:a.colorist||a.colorista||'',translator:a.translator||a.traductor||''}}}
function issueNumberLabel(r){const raw=String(r?.issueNr??r?.issue??'').trim();if(!raw||/^(?:\[?n{1,3}\]?|\[?s\/?n\]?|\[?sin\s*n[uú]mero\]?|[-—?])$/i.test(raw))return 'N.º sin identificar';return '#'+raw}
function collectionParts(r){return {publisher:r.publisher||'',header:r.catalogHeader||r.series||'',volume:r.volume||'',stage:r.stage||'',year:String(r.startYear||'')}}
function ckey(r){const c=collectionParts(r);return [c.publisher,c.header,c.volume,c.stage,c.year].map(norm).join('|')}
function clabel(r){const c=collectionParts(r);return [c.publisher,c.header,c.volume&&('Vol. '+c.volume),c.year].filter(Boolean).join(' · ')}
function statusPill(s){return s==='In Collection'?'<span class="pill in">En colección</span>':s==='On Wish List'?'<span class="pill wish">Wishlist</span>':`<span class="pill">${esc(s||'Sin estado')}</span>`}
function img(r,cls='cover'){const u=String(r.coverUrl||'').trim();return u&&/^https:\/\//i.test(u)?`<img class="${cls}" src="${esc(u)}" alt="Portada" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=&quot;${cls} coverph&quot;>Sin portada</div>'">`:`<div class="${cls} coverph">Sin portada</div>`}
function head(t,s,a=''){return `<div class="top"><div><h1>${t}</h1><div class="sub">${s}</div></div><div class="actions">${a}</div></div>`}
function uniq(rows,key){const vals=rows.map(x=>String(x[key]??'').trim()).filter(Boolean);if(key!=='publisher')return [...new Set(vals)].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));const grouped=new Map();for(const v of vals){const k=v.toLocaleLowerCase('es');const existing=grouped.get(k);if(!existing||((v===v.toLocaleUpperCase('es'))&&existing!==existing.toLocaleUpperCase('es')))grouped.set(k,v)}return [...grouped.values()].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}))}
function setNav(v){$$('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.v===v))}
async function route(v){current=v;page=1;filters={};masterCollection=null;if(v==='master'&&typeof MCMasterUI!=='undefined'){MCMasterUI.publisher='';MCMasterUI.collectionKey='';MCMasterUI.activeIssueRows=[];}setNav(v);await render()}
$$('.nav button').forEach(b=>b.onclick=()=>route(b.dataset.v));
function hasTag(r,t){return norm(r.tags).split(/[;,|]/).map(x=>x.trim()).some(x=>x===norm(t))}
async function dashboard(){const r=await allStore('comics'),p=await allStore('purchases'),inc=r.filter(x=>x.status==='In Collection'),wish=r.filter(x=>x.status==='On Wish List'),active=r.filter(x=>x.status==='In Collection'||x.status==='On Wish List'),pending=r.filter(x=>!x.status),series=new Set(active.map(ckey)).size,pubs=new Set(active.map(x=>x.publisher).filter(Boolean)).size,paid=inc.reduce((s,x)=>s+num(x.paid),0),val=inc.reduce((s,x)=>s+num(x.estimated),0);const g={};inc.forEach(x=>g[x.group||'Sin grupo']=(g[x.group||'Sin grupo']||0)+1);const top=Object.entries(g).sort((a,b)=>b[1]-a[1]).slice(0,10),mx=top[0]?.[1]||1;return head('Dashboard','Tu colección sincronizada, cifrada y disponible también sin conexión.',`<button class="btn primary" onclick="editComic()">+ Añadir cómic</button>`)+(!r.length?`<div class="notice"><b>Primera puesta en marcha.</b> Importa tu copia inicial ZIP o JSON desde “Sincronizar”.</div>`:'')+`<div class="grid"><div class="card kpi"><div class="l">En colección</div><div class="v">${inc.length.toLocaleString('es-ES')}</div></div><div class="card kpi"><div class="l">Wishlist</div><div class="v">${wish.length.toLocaleString('es-ES')}</div></div><div class="card kpi"><div class="l">Colecciones</div><div class="v">${series.toLocaleString('es-ES')}</div></div><div class="card kpi"><div class="l">Editoriales</div><div class="v">${pubs.toLocaleString('es-ES')}</div></div></div>${pending.length?`<div class="notice"><b>${pending.length.toLocaleString('es-ES')} registros sin estado.</b> Se conservan como pendientes y no se contabilizan como “En colección” ni Wishlist.</div>`:''}<div class="chartrow"><div class="card bars"><h3>Universos / grupos</h3>${top.map(([k,v])=>`<div class="barrow"><span>${esc(k)}</span><div class="barbg"><div class="bar" style="width:${100*v/mx}%"></div></div><b>${v}</b></div>`).join('')||'<div class="muted">Sin datos.</div>'}</div><div class="card"><h3>Resumen económico</h3><ul class="list"><li><span>Precio pagado registrado</span><b>${money(paid)}</b></li><li><span>Valor estimado</span><b>${money(val)}</b></li><li><span>Compras</span><b>${p.length}</b></li></ul><p class="muted small">La colección se guarda cifrada en la copia central y este dispositivo mantiene además una copia local offline.</p></div></div>`}
function filtOpts(rows,field,label,val=''){return `<select data-f="${field}"><option value="">${label}</option>${uniq(rows,field).map(x=>`<option ${x===val?'selected':''}>${esc(x)}</option>`).join('')}</select>`}
function authorSearch(x){const values=[x.writer,x.writers,x.script,x.author,x.artist,x.artists,x.penciller];const roles=x.authors;if(roles&&typeof roles==='object')values.push(...Object.values(roles));else values.push(roles);const names=[];const add=v=>{if(Array.isArray(v))return v.forEach(add);if(v&&typeof v==='object'){names.push(v.name||v.fullName||v.nombre||'');return;}if(typeof v==='string')names.push(v);};values.forEach(add);return names.join(' ');}
function filtered(rows,wish=false){let a=rows;if(wish)a=a.filter(x=>x.status==='On Wish List'&&!hasTag(x,'Completa')&&!hasTag(x,'Vendido'));else if(filters.status)a=a.filter(x=>x.status===filters.status);for(const [k,v] of Object.entries(filters)){if(!v||['q','status'].includes(k))continue;a=a.filter(x=>k==='publisher'?String(x[k]??'').trim().toLocaleLowerCase('es')===String(v).trim().toLocaleLowerCase('es'):String(x[k]??'')===String(v))}if(filters.q){const q=mcTextFilter(filters.q);a=a.filter(x=>q([x.publisher,x.series,x.catalogHeader,x.volume,x.stage,x.startYear,x.issueNr,x.title,x.subtitle,x.group,x.arc,x.isbn,authorSearch(x)].join(' ')))}return a}
function bindFilters(repaint){$$('[data-f]').forEach(el=>el.onchange=()=>{const k=el.dataset.f;filters[k]=el.value;if(['publisher','catalogHeader','volume','stage'].includes(k)){const order=['publisher','catalogHeader','volume','stage','startYear'],i=order.indexOf(k);order.slice(i+1).forEach(x=>delete filters[x])}page=1;repaint()});const q=$('#q');if(q)q.oninput=()=>{const value=q.value,caret=q.selectionStart,wasFocused=document.activeElement===q;filters.q=value;page=1;const restore=()=>{if(!wasFocused)return;const current=$('#q');if(!current)return;if(current.value!==value)current.value=value;if(document.activeElement!==current){current.focus({preventScroll:true});if(typeof caret==='number'&&current.setSelectionRange)current.setSelectionRange(caret,caret)}};restore();Promise.resolve().then(repaint).then(restore,restore)}}
