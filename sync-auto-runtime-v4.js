'use strict';
/* Single production V4 runtime. Keep release gate false until 2-user E2E tests
 * have validated RLS, private binary covers, reconnect/retries and Cloudflare.
 * The client stays entirely local while gated; no cloud writes are attempted.
 */
(function(root){
 const RELEASE_APPROVED=false; // Never bypass verified account authorization.
 // The owner accepted the pilot's live two-device flow on 2026-12-02.
 // Fresh membership from the protected profiles table authorizes new customers.
 // Existing explicit server revocation remains authoritative.
 const MEMBER_ENROLLMENT_APPROVED=true;
 const MEMBER_ENROLLMENT_SINCE='2026-12-02T18:37:02.568Z';
 // Pilot remains fail-closed: only the designated UID and a fresh server-side
 // app_metadata flag can authorize this runtime. Global release stays gated.
 const PILOT_UID='f7847aa2-1243-4d04-87a8-18b41e2a1aa6';
 // Each account can be considered for staged rollout; server-owned app_metadata remains authoritative.
 function candidate(){return RELEASE_APPROVED||(typeof MC_ACCOUNT_ID==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(MC_ACCOUNT_ID)&&!(typeof MC_IMPORT_TEST==='boolean'&&MC_IMPORT_TEST));}
 async function authorize(options,probe=false){
  options.enableTombstones=false;
  options.tombstoneNotBefore=null;
  if(RELEASE_APPROVED)return true;
  const who=await root.CommercialBilling?.currentUser?.();
  if(who?.id!==options.uid)return false;
  let session=null;
  for(const store of [root.localStorage,root.sessionStorage]){
   try{const s=JSON.parse(store.getItem('mc_supabase_session_v1')||'null');if(s?.user?.id===options.uid&&s.access_token){session=s;break}}catch(_){}
  }
  if(!session||!/^https:\/\/[^/?#]+\/?$/.test(String(options.cfg?.url||'')))return false;
  const response=await fetch(options.cfg.url.replace(/\/+$/,'')+'/auth/v1/user',{headers:{apikey:options.cfg.publishableKey,Authorization:'Bearer '+session.access_token},cache:'no-store'});
  // Temporary server/network failure is not a revoked pilot authorization.
  // Fail closed for writes, but keep retrying authorization on the same account.
  if(!response.ok){if(response.status>=500||[408,425,429].includes(response.status))throw Error('Autorización HTTP '+response.status);return false}
  const verified=await response.json();
  const sameAccount=()=>MC_ACCOUNT_ID===options.uid&&DBN===options.dbName&&db===options.database;
  if(verified?.id!==options.uid||!sameAccount())return false;
  const claims=verified.app_metadata||{};
  if(claims.mc_sync_v4_enabled===false||claims.mc_sync_v4_disabled===true||
     (options.uid===PILOT_UID&&claims.mc_sync_v4_pilot===false))return false;
  let approved=claims.mc_sync_v4_enabled===true||(options.uid===PILOT_UID&&claims.mc_sync_v4_pilot===true);
  let enrolled=false;
  // No membership writes, billing changes, or privileged key in the browser.
  // RLS protects the profile and all data endpoints independently of this gate.
  if(!approved&&MEMBER_ENROLLMENT_APPROVED){
   const profileResponse=await fetch(options.cfg.url.replace(/\/+$/,'')+'/rest/v1/profiles?id=eq.'+encodeURIComponent(options.uid)+'&select=id,role,membership_active,membership_valid_until',
    {headers:{apikey:options.cfg.publishableKey,Authorization:'Bearer '+session.access_token,Accept:'application/json'},cache:'no-store'});
   if(!profileResponse.ok){
    if(profileResponse.status>=500||[408,425,429].includes(profileResponse.status))throw Error('Membresía HTTP '+profileResponse.status);
    return false;
   }
   const rows=await profileResponse.json();
   if(!sameAccount()||!Array.isArray(rows)||rows.length!==1||rows[0].id!==options.uid)return false;
   const profile=rows[0],expiry=profile.membership_valid_until;
   enrolled=profile.role==='admin'||(profile.membership_active===true&&(expiry===null||(typeof expiry==='string'&&Number.isFinite(Date.parse(expiry))&&Date.parse(expiry)>Date.now())));
   approved=enrolled;
  }
  if(!approved||!sameAccount())return false;
  // Existing accounts retain their exact server cutoff; new customers use the
  // rollout fence. Explicit opt-out is honored. No old cached-client flag.
  const cutoff=claims.mc_sync_v4_tombstones_since??(enrolled?MEMBER_ENROLLMENT_SINCE:null);
  options.enableTombstones=claims.mc_sync_v4_tombstone_pilot_v2!==false&&(claims.mc_sync_v4_tombstone_pilot_v2===true||enrolled)&&typeof cutoff==='string'&&Number.isFinite(Date.parse(cutoff));
  options.tombstoneNotBefore=options.enableTombstones?cutoff:null;
  if(probe)options.stamp=await cloudStamp(options,session.access_token);
  return true;
 }
 const STATE={enabled:RELEASE_APPROVED,running:false,scheduled:false,lastError:null,lastSuccessful:null,
  lastUploads:0,lastDownloads:0,lastConflicts:0,pending:null};
 let job=null,activeIdentity=null,timer=null,pendingRetryMode=null,lastOnReturn=0,retryMs=5000,afterJobPush=false,afterJobRefresh=false;
 function timerIdentity(){
  return {uid:typeof MC_ACCOUNT_ID==='string'?MC_ACCOUNT_ID:null,dbName:typeof DBN==='string'?DBN:null,database:typeof db!=='undefined'?db:null};
 }
 function sameTimerAccount(identity){
  return identity.uid===MC_ACCOUNT_ID&&identity.dbName===DBN&&identity.database===db;
 }
 function reschedulePending(sent, retryMode='push'){
  // The timer does not authorize transport; every work() call verifies the
  // server pilot claim before starting any read or write.
  if(!candidate()||!sent||!Number(sent.pending)||timer)return;
  const errors=sent.conflicts||[];
  const retryable=errors.length>0&&errors.every(e=>
   /(?:HTTP 5\d\d|HTTP 429|HTTP 408|HTTP 425|Failed to fetch|Load failed|Network request failed|NetworkError|network|sin conexión|timeout|offline)/i.test(String(e.reason||'')));
  // Continue unvisited revisions or transient failures even after permanent CAS conflicts.
  const canProgress=typeof sent.unattempted==='number'
   ? sent.unattempted>0||Number(sent.retryablePending)>0
   : !errors.length||retryable;
  if(!canProgress)return;
  // Drain bounded batches promptly while revisions are making progress.
  // Back off when the queue stays pending without a confirmed change.
  const progressed=sent.uploaded>0||sent.acknowledged>0||sent.prepared>0;
  if(progressed)retryMs=5000;
  const delay=sent.coverPending&&!sent.unattempted?Math.max(60000,retryMs):retryMs;
  if(!progressed)retryMs=Math.min(retryMs*2,300000);
  pendingRetryMode=retryMode;
  const identity=timerIdentity();
  timer=setTimeout(()=>{
   timer=null;pendingRetryMode=null;
   STATE.scheduled=false;
   if(!sameTimerAccount(identity)){retryMs=5000;return}
   emit();
   work(retryMode).catch(e=>console.warn('MI COMICTECA retry de sincronización pendiente',e));
  },delay);
  STATE.scheduled=true;emit();
 }
 const emit=()=>{try{root.dispatchEvent(new CustomEvent('mc-sync-v4-status',{detail:{...STATE}}))}catch(_){}};
 function context(){
  if(typeof db==='undefined'||!db||typeof DBN!=='string'||typeof MC_ACCOUNT_ID!=='string'||!MC_ACCOUNT_ID)throw Error('Colección local no preparada');
  if(typeof MC_IMPORT_TEST==='boolean'&&MC_IMPORT_TEST)throw Error('La demo no se sincroniza');
  // Never allow a stale browser session to pair one account's IndexedDB with another UID.
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(MC_ACCOUNT_ID)||DBN!=='comicteca-user-'+MC_ACCOUNT_ID)
   throw Error('Cuenta y almacén privado no coinciden; sincronización bloqueada');
  if(!root.MCAutoSyncV4||!root.MCAutoCoversV4)throw Error('Motor de sincronización privada no cargado');
  return {database:db,dbName:DBN,uid:MC_ACCOUNT_ID,cfg:root.MI_COMICOTECA_CLOUD,coverTransport:root.MCAutoCoversV4,requireVerifiedIntent:MC_ACCOUNT_ID!==PILOT_UID};
 }
 function update(result,mode){
  STATE.lastError=null;STATE.lastSuccessful=new Date().toISOString();
  STATE.lastUploads=result?.sent?.uploaded||0;STATE.lastDownloads=result?.received?.downloaded||0;
  STATE.lastConflicts=(result?.sent?.conflicts?.length||0)+(result?.received?.conflicts?.length||0);
  // Private pilot diagnostic only. No titles, tokens, images or other
  // account data are transmitted or exposed to the general UI.
  if(typeof MC_ACCOUNT_ID==='string'&&MC_ACCOUNT_ID===PILOT_UID){
   STATE.pilotReasons={sent:(result?.sent?.conflicts||[]).map(x=>({id:x.id,reason:x.reason})),received:(result?.received?.conflicts||[]).map(x=>({id:x.id,reason:x.reason}))};
   if(STATE.lastConflicts)console.info('MI COMICTECA piloto V4',STATE.pilotReasons);
  }
  STATE.pending=result?.sent?.pending??null;
  STATE.coverPending=result?.sent?.coverPending??null;
  STATE.dataPending=result?.sent?.dataPending??null;
  STATE.lastError=STATE.lastConflicts?'Hay '+STATE.lastConflicts+' cambios que requieren revisión o reconexión':null;
  // A later successful upload can overtake a previously scheduled retry.
  // Cancel that obsolete retry and reset backoff only after the outbox is
  // confirmed empty; otherwise keep the pending operation retryable.
  // An upload ACK only proves the outbox was drained. It does not prove a
  // previously failed pull/full reconciliation has recovered remote changes.
  // Preserve that retry even if a manual push completes successfully.
  const unfinishedPull=pendingRetryMode==='both'||pendingRetryMode==='pull';
  const retryDownload=Number(result?.received?.retryablePending||0)>0;
  if(!retryDownload&&result?.sent&&Number(result.sent.pending)===0&&!(mode==='push'&&unfinishedPull)){
   if(timer){clearTimeout(timer);timer=null}
   pendingRetryMode=null;
   STATE.scheduled=false;
   retryMs=5000;
  }
  emit();
  // A failed private-cover download or a local race can leave remote updates
  // unapplied even when every outgoing revision has been acknowledged.
  // Retry the full reconciliation; do not treat an empty outbox as success.
  if(retryDownload){
   if(timer&&pendingRetryMode==='push'){clearTimeout(timer);timer=null}
   reschedulePending({pending:Number(result.received.retryablePending),unattempted:0,retryablePending:Number(result.received.retryablePending),conflicts:result.received.conflicts||[]},'both');
  }else reschedulePending(result?.sent,result?.sent?.coverPending&&!result.sent.dataPending&&!unfinishedPull?'push':mode);
  const recoveredCoverKeys=result?.received?.recoveredCoverKeys||[];
  if(recoveredCoverKeys.length){
   root.dispatchEvent(new CustomEvent('mc-private-covers-recovered',{detail:{keys:recoveredCoverKeys}}));
  }
  if(STATE.lastDownloads){
   root.dispatchEvent(new CustomEvent('mc-catalog-cloud-merged',{detail:{added:STATE.lastDownloads}}));
  }
 }
 // Read the watermark *before* a background reconciliation so racing writes
 // cannot be hidden behind a post-scan timestamp. Store no tokens or records.
 let previous=null;
 async function cloudStamp({uid,cfg,enableTombstones,tombstoneNotBefore},token){
  const url=new URL('/rest/v1/user_comics',cfg.url);
  url.search=new URLSearchParams({select:'updated_at',user_id:'eq.'+uid,order:'updated_at.desc.nullslast',limit:'1'});
  const response=await fetch(url.href,{headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+token,Prefer:'count=exact'},cache:'no-store'});
  if(!response.ok)throw Error('Control de cambios HTTP '+response.status);
  const rows=await response.json(),count=response.headers.get('content-range')?.split('/')[1];
  if(!/^\d+$/.test(count)||!Array.isArray(rows)||rows.length!==1||!Number.isFinite(Date.parse(rows[0]?.updated_at)))return null;
  return JSON.stringify([url.origin,uid,count,rows[0].updated_at,enableTombstones,tombstoneNotBefore]);
 }
 async function work(mode,background=false){
  if(root.MC_CATALOG_PROTECTION_PENDING)return {paused:true,reason:'Respaldo local pendiente'};
  if(!candidate())return {paused:true,reason:'Pendiente validación E2E y despliegue en micomicteca.es'};
  if(job){
   // Never reuse a previous account's in-flight result after an auth/account switch.
   if(activeIdentity && (typeof MC_ACCOUNT_ID!=='string'||MC_ACCOUNT_ID!==activeIdentity.uid||DBN!==activeIdentity.dbName||db!==activeIdentity.database))
    throw Error('Cambio de cuenta durante sincronización; operación bloqueada');
   // A save may happen while the initial 16k-record cloud scan is running.
   // Never let that save request vanish behind the already-running job.
   if(mode==='both'||mode==='pull')afterJobRefresh=true;
   else if(mode==='push')afterJobPush=true;
   return job;
  }
  job=(async()=>{
   STATE.running=true;emit();
   try{
    const options=context();
    activeIdentity={uid:options.uid,dbName:options.dbName,database:options.database};
    const authorized=await authorize(options,background);
    // Authorization is asynchronous: do not start a transport or publish
    // status if the account changed during the authorization request.
    if(MC_ACCOUNT_ID!==options.uid||DBN!==options.dbName||db!==options.database)
     throw Error('Cambio de cuenta durante sincronización; resultado descartado');
    STATE.enabled=authorized;
    emit();
    if(!STATE.enabled)return {paused:true,reason:'Sincronización aún no habilitada para esta cuenta'};
    const engine=root.MCAutoSyncV4;
    if(background&&options.stamp&&previous?.database===options.database&&previous.stamp===options.stamp&&
       Date.now()>=previous.at&&Date.now()-previous.at<3600000&&!STATE.lastError&&!STATE.lastConflicts&&!STATE.pending){
     const queued=await engine.txRows(options.database,'sync_outbox');
     if(!sameTimerAccount(activeIdentity))throw Error('Cambio de cuenta durante sincronización');
     if(!queued.length){
      STATE.lastSuccessful=new Date().toISOString();
      return {unchanged:true};
     }
    }
    if(mode!=='push')previous=null;
    const result=mode==='push'?{sent:await engine.uploadQueued(options)}:
      mode==='pull'?{received:await engine.pull(options)}:await engine.syncNow(options);
    // Auth may change while an awaited REST request is in flight. Never
    // acknowledge its result in the UI of a different private account.
    if(MC_ACCOUNT_ID!==options.uid||DBN!==options.dbName||db!==options.database)
     throw Error('Cambio de cuenta durante sincronización; resultado descartado');
    update(result,mode);
    if(background&&options.stamp&&result?.received&&!result.received.retryablePending&&!STATE.pending&&!STATE.lastConflicts)
     previous={database:options.database,stamp:options.stamp,at:Date.now()};
    return result;
   }catch(e){
    // A stale request must not publish errors or schedule retries under a new UID.
    // The new account will perform its own startup/reconnection reconciliation.
    if(activeIdentity && (typeof MC_ACCOUNT_ID!=='string'||MC_ACCOUNT_ID!==activeIdentity.uid||DBN!==activeIdentity.dbName||db!==activeIdentity.database))
     throw e;
    STATE.lastError=String(e.message||e);emit();
    // Network errors can reject the transport instead of returning a pending
    // result. Retry those without acknowledging or dropping the durable outbox.
    if(/(?:HTTP 5\d\d|HTTP 429|HTTP 408|HTTP 425|Failed to fetch|Load failed|Network request failed|NetworkError|network|sin conexión|timeout|offline)/i.test(STATE.lastError)){
     // A failed initial pull or full reconciliation must retry that same operation,
     // not silently degrade to push-only (which would leave remote edits unseen).
     reschedulePending({pending:1,conflicts:[{reason:STATE.lastError}]},mode);
    }
    throw e
   }
   finally{
    // A completed request may belong to a signed-out account. Never publish its
    // completion or replay its queued work against a newly opened private DB.
    const sameAccount=activeIdentity&&
     MC_ACCOUNT_ID===activeIdentity.uid&&DBN===activeIdentity.dbName&&db===activeIdentity.database;
    const completedUid=activeIdentity?.uid,completedDbName=activeIdentity?.dbName,completedDatabase=activeIdentity?.database;
    STATE.running=false;job=null;activeIdentity=null;
    const next=sameAccount?(afterJobRefresh?'both':afterJobPush?'push':null):null;
    afterJobRefresh=false;afterJobPush=false;
    if(sameAccount)emit();
    if(next)Promise.resolve().then(()=>{
     // Recheck after the microtask boundary: auth may change in the meantime.
     if(MC_ACCOUNT_ID!==completedUid||DBN!==completedDbName||db!==completedDatabase)return;
     return work(next).catch(e=>console.warn('MI COMICTECA sincronización reprogramada pendiente',e));
    });
   }
  })();
  return job;
 }
 function queueUpload(){
  if(!candidate())return;
  // Preserve an unfinished full pull/reconciliation when a new save replaces
  // its retry timer. A push-only debounce must not suppress remote changes.
  const nextMode=pendingRetryMode==='both'||pendingRetryMode==='pull'?'both':'push';
  if(timer){clearTimeout(timer);timer=null}
  pendingRetryMode=nextMode;
  STATE.scheduled=true;emit();
  const identity=timerIdentity();
  timer=setTimeout(()=>{
   timer=null;pendingRetryMode=null;STATE.scheduled=false;
   if(!sameTimerAccount(identity)){retryMs=5000;return}
   emit();work(nextMode).catch(e=>console.warn('MI COMICTECA auto-upload pendiente',e))
  },800);
 }
 function onReturn(){
  if(!candidate()||root.document?.hidden||Date.now()-lastOnReturn<5000)return;
  lastOnReturn=Date.now();
  work('both',true).catch(e=>console.warn('MI COMICTECA recuperación pendiente',e));
 }
 // Read only the active account's cache. An old version can also be a deliberate
 // replacement or removal, so never reattach a file based on its name alone.
 async function inspectSeriesCache(database,uid,comic){
  if(!comic?.id||!comic.publisher||!(comic.catalogHeader||comic.series))throw Error('Falta identificar la serie local');
  if(database.name!=='comicteca-user-'+uid)throw Error('Cuenta distinta');
  const label=r=>JSON.stringify([r.publisher,r.catalogHeader||r.series,r.startYear,r.volume,r.stage]
    .map(v=>String(v??'').trim().normalize('NFC').toLowerCase()));
  const target=label(comic),rows=new Map(),ambiguous=new Set();
  await new Promise((resolve,reject)=>{
   const tx=database.transaction('comics','readonly');
   const request=tx.objectStore('comics').openCursor();
   tx.onabort=()=>reject(tx.error||Error('No se pudo leer el catálogo'));
   tx.oncomplete=resolve;
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor)return;
    const r=cursor.value;
    if(r.id&&!r.deleted&&label(r)===target){
     const key=String(r.id).replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,110);
     if(rows.has(key))ambiguous.add(key);
     rows.set(key,{nr:String(r.issueNr??r.issue??'?'),linked:!!(r.coverKey||r.coverUrl),pending:!!(r.coverSyncPending||r.coverRemotePending&&!r.coverKey)});
    }
    cursor.continue();
   };
  });
  const name='mi-comicoteca-cover-user-'+uid;
  if(!root.caches)throw Error('El navegador no permite consultar la caché');
  const matches=new Map();
  if(await root.caches.has(name)){
   const cache=await root.caches.open(name);
   for(const req of await cache.keys()){
    const match=/^https:\/\/mi-comicoteca\.local\/cover\/([A-Za-z0-9_.-]+)$/.exec(req.url);
    if(!match)continue;
    const id=match[1].replace(/-(?:[a-f0-9]{20}|[a-f0-9]{64})$/,'');
    if(!rows.has(id)||ambiguous.has(id))continue;
    const response=await cache.match(req);
    if(!response?.ok||!/^image\/(webp|jpeg|png)$/i.test(response.headers.get('Content-Type')?.split(';')[0]||''))continue;
    const blob=await response.blob();
    if(!blob.size)continue;
    if(!matches.has(id))matches.set(id,true);
   }
  }
  const found=[...matches].filter(([key])=>!rows.get(key).linked);
  const numbers=found.map(([key])=>rows.get(key).nr).sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
  return ['Serie local · '+(comic.catalogHeader||comic.series)+' · '+rows.size+' fichas',
   'Con referencia de portada: '+[...rows.values()].filter(r=>r.linked).length,
   'Con subida de portada pendiente: '+[...rows.values()].filter(r=>r.pending).length,
   'Con archivo en caché: '+matches.size,
   'Con archivo en caché pero sin vínculo: '+found.length,
   numbers.length?'Números para revisar: '+numbers.join(', '):'',
   ambiguous.size?'Identificadores ambiguos excluidos: '+ambiguous.size:'',
   'Solo lectura. No se ha modificado la colección.'].filter(Boolean).join('\n');
 }
 // Scan only this user's append-only journal, one cursor row at a time.
 // A historical link is evidence of a save, not proof the bytes still exist.
 async function inspectSeriesHistory(database,uid,comic){
  if(!comic?.id||!comic.publisher||!(comic.catalogHeader||comic.series)||database.name!=='comicteca-user-'+uid)
   throw Error('No se pudo identificar la serie en esta cuenta');
  const label=r=>JSON.stringify([r.publisher,r.catalogHeader||r.series,r.startYear,r.volume,r.stage]
    .map(v=>String(v??'').trim().normalize('NFC').toLowerCase()));
  const target=label(comic),prefix='mc-history:'+uid+':',versions=[],seen=new Set();
  const linked=new Set(),credited=new Set(),saved=new Set(),links=new Set(),removed=new Map();
  const hasCover=r=>!!(r?.coverKey||r?.coverUrl);
  const fields=['id','publisher','catalogHeader','series','startYear','stage','volume','issueNr','issue','sourceId',
    'title','subtitle','authors','isbn','barcode','pages','format','edition','publicationDate','color',
    'universe','character','coverKey','coverUrl','coverSourceUrl','coverUrls','coverSha256'];
  await new Promise((resolve,reject)=>{
   const tx=database.transaction('settings','readonly');
   const request=tx.objectStore('settings').openCursor(root.IDBKeyRange.bound(prefix,prefix+'\uffff'));
   tx.onabort=()=>reject(tx.error||Error('Historial no disponible'));
   tx.oncomplete=resolve;
   request.onsuccess=()=>{
    const cursor=request.result;
    if(!cursor)return;
    const e=cursor.value;
    if(e.uid===uid&&String(e.key).startsWith(prefix)){
     const same=r=>r&&r.id===e.id&&label(r)===target;
     if(same(e.before)&&hasCover(e.before)&&same(e.after)&&!hasCover(e.after)){
      const op=({save:'guardado',download:'descarga',prepare:'preparación'})[e.operation]||'otro';
      if(!removed.has(op))removed.set(op,new Set());
      removed.get(op).add(e.id);
     }
     for(const side of ['before','after']){
      const r=e[side];
      if(!same(r))continue;
      const nr=String(r.issueNr??r.issue??'?');
      if(e.operation==='save'&&side==='after')saved.add(nr);
      if(hasCover(r))linked.add(nr);
      if([r.coverUrl,r.coverSourceUrl,...(Array.isArray(r.coverUrls)?r.coverUrls:[])].some(u=>/^https:\/\//i.test(u)))links.add(nr);
      if(Object.values(r.authors||{}).some(v=>String(v??'').trim()))credited.add(nr);
      const data=Object.fromEntries(fields.filter(k=>Object.hasOwn(r,k)).map(k=>[k,r[k]]));
      const key=JSON.stringify(data);
      if(!seen.has(key)){seen.add(key);versions.push({at:e.at,operation:e.operation,side,data})}
     }
    }
    cursor.continue();
   };
  });
  const ordered=set=>[...set].sort((a,b)=>a.localeCompare(b,'es',{numeric:true})).join(', ');
  return {versions,report:['Historial local de la serie',
   'Números con guardados registrados: '+saved.size,
   'Números con portada en el historial: '+linked.size,
   'Números con enlace de imagen: '+links.size,
   'Números con créditos en el historial: '+credited.size,
   linked.size?'Con portada: '+ordered(linked):'',
   ...[...removed].map(([op,ids])=>'Fichas que pasaron a estar sin portada en un proceso de '+op+': '+ids.size)
  ].filter(Boolean).join('\n')};
 }
 function coverDiagnostic(){
  const fragment=root.location?.hash||'';
  if(!fragment.startsWith('#diagnostico-portada='))return;
  const id=fragment.slice('#diagnostico-portada='.length);
  if(!/^[A-Za-z0-9_.:-]{1,180}$/.test(id))return;
  const doc=root.document;
  if(doc.getElementById('mc-cover-diagnostic'))return;
  const dialog=doc.createElement('dialog'),heading=doc.createElement('h2'),report=doc.createElement('pre');
  const retry=doc.createElement('button'),close=doc.createElement('button');
  dialog.id='mc-cover-diagnostic';
  heading.textContent='Comprobar portada';
  dialog.style.cssText='max-width:min(94vw,680px);max-height:85vh;overflow:auto;box-sizing:border-box';
  report.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';
  retry.textContent='Comprobar de nuevo';close.textContent='Cerrar';
  const apply=doc.createElement('button');
  apply.textContent='Aplicar la retirada de la portada';apply.hidden=true;
  const backup=doc.createElement('button');
  backup.textContent='Descargar historial de la serie (JSON)';backup.hidden=true;
  dialog.append(heading,report,apply,retry,backup,close);doc.body.append(dialog);
  close.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  async function check(applyRemoval=false){
   backup.hidden=true;backup.onclick=null;apply.hidden=true;retry.disabled=true;report.textContent='Consultando esta ficha…';
   try{
    const options=context(),identity=timerIdentity();
    if(!await authorize(options))throw Error('Esta sesión no tiene la sincronización activa.');
    const {database,uid,cfg}=options,engine=root.MCAutoSyncV4;
    let session=null;
    for(const storage of [root.localStorage,root.sessionStorage]){
     const candidate=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
     if(candidate?.user?.id===uid&&candidate.access_token){session=candidate;break}
    }
    if(!session)throw Error('Abre tu cuenta de MI COMICTECA y vuelve a comprobar.');
    const [local,remote,base,entry]=await Promise.all([
     engine.txOne(database,'comics',id),engine.lookup({uid,cfg,session,id}),
     engine.txOne(database,'sync_baseline',id),engine.txOne(database,'sync_outbox',id)
    ]);
    if(!sameTimerAccount(identity))throw Error('La cuenta ha cambiado. Vuelve a comprobar.');
    const baseline=base?.uid===uid?base:null,pending=entry?.uid===uid;
    const canApply=pending&&['save','import'].includes(entry.op??'save')&&local&&!local.deleted&&
     (local.coverKey||local.coverUrl)&&remote&&!remote.deleted&&remote.record.coverRejectedAt&&
     !remote.record.coverKey&&!remote.record.coverUrl;
    if(applyRemoval===true&&canApply){
     const updated={...local};
     for(const key of ['coverKey','coverUrl','coverUrls','coverSourceUrl','coverSyncPending','coverRemotePending','coverSyncedAt','coverSha256','coverRejectedAt','coverRejectedSourceUrl']){
      if(Object.hasOwn(remote.record,key))updated[key]=remote.record[key];else delete updated[key];
     }
     await engine.stagePreparedCover(database,{uid,original:local,expectedRev:entry.rev,updated,preserveIntent:true});
     return await check();
    }
    apply.hidden=!canApply;
    const plan=engine.decidePull({local,remote,baseline,pending});
    const label=row=>!row?'ficha ausente':row.coverKey?'con referencia privada':row.coverUrl?'con enlace externo, sin copia privada':'sin portada';
    report.textContent=['En este navegador: '+label(local),'En la nube: '+label(remote?.record),
     'Versión previamente confirmada: '+(baseline?.version||'ninguna'),
     'Cambio local pendiente: '+(pending?(entry.coverOnly&&remote&&!remote.deleted&&baseline?.version===remote.version?'solo queda la portada, datos confirmados':'sí'):'no'),'Decisión de descarga: '+(plan.reason||plan.action),
     'Último error de sincronización: '+(STATE.lastError||'ninguno registrado')].join('\n');
    if(local&&dialog.open){
     const summary=report.textContent;
     report.textContent=summary+'\n\nComprobando archivos de esta serie en el navegador…';
     let scan;
     try{scan=await inspectSeriesCache(database,uid,local)}
     catch(e){scan='No se pudo completar la comprobación local. '+String(e.message||e)}
     if(!sameTimerAccount(identity)||!dialog.open){dialog.close();return}
     report.textContent=summary+'\n\n'+scan+'\n\nConsultando historial local…';
     try{
      const history=await inspectSeriesHistory(database,uid,local);
      if(!sameTimerAccount(identity)||!dialog.open){dialog.close();return}
      report.textContent=summary+'\n\n'+scan+'\n\n'+history.report;
      backup.hidden=!history.versions.length;
      backup.onclick=()=>{
       if(!sameTimerAccount(identity)||!dialog.open){dialog.close();return}
       const data={type:'mc-series-history',version:1,versions:history.versions};
       const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
       const a=doc.createElement('a');a.href=url;a.download='MI_COMICTECA_historial_serie.json';a.click();
       setTimeout(()=>URL.revokeObjectURL(url),30000);
      };
     }catch(e){report.textContent=summary+'\n\n'+scan+'\n\nNo se pudo consultar el historial local.'}
    }
   }catch(error){report.textContent=String(error.message||error)}
   finally{retry.disabled=false}
  }
  apply.onclick=()=>check(true);retry.onclick=()=>check();dialog.showModal();check();
 }
 function begin(){
  coverDiagnostic();
  root.addEventListener('hashchange',coverDiagnostic);
  root.addEventListener('mc-local-comic-saved',queueUpload);
  root.addEventListener('online',()=>{if(candidate())work('both').catch(e=>console.warn('Reconexión pendiente',e))});
  root.addEventListener('focus',onReturn);
  root.document?.addEventListener('visibilitychange',onReturn);
  const kick=()=>{
   if(typeof db==='undefined'||!db||root.MC_CATALOG_BOOT_PENDING||root.MC_CATALOG_PROTECTION_PENDING){setTimeout(kick,250);return}
   if(!candidate())return;
   work('both',true).catch(e=>console.warn('MI COMICTECA arranque cloud pendiente',e));
  };
  setTimeout(kick,100);
  // Keep the staged-rollout scheduler alive even if auth is not ready at
  // DOMContentLoaded or a guest/account switch occurs. Each work() still
  // requires fresh server authorization before any private transport.
  if(!RELEASE_APPROVED){
   const poll=()=>{
    if(candidate()&&!root.document?.hidden&&!root.MC_CATALOG_BOOT_PENDING&&!root.MC_CATALOG_PROTECTION_PENDING&&typeof db!=='undefined'&&db&&DBN==='comicteca-user-'+MC_ACCOUNT_ID&&!job&&!timer){
     work('both',true).catch(e=>console.warn('MI COMICTECA recuperación automática pendiente',e));
    }
    setTimeout(poll,20000);
   };
   setTimeout(poll,20000);
  }
 }
 // Read-only pilot inspection: report only field names, revision/version
 // information, and the decision, never values, credentials or binaries.
 async function inspectPending(){
  const options=context();
  if(options.uid!==PILOT_UID||!await authorize(options))throw Error('Diagnóstico reservado al piloto autorizado');
  const identity=timerIdentity(),engine=root.MCAutoSyncV4;
  let session;
  for(const store of [root.localStorage,root.sessionStorage]){
   try{const item=JSON.parse(store.getItem('mc_supabase_session_v1')||'null');if(item?.user?.id===options.uid&&item.access_token){session=item;break}}catch(_){}
  }
  if(!session)throw Error('Sesión no disponible');
  const entries=(await engine.txRows(options.database,'sync_outbox')).filter(x=>x.uid===options.uid);
  const items=[];
  const canon=x=>x===undefined?undefined:root.MCSyncV3Core.canonical(x);
  const diff=(a,b)=>a&&b?[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>canon(a[k])!==canon(b[k])):null;
  for(const entry of entries.slice(0,20)){
   if(!sameTimerAccount(identity))throw Error('Cambio de cuenta');
   const local=await engine.txOne(options.database,'comics',entry.id),stored=await engine.txOne(options.database,'sync_baseline',entry.id);
   const base=stored?.uid===options.uid?stored:null;
   const remote=await engine.lookup({uid:options.uid,session,cfg:options.cfg,id:entry.id});
   try{
    const plan=engine.decideQueuedPush({entry,local,remote,baseline:base});
    items.push({id:entry.id,action:plan.action,reason:plan.reason||null,hasBaseline:!!base,hasPreEdit:!!entry.preEditRecord,baseVersion:base?.version||null,remoteVersion:remote?.version||null,remoteVsBase:diff(remote?.record,base?.record),remoteVsPreEdit:diff(remote?.record,entry.preEditRecord),localVsPreEdit:diff(local,entry.preEditRecord)});
   }catch(error){items.push({id:entry.id,action:'error',reason:String(error.message||error)})}
  }
  if(!sameTimerAccount(identity))throw Error('Cambio de cuenta');
  return {version:'20261202-member-enrollment1',pending:entries.length,items,status:{...STATE}};
 }
 const api={release:'20261202-member-enrollment1',inspectPending,get enabled(){return candidate()&&STATE.enabled},syncNow:()=>work('both'),pull:()=>work('pull'),uploadQueued:()=>work('push'),
  getStatus:()=>({...STATE})};
 root.MCAutoSyncRuntimeV4=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 if(typeof root.addEventListener==='function'&&root.document){
  if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',begin,{once:true});
  else begin();
 }
})(typeof window!=='undefined'?window:globalThis);