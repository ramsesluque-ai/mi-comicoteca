'use strict';
/* MI COMICTECA — V4 automatic sync controller, staged behind explicit integration gate.
 * IndexedDB is the offline working copy; Supabase is the authenticated account cloud.
 * Save events are recorded atomically by app1.js into sync_outbox.
 * No unqueued historical records are ever sent to the cloud.
 * No deletion is inferred from missing rows; no unconditional cloud updates.
 */
(function(root){
 const MAX_UPLOADS=40,OWNER='0bcbe06d-263d-4ac1-a516-355d27d417f1';
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
 const engine=()=>root.MCSyncV3Core;
 function json(x){return engine().canonical(x)}
 function sessionFromStore(uid){
  for(const storage of [root.localStorage,root.sessionStorage]){
   try{
    const s=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
    if(s?.user?.id===uid&&s.access_token)return s;
   }catch(_){}
  }
  throw Error('La sesión no coincide con la colección local');
 }
 // CommercialBilling is responsible for safe JWT renewal (including 403/bad_jwt).
 // Without this check an offline outbox can remain blocked after token expiry.
 async function freshSession(uid){
  if(typeof root.CommercialBilling?.currentUser==='function'){
   const who=await root.CommercialBilling.currentUser();
   assert(who?.id===uid,'La sesión autenticada cambió; sincronización detenida');
  }
  return sessionFromStore(uid);
 }
 function txRows(database,store){
  return new Promise((res,rej)=>{
   const q=database.transaction(store,'readonly').objectStore(store).getAll();
   q.onsuccess=()=>res(q.result||[]);
   q.onerror=()=>rej(q.error||Error('No se pudo leer '+store));
  });
 }
 function txOne(database,store,id){
  return new Promise((res,rej)=>{
   const q=database.transaction(store,'readonly').objectStore(store).get(id);
   q.onsuccess=()=>res(q.result||null);
   q.onerror=()=>rej(q.error||Error('No se pudo consultar '+store));
  });
 }
 function validateIdentity({database,dbName,uid}){
  assert(database&&uid&&dbName==='comicteca-user-'+uid,'Cuenta y base IndexedDB no coinciden');
  assert(['comics','sync_outbox','sync_baseline'].every(n=>database.objectStoreNames.contains(n)),
   'La base local debe actualizarse antes de sincronizar');
 }
 async function lookup({uid,session,cfg,id,fetcher=fetch}){
  assert(/^[a-zA-Z0-9_.:-]{1,180}$/.test(id),'ID de ficha no admitido por la API segura');
  const path='comics:'+id;
  const url=String(cfg.url).replace(/\/+$/,'')+'/rest/v1/user_comics?select=user_id,local_id,metadata,updated_at&user_id=eq.'+
   encodeURIComponent(uid)+'&local_id=eq.'+encodeURIComponent(path)+'&limit=1';
  const response=await fetcher(url,{headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+session.access_token},cache:'no-store'});
  assert(response.ok,'Consulta cloud HTTP '+response.status);
  const batch=await response.json();
  assert(Array.isArray(batch)&&batch.length<=1,'Consulta cloud inconsistente');
  if(!batch.length)return null;
  const row=batch[0];
  assert(row.user_id===uid&&row.local_id===path&&row.metadata?.kind==='comics'&&String(row.metadata.record?.id)===id,
   'Datos remotos de otra cuenta o identificador inválido');
  return {record:row.metadata.record,version:row.updated_at,deleted:row.metadata.deleted===true};
 }
 function decidePull({local,remote,baseline,pending}){
  if(baseline?.deleted===true)return {action:'conflict',reason:'baja-confirmada-no-se-puede-resucitar'};
  if(!remote||remote.deleted)return {action:'conflict',reason:'eliminacion-o-ficha-remota-no-disponible'};
  if(pending)return {action:'defer',reason:'cambios-locales-pendientes'};
  if(baseline?.version&&(!Number.isFinite(Date.parse(remote.version))||Date.parse(remote.version)<Date.parse(baseline.version)||
    (remote.version===baseline.version&&json(remote.record)!==json(baseline.record))))
   return {action:'conflict',reason:'version-remota-retrocedida-o-inconsistente'};
  if(!local)return {action:'download',record:remote.record,version:remote.version};
  if(json(local)===json(remote.record))return {action:'ack',record:remote.record,version:remote.version};
  if(!baseline?.record)return {action:'conflict',reason:'primera-sincronizacion-con-diferencias'};
  if(json(local)===json(baseline.record))
   return {action:'download',record:remote.record,version:remote.version};
  return {action:'conflict',reason:'cambios-sin-confirmar-o-simultaneos'};
 }
 function decidePush({local,remote,baseline}){
  if(baseline?.deleted===true)return {action:'conflict',reason:'baja-confirmada-no-se-puede-resucitar'};
  if(!local)return {action:'conflict',reason:'ficha-local-desaparecida'};
  if(local.deleted===true)return {action:'conflict',reason:'baja-sin-tombstone-validada'};
  if(remote?.deleted)return {action:'conflict',reason:'ficha-eliminada-en-nube'};
  if(!remote)return baseline?{action:'conflict',reason:'ficha-central-desaparecida'}:
   {action:'insert',record:local,mode:'insert',expectedVersion:null};
  if(json(local)===json(remote.record))return {action:'ack',record:remote.record,version:remote.version};
  if(!baseline?.record)return {action:'conflict',reason:'cambios-locales-sin-version-base'};
  if(json(remote.record)!==json(baseline.record)){
   // A previous remote edit can already have been incorporated into the
   // user's current record even if this device retained an older baseline.
   // Accept ONLY if every field changed remotely since the acknowledged
   // ancestor is identical in the current local record. No remote field
   // may be lost, including the complete private-cover metadata.
   const base=baseline.record,cloud=remote.record;
   const field=(record,key)=>Object.hasOwn(record,key)?json(record[key]):undefined;
   const keys=new Set([...Object.keys(base),...Object.keys(cloud)]);
   const converged=String(base.id)===String(local.id)&&String(cloud.id)===String(local.id)&&
    Number.isFinite(Date.parse(baseline.version))&&Number.isFinite(Date.parse(remote.version))&&
    [...keys].every(k=>field(base,k)===field(cloud,k)||field(local,k)===field(cloud,k));
   if(!converged)return {action:'conflict',reason:'cambio-concurrente-en-la-nube'};
  }
  return {action:'update',record:local,mode:'update',expectedVersion:remote.version};
 }
 // Prepare a versioned tombstone only with an explicit pending deletion
 // and a common ancestor matching the authenticated server row. This planner
 // has no side effects. The CAS RPC is deployed; cloud tombstone writes stay
 // opt-in (enableTombstones=false by default) until live two-user RLS/E2E passes.
 function planDelete({entry,local,remote,baseline,uid,tombstoneNotBefore=null}){
  if(!entry||entry.uid!==uid||!['delete','remove'].includes(entry.op)||local)
   return {action:'conflict',reason:'baja-local-no-verificada'};
  if(!remote||String(remote.record?.id)!==String(entry.id)||!Number.isFinite(Date.parse(remote.version)))
   return {action:'conflict',reason:'baja-central-no-verificada'};
  // The rollout date gates the user's action. A newer explicit intent may
  // target an older acknowledged edition. Never replay a blocked old entry.
  if(tombstoneNotBefore!==null){
   const cutoff=Date.parse(tombstoneNotBefore),created=Date.parse(entry.createdAt),deleted=Date.parse(entry.deletedAt),baseVersion=Date.parse(baseline?.version);
   if(!Number.isFinite(cutoff)||!Number.isFinite(created)||!Number.isFinite(deleted)||!Number.isFinite(baseVersion)||created<cutoff||deleted<cutoff||
      (baseVersion<cutoff&&!remote.deleted&&entry.deleteIntentVersion!==2)||
      baseline?.uid!==uid||!baseline.record||!entry.deletedRecord||json(entry.deletedRecord)!==json(baseline.record)||(!remote.deleted&&baseline.version!==remote.version))
    return {action:'conflict',reason:'baja-anterior-al-piloto-o-sin-confirmacion'};
  }
  const ancestor=baseline?.uid===uid?baseline.record:entry.preEditRecord;
  if(!ancestor||String(ancestor.id)!==String(entry.id)||json(ancestor)!==json(remote.record))
   return {action:'conflict',reason:'baja-con-cambio-concurrente-o-sin-base'};
  if(remote.deleted)return {action:'ack-delete',record:remote.record,version:remote.version};
  return {action:'tombstone',id:entry.id,expectedVersion:remote.version};
 }
 // A durable delete intent takes precedence over a surviving local row.
 // With enableTombstones=false (the default), queued deletes remain conflicts;
 // only the explicitly gated CAS path above may send a tombstone.
 // Reconcile independent changes against a known common ancestor.
 // Restrict automatic rebasing to edits that do not alter any cover field
 // or record identity. Divergent edits to the same field stay pending.
 function rebaseIndependent({local,remote,baseline,preEditRecord}){
  if(!local||!remote?.record||remote.deleted||local.deleted||!baseline?.record||
     !Number.isFinite(Date.parse(baseline.version))||!Number.isFinite(Date.parse(remote.version)))return null;
  const base=baseline.record,cloud=remote.record,prior=preEditRecord||base;
  if(base.id!==local.id||cloud.id!==local.id||prior.id!==local.id||prior.deleted)return null;
  const fields=new Set([...Object.keys(base),...Object.keys(prior),...Object.keys(local),...Object.keys(cloud)]);
  const value=(row,key)=>Object.hasOwn(row,key)?json(row[key]):undefined;
  const coverFields=[...fields].filter(key=>/^cover/i.test(key));
  const unchangedLocalCover=cloud.coverRejectedAt&&!cloud.coverKey&&!cloud.coverUrl&&
   coverFields.every(key=>value(local,key)===value(base,key)&&value(prior,key)===value(base,key));
  // A deliberate cover removal can coexist with a remote text edit.
  // Never merge competing image replacements or restore a rejected image.
  const explicitLocalRemoval=local.coverRejectedAt&&!local.coverKey&&!local.coverUrl&&
   (prior.coverKey||prior.coverUrl)&&sameCoverFields(prior,base)&&sameCoverFields(prior,cloud);
  const result={...cloud};
  for(const key of fields){
   const b=value(base,key),p=value(prior,key),l=value(local,key),c=value(cloud,key);
   if(l===c)continue;
   if(/^cover/i.test(key)){
    if(unchangedLocalCover)continue;
    if(explicitLocalRemoval){if(Object.hasOwn(local,key))result[key]=local[key];else delete result[key];continue}
    return null;
   }
   // An explicit edit back to the old baseline value is still an edit.
   // Preserve the first pre-edit snapshot; never mistake that reversal
   // for an unchanged field when a device has a stale baseline.
   if(l===p){
    if(p!==b&&p!==c)return null; // unverified older local difference
    continue; // remote-only change against the acknowledged base
   }
   if(c!==p)return null; // actual divergent change or unknown ancestor
   if(Object.hasOwn(local,key))result[key]=local[key];else delete result[key];
  }
  return result;
 }
 function sameCoverFields(a,b){
  if(!a||!b||String(a.id)!==String(b.id))return false;
  const keys=new Set([...Object.keys(a),...Object.keys(b)].filter(k=>/^cover/i.test(k)));
  return [...keys].every(k=>Object.hasOwn(a,k)===Object.hasOwn(b,k)&&(!Object.hasOwn(a,k)||json(a[k])===json(b[k])));
 }
 function metadataOnlyEdit(entry,local,remote){
  return !!(entry?.desiredRecord&&entry?.preEditRecord&&remote&&!remote.deleted&&
    local?.coverSyncPending!==true&&sameCoverFields(entry.preEditRecord,local)&&sameCoverFields(local,remote.record));
 }
 function decideQueuedPush({entry,local,remote,baseline,requireVerifiedIntent=false}){
  if(entry?.op==='delete'||entry?.op==='remove')
   return {action:'conflict',reason:'baja-pendiente-de-tombstone-CAS'};
  if(entry?.op!=null&&entry?.op!=='save'&&entry?.op!=='import')
   return {action:'conflict',reason:'operacion-outbox-no-admitida'};
  // Never send a stale local copy in place of an explicitly queued edit.
  if(requireVerifiedIntent&&!entry?.desiredRecord)return {action:'conflict',reason:'intencion-antigua-sin-respaldo-verificado'};
  if(entry?.desiredRecord&&(!local||json(entry.desiredRecord)!==json(local)))
   return {action:'conflict',reason:'edicion-pendiente-no-coincide-con-copia-local'};
  // Old devices may have a clean cached record but no recorded baseline.
  // Only an exact match with the authenticated remote record can establish
  // the missing common ancestor. Never infer it from timestamps or fields.
  if(entry?.preEditRecord){
   const prior=entry.preEditRecord;
   if(!remote||remote.deleted||String(prior.id)!==String(entry.id)){
    if(!baseline)return {action:'conflict',reason:'origen-de-edicion-no-verificado'};
   }else if(json(prior)===json(remote.record)&&Number.isFinite(Date.parse(remote.version))){
    // The first pre-edit snapshot can be fresher than an existing baseline
    // (for example after add-only restore followed by a desktop edit).
    // Only the exact authenticated remote match authorizes a CAS update.
    return decidePush({local,remote,baseline:{record:prior,version:remote.version}});
   }
  }
  const decision=decidePush({local,remote,baseline});
  if(decision.action==='conflict'&&decision.reason==='cambio-concurrente-en-la-nube'){
   const merged=rebaseIndependent({local,remote,baseline,preEditRecord:entry?.preEditRecord});
   if(merged&&json(merged)!==json(local))return {action:'rebase',record:merged,version:remote.version};
  }
  return decision;
 }
 function history(tx,{uid,id,before,after,operation}){
  const rev='sync-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  tx.objectStore('settings').add({key:'mc-history:'+uid+':'+rev,id,uid,rev,operation,at:new Date().toISOString(),before:before??null,after:after??null});
 }
 // A server-confirmed tombstone is only applied to an unchanged, acknowledged
 // local record. Unknown origins and concurrent local edits remain intact.
 function planRemoteDelete({local,remote,baseline,pending,uid}){
  if(!remote?.deleted||!Number.isFinite(Date.parse(remote.version)))return {action:'conflict',reason:'baja-remota-no-verificada'};
  if(pending)return {action:'defer'};
  if(baseline?.version&&(!Number.isFinite(Date.parse(baseline.version))||Date.parse(remote.version)<Date.parse(baseline.version)))
   return {action:'conflict',reason:'version-remota-retrocedida-o-inconsistente'};
  if(!local)return {action:'ack-delete',record:remote.record,version:remote.version};
  if(baseline?.uid!==uid||baseline.deleted||json(local)!==json(baseline.record))
   return {action:'conflict',reason:'baja-remota-con-cambio-local-o-sin-base'};
  return {action:'delete',record:remote.record,version:remote.version};
 }
 async function sendTombstone({uid,session,cfg,fetcher,plan}){
  assert(session?.user?.id===uid&&plan.action==='tombstone','Baja no autorizada');
  const localId='comics:'+plan.id;
  const response=await fetcher(cfg.url.replace(/\/+$/,'')+'/rest/v1/rpc/mc_sync_delete_v4',{
   method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
   cache:'no-store',body:JSON.stringify({p_local_id:localId,p_expected_updated_at:plan.expectedVersion})
  });
  assert(response.ok,'Baja cloud HTTP '+response.status);
  const result=await response.json();
  assert(result?.state==='deleted'&&result.local_id===localId&&typeof result.updated_at==='string'&&
   Number.isFinite(Date.parse(result.updated_at))&&Date.parse(result.updated_at)>=Date.parse(plan.expectedVersion)&&result.updated_at!==plan.expectedVersion,
   'Baja central no confirmada: '+String(result?.state||'unknown'));
  // Read back under the same authenticated UID; an RPC reply alone is not proof.
  const verified=await lookup({uid,session,cfg,id:plan.id,fetcher});
  assert(verified?.deleted===true&&verified.version===result.updated_at,'No se ha verificado la baja central');
  return verified;
 }
 function ackDelete(database,{uid,id,expectedRev,record,version}){
  return new Promise((resolve,reject)=>{
   try{
    const tx=database.transaction(['comics','sync_outbox','sync_baseline','settings'],'readwrite');
    const comics=tx.objectStore('comics'),outbox=tx.objectStore('sync_outbox'),base=tx.objectStore('sync_baseline');
    const a=comics.get(id),b=outbox.get(id);
    let ra=false,rb=false,cleared=false;
    const finish=()=>{
     if(!ra||!rb)return;
     try{
      const queued=b.result;
      if(queued&&queued.uid!==uid){tx.abort();return}
      // Preserve a newer local edit or re-addition; never erase it on late ACK.
      base.put({id,uid,record,version,deleted:true,at:new Date().toISOString()});
      if(!a.result&&queued?.rev===expectedRev&&['delete','remove'].includes(queued.op)){
       history(tx,{uid,id,before:queued.deletedRecord||record,after:null,operation:'delete-confirmed'});
       outbox.delete(id);cleared=true;
      }
     }catch(_){tx.abort()}
    };
    a.onsuccess=()=>{ra=true;finish()};b.onsuccess=()=>{rb=true;finish()};
    a.onerror=b.onerror=()=>tx.abort();
    tx.oncomplete=()=>resolve(cleared);tx.onabort=()=>reject(Error('Baja pendiente conservada: confirmación local revertida'));tx.onerror=()=>{};
   }catch(e){reject(e)}
  });
 }
 function commitLocal(database,{updates,uid,skipped=[]}){
  if(!updates.length)return Promise.resolve(0);
  return new Promise((resolve,reject)=>{
   let tx,performed=0,failed=false;
   try{
    tx=database.transaction(['comics','sync_outbox','sync_baseline','settings'],'readwrite');
    const comics=tx.objectStore('comics'),outbox=tx.objectStore('sync_outbox'),baseline=tx.objectStore('sync_baseline');
    const abort=()=>{if(!failed){failed=true;try{tx.abort()}catch(_){}}};
    for(const u of updates){
     const original=comics.get(u.id),pending=outbox.get(u.id);
     let haveComic=false,havePending=false,row,dirty;
     const attempt=()=>{
      if(!haveComic||!havePending||failed)return;
      try{
       // A save arriving during a remote scan must not discard that save,
       // but it must not block unrelated downloads or the subsequent upload.
       // Skip only the contested record; do not touch its baseline or outbox.
       if(dirty||!((row===undefined&&u.original===undefined)||(row!==undefined&&u.original!==undefined&&json(row)===json(u.original)))){
        skipped.push({id:u.id,reason:'modificacion-local-durante-descarga'});return
       }
       if(u.type==='download'){
        history(tx,{uid,id:u.id,before:row,after:u.record,operation:'download'});
        comics.put(u.record);performed++
       }
       if(u.type==='delete'){
        history(tx,{uid,id:u.id,before:row,after:null,operation:'download-delete'});
        comics.delete(u.id);performed++;
       }
       baseline.put({id:u.id,uid,record:u.record,version:u.version,...(['delete','ack-delete'].includes(u.type)?{deleted:true}:{}),at:new Date().toISOString()});
      }catch(_){abort()}
     };
     original.onsuccess=()=>{row=original.result;haveComic=true;attempt()};
     pending.onsuccess=()=>{dirty=!!pending.result;havePending=true;attempt()};
     original.onerror=abort;pending.onerror=abort;
    }
    tx.oncomplete=()=>resolve(performed);
    tx.onabort=()=>reject(Error('Error de almacenamiento durante la descarga; transacción revertida'));
    tx.onerror=()=>{};
   }catch(e){reject(e)}
  });
 }
 function ackUpload(database,{uid,id,expectedRev,record,version,keepCoverFor}){
  return new Promise((resolve,reject)=>{
   try{
    const tx=database.transaction(['comics','sync_outbox','sync_baseline'],'readwrite');
    const comics=tx.objectStore('comics'),outbox=tx.objectStore('sync_outbox'),base=tx.objectStore('sync_baseline');
    let cleared=false,hasComic=false,hasOutbox=false,live,queued,settled=false;
    const abort=()=>{if(!settled){settled=true;try{tx.abort()}catch(_){}}};
    const finalize=()=>{
     if(settled||!hasComic||!hasOutbox)return;
     try{
      if(queued&&queued.uid!==uid){abort();return}
      // Cloud version is acknowledged, but local data may have been edited in
      // another tab while the HTTP request was in flight. Never lose that edit.
      const differs=live===undefined||json(live)!==json(record);
      base.put({id,uid,record,version,at:new Date().toISOString()});
      if(keepCoverFor&&queued?.rev===expectedRev&&live&&json(live)===json(keepCoverFor)){
       outbox.put({...queued,rev:'image-'+crypto.randomUUID(),coverOnly:true,
        desiredRecord:live,preEditRecord:record});
      }else if(differs){
       if(!queued||queued.rev===expectedRev){
        outbox.put({id,uid,rev:'race-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),
          createdAt:new Date().toISOString(),op:live===undefined?'delete':'save',...(live===undefined?{deletedRecord:record}:{desiredRecord:live,preEditRecord:record})});
       }
      }else if(queued?.rev===expectedRev){
       outbox.delete(id);cleared=true;
      }
     }catch(_){abort()}
    };
    const a=comics.get(id),b=outbox.get(id);
    a.onsuccess=()=>{live=a.result;hasComic=true;finalize()};
    b.onsuccess=()=>{queued=b.result;hasOutbox=true;finalize()};
    a.onerror=abort;b.onerror=abort;
    tx.oncomplete=()=>resolve(cleared);
    tx.onabort=()=>reject(Error('No se pudo confirmar localmente el envío; cambio pendiente conservado'));
    tx.onerror=()=>{};
   }catch(e){reject(e)}
  });
 }

 // Preserve the exact user's edited record and revision while an external image
 // is converted to a private binary. Remote record remains untouched here.
 function stagePreparedCover(database,{uid,original,expectedRev,updated,remoteBaseline=null,preserveIntent=false}){
  return new Promise((resolve,reject)=>{
   try{
    const tx=database.transaction(['comics','sync_outbox','sync_baseline','settings'],'readwrite');
    const comics=tx.objectStore('comics'),outbox=tx.objectStore('sync_outbox'),base=tx.objectStore('sync_baseline');
    let live,queued,hasComic=false,hasQueued=false,failed=false;
    const abort=()=>{if(!failed){failed=true;try{tx.abort()}catch(_){}}};
    const finish=()=>{
     if(!hasComic||!hasQueued||failed)return;
     try{
      if(!live||json(live)!==json(original)||queued?.uid!==uid||queued?.rev!==expectedRev){
       abort();return;
      }
      history(tx,{uid,id:updated.id,before:live,after:updated,operation:'prepare'});
      comics.put(updated);
      const rev='cover-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
      if(preserveIntent){
       if(!['save','import'].includes(queued.op??'save')||remoteBaseline||
          (queued.desiredRecord&&json(queued.desiredRecord)!==json(original))){abort();return}
       outbox.put({...queued,rev,...(queued.desiredRecord?{desiredRecord:updated}:{})});
      }else outbox.put({id:updated.id,uid,rev,
        op:'save',desiredRecord:updated,createdAt:new Date().toISOString(),...(queued.preEditRecord?{preEditRecord:queued.preEditRecord}:{})});
      if(remoteBaseline){
       base.put({id:updated.id,uid,record:remoteBaseline.record,
        version:remoteBaseline.version,at:new Date().toISOString()});
      }
     }catch(_){abort()}
    };
    const a=comics.get(original.id),b=outbox.get(original.id);
    a.onsuccess=()=>{live=a.result;hasComic=true;finish()};
    b.onsuccess=()=>{queued=b.result;hasQueued=true;finish()};
    a.onerror=abort;b.onerror=abort;
    tx.oncomplete=()=>{
     try{root.dispatchEvent?.(new CustomEvent('mc-local-comic-saved'))}catch(_){}
     resolve(true);
    };
    tx.onabort=()=>reject(Error('La ficha cambió mientras se obtenía la portada; se conservaron los datos originales'));
    tx.onerror=()=>{};
   }catch(e){reject(e)}
  });
 }

 // Account-scoped scheduling hints only; the durable outbox remains authoritative.
 const attemptsByDb=new WeakMap();
 const retryableReason=reason=>/(?:HTTP 5\d\d|HTTP 429|HTTP 408|HTTP 425|Failed to fetch|Load failed|Network request failed|NetworkError|network|sin conexión|timeout|offline)/i.test(String(reason||''));
 function queueAttempts(database,uid){
  let state=attemptsByDb.get(database);
  if(!state||state.uid!==uid){state={uid,seq:0,failures:new Map()};attemptsByDb.set(database,state)}
  return state;
 }
 async function uploadQueued({database,dbName,uid,cfg,fetcher=fetch,coverTransport,onProgress=()=>{},limit=MAX_UPLOADS,requireVerifiedIntent=false,enableTombstones=false,tombstoneNotBefore=null}){
  validateIdentity({database,dbName,uid});
  const session=await freshSession(uid);
  await engine().verifySession({session,cfg,fetcher});
  assert(Number.isSafeInteger(limit)&&limit>0,'Límite de cola inválido');
  const state=queueAttempts(database,uid),failures=state.failures;
  const all=(await txRows(database,'sync_outbox')).filter(x=>x.uid===uid);
  const liveRevs=new Map(all.map(x=>[x.id,x.rev]));
  for(const [id,f] of failures)if(!liveRevs.has(id)||liveRevs.get(id)!==f.rev)failures.delete(id);
  const rank=x=>{const f=failures.get(x.id);return !f?(x.coverOnly?1:0):f.coverOnly?4:retryableReason(f.reason)?2:3};
  const entries=all.slice().sort((a,b)=>rank(a)-rank(b)||(failures.get(a.id)?.seq||0)-(failures.get(b.id)?.seq||0)).slice(0,limit);
  const stats={uploaded:0,acknowledged:0,prepared:0,conflicts:[],pending:all.length};
  for(const entry of entries){
   const current=await txOne(database,'sync_outbox',entry.id);
   if(!current||current.uid!==uid||current.rev!==entry.rev)continue;
   const local=await txOne(database,'comics',entry.id);
   const storedBaseline=await txOne(database,'sync_baseline',entry.id);
   const baseline=storedBaseline?.uid===uid?storedBaseline:null;
   let copying=false;
   try{
    const remote=await lookup({uid,session,cfg,id:entry.id,fetcher});
    if(enableTombstones&&['delete','remove'].includes(entry.op)){
     const plan=planDelete({entry,local,remote,baseline,uid,tombstoneNotBefore});
     if(plan.action==='conflict'){stats.conflicts.push({id:entry.id,reason:plan.reason});continue}
     const latest=await txOne(database,'sync_outbox',entry.id),live=await txOne(database,'comics',entry.id);
     if(live||latest?.rev!==entry.rev||latest?.uid!==uid){stats.conflicts.push({id:entry.id,reason:'baja-modificada-durante-envio'});continue}
     const proof=plan.action==='ack-delete'?remote:await sendTombstone({uid,session,cfg,fetcher,plan});
     assert(proof.deleted&&json(proof.record)===json(remote.record),'La baja central alteró el contenido original');
     await ackDelete(database,{uid,id:entry.id,expectedRev:entry.rev,record:proof.record,version:proof.version});
     if(plan.action==='ack-delete')stats.acknowledged++;else stats.uploaded++;
     continue;
    }
    const decision=decideQueuedPush({entry,local,remote,baseline,requireVerifiedIntent});
    if(decision.action==='conflict'){stats.conflicts.push({id:entry.id,reason:decision.reason});continue}
    if(decision.action==='rebase'){
     // Persist the merged value and its newly verified cloud ancestor in
     // one transaction. A later queued revision still needs a CAS write.
     await stagePreparedCover(database,{uid,original:local,expectedRev:entry.rev,
       updated:decision.record,remoteBaseline:remote});
     stats.prepared++;continue;
    }
    // Convert HTTPS linked covers only for records the user has SAVED; never
    // bulk-convert the original 16.523 remote records or change them silently.
    // An explicit edit to unrelated fields must not convert an unchanged cover.
    const linked=(!local.coverKey||local.coverRemotePending===true&&local.coverUrl===local.coverSourceUrl&&!local.coverSyncPending)&&/^https:\/\//i.test(String(local.coverUrl||''));
    const metadataOnly=!entry.coverOnly&&!(linked&&local.coverRemotePending)&&metadataOnlyEdit(entry,local,remote);
    // Commit the edition first. Never point at unverified private bytes or
    // displace a previous private image when the replacement is still local.
    if(entry.desiredRecord&&!metadataOnly&&(linked||local.coverSyncPending&&local.coverKey)){
     const record={...local};
     if(!linked||local.coverKey||remote?.record?.coverKey){
      for(const key of Object.keys(record))if(/^cover/i.test(key))delete record[key];
      for(const [key,value] of Object.entries(remote?.record||{}))if(/^cover/i.test(key))record[key]=value;
     }
     const confirmed=remote&&json(remote.record)===json(record);
     if(!confirmed||!entry.coverOnly){
      const newer=await txOne(database,'sync_outbox',entry.id);
      const live=await txOne(database,'comics',entry.id);
      if(newer?.uid!==uid||newer.rev!==entry.rev||!live||json(live)!==json(local))continue;
      const version=confirmed?remote.version:await engine().pushOne({session,cfg,fetcher,item:{
       id:entry.id,record,mode:decision.mode,expectedVersion:decision.expectedVersion
      }});
      await ackUpload(database,{uid,id:entry.id,expectedRev:entry.rev,record,version,keepCoverFor:local});
      if(!confirmed)stats.uploaded++;
      continue;
     }
    }
    if(!metadataOnly&&linked){
     copying=true;
     assert(typeof coverTransport?.prepareLinked==='function','No está disponible la copia privada de portadas enlazadas');
     const prepared=await coverTransport.prepareLinked({record:local.coverKey?{...local,coverKey:''}:local,uid,session,cfg});
     assert(prepared?.id===local.id&&/^[A-Za-z0-9_.-]{1,180}$/.test(String(prepared.coverKey||''))&&
      /^[a-f0-9]{64}$/.test(String(prepared.coverSha256||'')),
      'La portada enlazada no se convirtió en una copia privada válida');
     await stagePreparedCover(database,{uid,original:local,expectedRev:entry.rev,
       updated:prepared,remoteBaseline:decision.action==='ack'?remote:null});
     stats.prepared++;
     continue; // New outbox revision will upload the verified private binary.
    }
    if(decision.action==='ack'){
     // Matching metadata does not mean that a binary image is present locally.
     let proof=null;
     if(remote.record?.coverKey){
      assert(coverTransport?.upload&&coverTransport?.download,'No existe transporte de portadas verificable');
      try{proof=await coverTransport.upload({record:remote.record,uid,session,cfg,fetcher})}
      catch(error){
       // The source device may no longer have the binary; download it from
       // the already-verified private cloud record instead of losing the cover.
       proof=await coverTransport.download({record:remote.record,uid,session,cfg,fetcher});
      }
      assert(proof?.verified&&/^[a-f0-9]{64}$/.test(String(proof.sha256||'')),
       'La portada privada no se ha verificado; no se puede confirmar esta ficha');
     }
     if(proof?.verified&&(local.coverSyncPending===true||!local.coverSha256)){
      const prepared={...local,coverSha256:proof.sha256,coverSyncPending:false,
        coverSyncedAt:new Date().toISOString()};
      await stagePreparedCover(database,{uid,original:local,expectedRev:entry.rev,
        updated:prepared,remoteBaseline:remote});
      stats.prepared++;continue;
     }
     await ackUpload(database,{uid,id:entry.id,expectedRev:entry.rev,record:remote.record,version:remote.version});
     stats.acknowledged++;continue;
    }
    // Confirm private binary BEFORE metadata. Adding a SHA-256 and clearing
    // the pending flag is itself a local edit with a durable outbox revision.
    // No new image reference is published if every cover field is unchanged.
    const reuseCover=metadataOnly&&decision.action==='update'&&
      sameCoverFields(decision.record,remote.record);
     // A historical cover without a hash is not a new binary publication.
     // The existing authenticated row keeps its exact cover fields; CAS
     // still guards the metadata update. Recovery verifies the bytes separately.
    if(decision.record?.coverKey&&!reuseCover){
     copying=true;
     assert(typeof coverTransport?.upload==='function','No existe transporte de portadas verificable');
     // A title/status edit does not replace the cover. The authenticated
     // remote row identifies the same immutable private object and hash.
     // Verify that object directly instead of requiring a local binary upload.
     // New or replaced covers still follow the full upload path.
     const sameCover=decision.action==='update'&&remote?.record?.coverKey===decision.record.coverKey&&
       /^[a-f0-9]{64}$/.test(String(decision.record.coverSha256||''))&&
       remote.record.coverSha256===decision.record.coverSha256&&
       decision.record.coverSyncPending!==true;
     const proof=sameCover&&typeof coverTransport.verifyExisting==='function'
       ?await coverTransport.verifyExisting({record:decision.record,uid,session,cfg,fetcher})
       :await coverTransport.upload({record:decision.record,uid,session,cfg,fetcher});
     if(sameCover)assert(proof?.sha256===decision.record.coverSha256,'La portada remota no coincide con la huella confirmada');
     assert(proof?.verified&&/^[a-f0-9]{64}$/.test(String(proof.sha256||'')),
       'Storage no ha confirmado la huella SHA-256');
     if(local.coverSyncPending===true||!local.coverSha256){
      const prepared={...local,coverSha256:proof.sha256,coverSyncPending:false,
        coverSyncedAt:new Date().toISOString()};
      await stagePreparedCover(database,{uid,original:local,expectedRev:entry.rev,
        updated:prepared,remoteBaseline:null});
      stats.prepared++;continue;
     }
    }
    copying=false;
    const newer=await txOne(database,'sync_outbox',entry.id);
    const live=await txOne(database,'comics',entry.id);
    if(!newer||newer.uid!==uid||newer.rev!==entry.rev||!live||json(live)!==json(local)){
     stats.conflicts.push({id:entry.id,reason:'modificacion-durante-el-envio'});continue
    }
    const version=await engine().pushOne({session,cfg,fetcher,item:{
      id:entry.id,record:decision.record,mode:decision.mode,expectedVersion:decision.expectedVersion
    }});
    await ackUpload(database,{uid,id:entry.id,expectedRev:entry.rev,record:decision.record,version});
    stats.uploaded++;
   }catch(error){
    const reason=String(error.message||error);
    if(copying&&entry.coverOnly)failures.set(entry.id,{rev:entry.rev,reason,coverOnly:true,seq:++state.seq});
    else stats.conflicts.push({id:entry.id,reason});
   }
   onProgress({stage:'upload',...stats});
  }
  const attempted=new Map(entries.map(x=>[x.id,x.rev]));
  for(const x of stats.conflicts)if(attempted.has(x.id))
   failures.set(x.id,{rev:attempted.get(x.id),reason:x.reason,seq:++state.seq});
  const pending=(await txRows(database,'sync_outbox')).filter(x=>x.uid===uid);
  const remaining=new Map(pending.map(x=>[x.id,x.rev]));
  for(const [id,f] of failures)if(!remaining.has(id)||remaining.get(id)!==f.rev)failures.delete(id);
  stats.pending=pending.length;
  stats.coverPending=pending.filter(x=>x.coverOnly&&!stats.conflicts.some(c=>c.id===x.id)).length;
  stats.dataPending=pending.length-stats.coverPending;
  stats.unattempted=pending.filter(x=>!failures.has(x.id)).length;
  stats.retryablePending=[...failures.values()].filter(f=>f.coverOnly||retryableReason(f.reason)).length;
  const reported=new Map(stats.conflicts.map(x=>[x.id,x]));
  for(const [id,f] of failures)if(!f.coverOnly)reported.set(id,{id,reason:f.reason});
  stats.conflicts=[...reported.values()];
  return stats;
 }
 async function pull({database,dbName,uid,cfg,fetcher=fetch,coverTransport,onProgress=()=>{},enableTombstones=false}){
  validateIdentity({database,dbName,uid});
  const session=await freshSession(uid);
  await engine().verifySession({session,cfg,fetcher});
  const remote=await engine().scan({session,cfg,fetcher,onProgress});
  // An unexpectedly filtered cloud response must not erase or acknowledge
  // any portion of the owner's archived collection.
  if(uid===OWNER)assert((enableTombstones?remote.length:remote.filter(x=>!x.deleted).length)>=16523,'El catálogo central no supera el recuento de seguridad');
  const local=await txRows(database,'comics');
  const baselines=await txRows(database,'sync_baseline');
  const queued=await txRows(database,'sync_outbox');
  const localById=new Map(local.map(x=>[String(x.id),x]));
  const baseById=new Map(baselines.filter(x=>x.uid===uid).map(x=>[String(x.id),x]));
  const dirty=new Set(queued.filter(x=>x.uid===uid).map(x=>String(x.id)));
  const updates=[],conflicts=[],recoveredCoverKeys=new Set();
  // Commit safe data changes before processing ANY unrelated image.
  // An unchanged private reference is not a new cover; verify/recover its
  // binary in the second pass without holding up classification or removals.
  const early=new Set(),skipped=[];
  const earlyData=[];
  for(const r of remote){
   if(r.deleted)continue;
   const id=String(r.record.id),original=localById.get(id);
   const decision=decidePull({local:original,remote:r,baseline:baseById.get(id),pending:dirty.has(id)});
   if(decision.action!=='download')continue;
   if(r.record.coverKey&&(!original||!sameCoverFields(original,r.record)))continue;
   earlyData.push({id,type:'download',original,record:r.record,version:r.version});
   early.add(id);
  }
  let downloaded=0;
  if(earlyData.length){
   await engine().verifySession({session,cfg,fetcher});
   for(let i=0;i<earlyData.length;i+=200)
    downloaded+=await commitLocal(database,{updates:earlyData.slice(i,i+200),uid,skipped});
   if(downloaded)root.dispatchEvent?.(new CustomEvent('mc-catalog-cloud-merged',{detail:{added:downloaded}}));
  }
  for(const r of remote){
   const id=String(r.record.id);
   if(early.has(id)&&!r.record.coverKey)continue;
   const original=localById.get(id);
   if(r.deleted){
    if(!enableTombstones){conflicts.push({id,reason:'baja-central-pendiente-de-revision'});continue}
    const plan=planRemoteDelete({local:original,remote:r,baseline:baseById.get(id),pending:dirty.has(id),uid});
    if(plan.action==='conflict')conflicts.push({id,reason:plan.reason});
    else if(plan.action!=='defer')updates.push({id,type:plan.action,original,record:plan.record,version:plan.version});
    continue;
   }
   const decision=decidePull({local:original,remote:r,baseline:baseById.get(id),pending:dirty.has(id)});
   if(decision.action==='conflict'){conflicts.push({id,reason:decision.reason});continue}
   if(decision.action==='defer')continue;
   if((decision.action==='download'||decision.action==='ack')&&decision.record.coverKey){
    if(typeof coverTransport?.download!=='function'){
     conflicts.push({id,reason:'portada-privada-no-verificada'});continue
    }
    try{
     const prior=baseById.get(id);
     const cacheEligible=prior?.record&&sameCoverFields(prior.record,decision.record)&&
       /^[a-f0-9]{64}$/.test(String(decision.record.coverSha256||''))&&decision.record.coverSyncPending!==true;
     const cached=cacheEligible&&typeof coverTransport.verifyCached==='function'
       ?await coverTransport.verifyCached({record:decision.record,uid,session,cfg}):null;
     const proof=cached?.verified&&cached.sha256===decision.record.coverSha256
       ?cached:await coverTransport.download({record:decision.record,uid,session,cfg,fetcher});
     assert(proof?.verified&&/^[a-f0-9]{64}$/.test(String(proof.sha256||'')),
      'La portada descargada no tiene verificación SHA-256');
     if(proof.downloaded===true)recoveredCoverKeys.add(decision.record.coverKey);
    }catch(e){conflicts.push({id,reason:'portada-no-recuperada: '+String(e.message||e)});continue}
   }
   if(early.has(id))continue; // metadata already committed; image recovery is independent
   const confirmed=baseById.get(id);
   // No need to rewrite thousands of identical, previously confirmed baselines.
   if(decision.action==='ack'&&confirmed?.version===decision.version&&json(confirmed.record)===json(decision.record))continue;
   updates.push({id,type:decision.action,original,record:decision.record,version:decision.version});
  }
  await engine().verifySession({session,cfg,fetcher});
  // Commit in bounded transactions. No local records are overwritten if the
  // outbox changed while the authenticated remote snapshot was being read.
  for(let i=0;i<updates.length;i+=200){
   downloaded+=await commitLocal(database,{updates:updates.slice(i,i+200),uid,skipped});
   onProgress({stage:'download',processed:Math.min(i+200,updates.length),total:updates.length,downloaded});
  }
  return {cloud:remote.length,downloaded,conflicts:conflicts.concat(skipped),unchanged:updates.length+earlyData.length-downloaded-skipped.length,recoveredCoverKeys:[...recoveredCoverKeys],retryablePending:conflicts.filter(x=>retryableReason(x.reason)).length+skipped.length};
 }
 // A global in-flight promise must never be shared across accounts or databases.
 // Reject concurrent cross-account runs rather than returning another user's result.
 let running=null,runningUid=null,runningDatabase=null;
 async function syncNow(options){
  const uid=options?.uid;
  assert(typeof uid==='string'&&uid,'La sincronización requiere una cuenta autenticada');
  if(running){
   assert(runningUid===uid&&runningDatabase===options?.database,
    'Cambio de cuenta o base local durante una sincronización; operación bloqueada');
   return running;
  }
  runningUid=uid;
  runningDatabase=options?.database;
  running=(async()=>{
   // Establish remote versions first. Existing account caches created before
   // V4 have no acknowledged baseline: uploading first would classify every
   // legitimate edit as a conflict. Pending local edits remain protected.
   // Explicit modern save intents retain authenticated lookup and CAS.
   // Send them before an unrelated full catalogue scan or image recovery.
   validateIdentity(options);
   const queued=(await txRows(options.database,'sync_outbox')).filter(x=>x.uid===uid);
   if(queued.some(x=>x.desiredRecord&&['save','import'].includes(x.op??'save'))){
    const sent=await uploadQueued(options);
    const received=await pull(options);
    return {sent,received};
   }
   const received=await pull(options);
   const sent=await uploadQueued(options);
   return {sent,received};
  })();
  try{return await running}finally{running=null;runningUid=null;runningDatabase=null}
 }
 const api={decidePull,decidePush,decideQueuedPush,planDelete,planRemoteDelete,lookup,txRows,txOne,commitLocal,ackUpload,stagePreparedCover,uploadQueued,pull,syncNow};
 root.MCAutoSyncV4=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);

