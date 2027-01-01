'use strict';
/* Bóveda propia de portadas v3: copia local primero; recuperación por fuente; sincronización cifrada separada. */
(function(){
 const OWNER='ramsesluque-ai',REPO='mi-comicoteca',BRANCH='sync-data',CACHE='mi-comicoteca-cover-vault-v1';
 const CLOUD_OWNER='0bcbe06d-263d-4ac1-a516-355d27d417f1';
 // Keep new user covers in distinct CacheStorage namespaces. Legacy data is
 // read-only and recovered only for the original account after an ownership check.
 const userCache=()=>typeof MC_ACCOUNT_ID==='string'&&MC_ACCOUNT_ID?'mi-comicoteca-cover-user-'+MC_ACCOUNT_ID:'mi-comicoteca-cover-guest-v1';
 const PASS_KEY='mc_sync_pass_v1',TOKEN_KEY='mc_github_token_v1',HISTORY_KEY='mc_cover_write_history_v2';
 const MAX_HOUR=400,MIN_GAP_MS=1250;
 const enc=new TextEncoder();
 const safe=s=>String(s||'cover').replace(/[^a-zA-Z0-9_.-]/g,'_');
 const b64=u=>{let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(s)};
 const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const pass=()=>sessionStorage.getItem(PASS_KEY)||localStorage.getItem(PASS_KEY)||'';
 const token=()=>localStorage.getItem(TOKEN_KEY)||'';
 const cacheUrl=k=>'https://mi-comicoteca.local/cover/'+encodeURIComponent(safe(k));
 const rawUrl=k=>`https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/covers/${safe(k)}.enc.json`;
 const apiUrl=k=>`https://api.github.com/repos/${OWNER}/${REPO}/contents/covers/${safe(k)}.enc.json`;
 let objectUrls=new Map(),inflight=new Map(),lastUploadAt=0,persistAsked=false;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 async function ensurePersistent(){if(persistAsked)return;persistAsked=true;try{if(navigator.storage?.persisted&&await navigator.storage.persisted())return;if(navigator.storage?.persist)await navigator.storage.persist()}catch{}}
 async function storageInfo(){try{const e=await navigator.storage?.estimate?.();return{usage:Number(e?.usage||0),quota:Number(e?.quota||0),persisted:!!(await navigator.storage?.persisted?.())}}catch{return{usage:0,quota:0,persisted:false}}}
 async function derive(p,salt,it=180000){const base=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:it,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
 async function encryptBlob(blob){const p=pass();if(!p)throw Error('Introduce primero la clave de sincronización');const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await derive(p,salt),plain=new Uint8Array(await blob.arrayBuffer()),ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain));return{v:1,alg:'AES-GCM',kdf:'PBKDF2-SHA256',iterations:180000,mime:blob.type||'image/webp',size:blob.size,salt:b64(salt),iv:b64(iv),ciphertext:b64(ct)}}
 async function decryptBlob(e){const p=pass();if(!p)throw Error('Falta la clave de sincronización');const key=await derive(p,unb64(e.salt),e.iterations||180000),plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(e.iv)},key,unb64(e.ciphertext));return new Blob([plain],{type:e.mime||'image/webp'})}
 async function compress(blob){const bmp=await createImageBitmap(blob),maxW=480,maxH=720,scale=Math.min(1,maxW/bmp.width,maxH/bmp.height),w=Math.max(1,Math.round(bmp.width*scale)),h=Math.max(1,Math.round(bmp.height*scale)),c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(bmp,0,0,w,h);bmp.close?.();const out=await new Promise(res=>c.toBlob(b=>res(b),'image/webp',.78));if(out)return out;return new Promise(res=>c.toBlob(b=>res(b),'image/jpeg',.8))}
 async function fetchAndCompress(url){let b;try{const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error('No se pudo descargar la portada ('+r.status+')');b=await r.blob()}catch(e){b=typeof mcPublicCoverBlob==='function'?await mcPublicCoverBlob(url):null;if(!b)throw e}if(!String(b.type).startsWith('image/'))throw Error('La dirección no devolvió una imagen');return compress(b)}
 async function cachePut(k,blob){await ensurePersistent();const c=await caches.open(userCache());await c.put(cacheUrl(k),new Response(blob,{headers:{'Content-Type':blob.type||'image/webp'}}));const id=userCache()+':'+k;if(objectUrls.has(id)){URL.revokeObjectURL(objectUrls.get(id));objectUrls.delete(id)}}
 async function cacheGet(k){
  const c=await caches.open(userCache()),r=await c.match(cacheUrl(k));
  if(r)return r.blob();
  if(typeof MC_ACCOUNT_ID==='string'&&MC_ACCOUNT_ID===CLOUD_OWNER&&typeof getStore==='function'){
   // Confirm the original owner really has this comic before accessing legacy.
   const comic=await getStore('comics',k).catch(()=>null);
   if(comic?.id===k&&comic.coverKey===k){
    const old=await caches.open(CACHE),legacy=await old.match(cacheUrl(k));
    if(legacy){const blob=await legacy.blob();await cachePut(k,blob);return blob}
   }
  }
  return null;
 }
 async function fileSha(k){const t=token();if(!t)return null;const r=await fetch(apiUrl(k)+'?ref='+encodeURIComponent(BRANCH),{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+t,'X-GitHub-Api-Version':'2022-11-28'},cache:'no-store'});if(r.status===404)return null;if(!r.ok)throw Error('No se pudo comprobar la portada central ('+r.status+')');return (await r.json()).sha||null}
 function history(){const now=Date.now();let a=[];try{a=JSON.parse(localStorage.getItem(HISTORY_KEY)||'[]')}catch{}a=(Array.isArray(a)?a:[]).map(Number).filter(t=>Number.isFinite(t)&&now-t<3600000);localStorage.setItem(HISTORY_KEY,JSON.stringify(a));return a}
 function markWrite(){const a=history();a.push(Date.now());localStorage.setItem(HISTORY_KEY,JSON.stringify(a))}
 async function upload(k,blob){const t=token();if(!t)throw Error('Falta la credencial GitHub de escritura');if(!pass())throw Error('Falta la clave de sincronización');const h=history();if(h.length>=MAX_HOUR)throw Error(`Límite de seguridad: ${h.length} portadas sincronizadas en la última hora`);const gap=Date.now()-lastUploadAt;if(lastUploadAt&&gap<MIN_GAP_MS)await sleep(MIN_GAP_MS-gap);const env=await encryptBlob(blob),sha=await fileSha(k),body={message:'Guarda portada '+k,content:b64(enc.encode(JSON.stringify(env))),branch:BRANCH};if(sha)body.sha=sha;const r=await fetch(apiUrl(k),{method:'PUT',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+t,'X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok){let m='';try{m=(await r.json()).message}catch{}throw Error('No se pudo sincronizar la portada ('+r.status+'): '+m)}lastUploadAt=Date.now();markWrite();return true}
 async function remoteBlob(k){const r=await fetch(rawUrl(k)+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw Error('Portada central no disponible');return decryptBlob(await r.json())}
 // Limit parallel reads when opening a whole series on a new device.
 const waiting=[];
 let active=0;
 function sessionFor(uid){
  for(const name of ['localStorage','sessionStorage']){
   try{
    const session=JSON.parse(window[name].getItem('mc_supabase_session_v1'));
    if(session?.user?.id===uid&&session.access_token)return session;
   }catch{}
  }
  return null;
 }
 async function privateImage(key,uid,hash){
  if(active>=4)await new Promise(resolve=>waiting.push(resolve));
  else active++;
  try{
   for(let attempt=0;attempt<2;attempt++){
    if(attempt)await sleep(900);
    const session=sessionFor(uid),cfg=window.MI_COMICOTECA_CLOUD,api=window.MCAutoCoversV4;
    if(!session||!api||!cfg?.publishableKey||!/^https:\/\/[^/?#]+\/?$/.test(cfg.url)||DBN!=='comicteca-user-'+uid)continue;
    let blob;
    try{
     blob=await api.getRemote({uid,key,session,cfg,fetcher:(url,opts)=>fetch(url,{...opts,signal:AbortSignal.timeout(15000)})});
    }catch{continue}
    if(!blob)continue;
    const proof=await api.integrity(blob);
    if(proof.sha256!==hash||!sessionFor(uid)||MC_ACCOUNT_ID!==uid)break;
    try{await api.putCache(uid,key,blob)}catch{/* The verified image can still be displayed without disk space. */}
    return blob;
   }
   throw Error('No se pudo recuperar la portada de tu cuenta');
  }finally{
   const next=waiting.shift();
   if(next)next();else active--;
  }
 }
 async function objectUrl(k,sourceUrl=''){
   const scope=userCache(),id=scope+':'+k;
   if(objectUrls.has(id))return objectUrls.get(id);
   if(inflight.has(id))return inflight.get(id);
   const p=(async()=>{
     const hash=/^[a-zA-Z0-9_.-]{1,110}-([a-f0-9]{64})$/.exec(k)?.[1];
     const uid=typeof MC_ACCOUNT_ID==='string'&&MC_ACCOUNT_ID;
     let b=await cacheGet(k).catch(()=>null);
     if(!b&&hash&&uid){
       b=await privateImage(k,uid,hash);
     }else if(!b){
       const src=String(sourceUrl||'').trim();
       if(/^https?:\/\//i.test(src)){
         try{b=await fetchAndCompress(src);await cachePut(k,b)}catch(e){console.warn('Recuperación desde fuente de portada',k,e)}
       }
       if(!b){b=await remoteBlob(k);await cachePut(k,b)}
     }
     if(scope!==userCache())throw Error('Cambio de cuenta');
     const u=URL.createObjectURL(b);objectUrls.set(id,u);return u;
   })().finally(()=>inflight.delete(id));
   inflight.set(id,p);return p;
 }
 async function markLocal(comic,blob,sourceUrl,beforeSave){
  // Assign immutable local keys even while pilot authorization is pending.
  // Local hashing does not grant cloud write permission.
  const privateAccount=typeof MC_ACCOUNT_ID==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(MC_ACCOUNT_ID);
  let key=comic.id,sha='';
  if(privateAccount){
   sha=await window.MCSyncV2CoverIntegrity.sha256(blob);
   if(!/^[a-f0-9]{64}$/.test(sha))throw Error('Huella de portada no válida');
   key=String(comic.id).replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,110)+'-'+sha;
  }
  await cachePut(key,blob);
  if(beforeSave)comic=await beforeSave();
  const updated={...comic,coverKey:key,coverSourceUrl:sourceUrl,coverUrl:'',coverSyncPending:true,coverRejectedSourceUrl:'',coverRejectedAt:''};
  // A replacement cover must never inherit the preceding image's checksum or ACK.
  updated.coverSha256=sha;updated.coverSyncedAt='';
  await putStore('comics',updated);return updated
 }
 async function syncOne(comic){if(!comic?.id||!comic.coverKey)throw Error('Ficha sin portada local');let blob=await cacheGet(comic.coverKey);if(!blob&&/^https?:\/\//i.test(String(comic.coverSourceUrl||''))){blob=await fetchAndCompress(comic.coverSourceUrl);await cachePut(comic.coverKey,blob)}if(!blob)throw Error('La copia local de la portada no está disponible');await upload(comic.coverKey,blob);const updated={...comic,coverSyncPending:false,coverSyncedAt:new Date().toISOString()};await putStore('comics',updated);return updated}
 async function attach(comic,sourceUrl,opts={}){if(!comic?.id)throw Error('Ficha no válida');const blob=await fetchAndCompress(sourceUrl);let updated=await markLocal(comic,blob,sourceUrl,opts.beforeSave);if(opts.sync===true&&pass()&&token()){try{updated=await syncOne(updated)}catch(e){console.warn('Portada guardada localmente; sincronización pendiente:',e)}}return updated}
 async function attachFile(comic,file,opts={}){if(!comic?.id)throw Error('Ficha no válida');const blob=await compress(file);let updated=await markLocal(comic,blob,'archivo local');if(opts.sync===true&&pass()&&token()){try{updated=await syncOne(updated)}catch(e){console.warn('Portada guardada localmente; sincronización pendiente:',e)}}return updated}
 async function syncPending(limit=30,onProgress){if(!pass()||!token())throw Error('Carga la clave y la credencial GitHub en Sincronizar');const rows=(await allStore('comics')).filter(x=>x.coverKey&&x.coverSyncPending===true),batch=rows.slice(0,Math.max(1,Math.min(Number(limit)||30,60)));let done=0,errors=0;const prev=!!window.__mcCoverBatchRunning;window.__mcCoverBatchRunning=true;try{for(const x of batch){try{await syncOne(x);done++}catch(e){console.warn('Sync cover',x.id,e);errors++;if(String(e?.message||e).includes('Límite de seguridad'))break}onProgress?.({done,errors,total:batch.length,remaining:Math.max(0,rows.length-done-errors)})}}finally{window.__mcCoverBatchRunning=prev;setTimeout(()=>window.CloudSync?.schedule?.(),250)}return{done,errors,total:batch.length,remaining:Math.max(0,rows.length-done-errors)}}
 async function pendingCount(){return(await allStore('comics')).filter(x=>x.coverKey&&x.coverSyncPending===true).length}
 // A missing private original is not a request to replace it. Show a separate public fallback only.
 async function displayAlternative(el,k,scope){
  if(typeof getStore!=='function'||!el.isConnected||scope!==userCache())return false;
  try{
   const row=await getStore('comics',k);
   if(!row||row.coverKey!==k||scope!==userCache()||!el.isConnected)return false;
   let url=typeof mcTebeoMatch==='function'?mcTebeoMatch(row)?.coverUrl:'';
   if(!url&&typeof window.mcSharedCovers==='function'&&window.mcMasterCoverKey){
    const shared=await window.mcSharedCovers(),key=window.mcMasterCoverKey(row);
    if(key&&key.startsWith('issue:'))url=shared?.[key];
   }
   if(!url&&window.mcSpanishSeries?.lookup){
    const found=await window.mcSpanishSeries.lookup(row,{},[]);
    if(found?.confirmed)url=found.candidate?.data?.coverUrl;
   }
   if(!/^https:\/\//i.test(url||'')||row.coverRejectedSourceUrl===url||scope!==userCache()||!el.isConnected)return false;
   const im=document.createElement('img');
   im.className=el.className.split(/\s+/).filter(c=>c!=='mc-cover-slot'&&c!=='coverph').join(' ');
   im.referrerPolicy='no-referrer';im.alt='Portada de referencia';im.title='Portada de referencia · se conserva tu archivo original';
   im.dataset.referenceCover=k;
   im.onload=()=>{if(scope===userCache()&&el.isConnected&&el.dataset.loading==='failed')el.replaceWith(im)};
   im.src=url;return true;
  }catch{return false}
 }
 async function hydrate(root=document){
  if(!root)return;
  const slots=[...root.querySelectorAll('.mc-cover-slot[data-cover-key]:not([data-loading])')];
  for(const el of slots){
   el.dataset.loading='1';
   const scope=userCache(),k=el.dataset.coverKey,src=el.dataset.coverSource||'';
   objectUrl(k,src).then(u=>{
    if(!el.isConnected)return;
    const im=document.createElement('img');
    im.className=el.className.replace(/\\bmc-cover-slot\\b/g,'').replace(/\\bcoverph\\b/g,'').trim();
    im.alt='Portada';im.loading='lazy';im.decoding='async';
    im.onerror=async()=>{
     if(!im.isConnected)return;
     const id=userCache()+':'+k;
     if(objectUrls.get(id)===u){
      objectUrls.delete(id);URL.revokeObjectURL(u);
      // Do not discard an unsynced local original. Only evict proven corrupt bytes.
      const hash=/-([a-f0-9]{64})$/.exec(k)?.[1];
      if(hash)try{
       const cache=await caches.open(userCache()),response=await cache.match(cacheUrl(k));
       if(response&&await window.MCSyncV2CoverIntegrity.sha256(await response.blob())!==hash)await cache.delete(cacheUrl(k));
      }catch{}
     }
     if(im.isConnected){const fallback=document.createElement('div');fallback.className='mc-cover-slot coverph';fallback.dataset.coverKey=k;fallback.dataset.coverSource=src;fallback.dataset.loading='failed';fallback.textContent='Reintentar portada';fallback.style.cursor='pointer';fallback.addEventListener('click',e=>{e.stopPropagation();delete fallback.dataset.loading;hydrate(fallback.parentElement)});im.replaceWith(fallback);displayAlternative(fallback,k,scope)}};
    im.src=u;el.replaceWith(im);
   }).catch(e=>{
    if(!el.isConnected)return;
    el.dataset.loading='failed';
    el.textContent='Reintentar portada';
    displayAlternative(el,k,scope);
    el.title=String(e?.message||'Comprueba la clave de sincronización y la disponibilidad de la imagen');
    el.classList.add('coverph');
    el.style.cursor='pointer';
    el.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();delete el.dataset.loading;hydrate(el.parentElement)},{once:true});
   });
  }
 }

 window.addEventListener('online',()=>{
  document.querySelectorAll('.mc-cover-slot[data-loading=failed]').forEach(el=>delete el.dataset.loading);
  hydrate();
 });
 // A downloaded binary may arrive after an identical metadata row was
 // already rendered. Retry just the affected placeholders, not the form.
 window.addEventListener('mc-private-covers-recovered',event=>{
  const keys=new Set(event.detail?.keys||[]);
  document.querySelectorAll('img[data-reference-cover]').forEach(im=>{
   if(!keys.has(im.dataset.referenceCover))return;
   const slot=document.createElement('div');slot.className=im.className+' mc-cover-slot coverph';
   slot.dataset.coverKey=im.dataset.referenceCover;im.replaceWith(slot);
  });
  document.querySelectorAll('.mc-cover-slot[data-cover-key]').forEach(el=>{
   if(keys.has(el.dataset.coverKey))delete el.dataset.loading;
  });
  hydrate();
 });
 const obs=new MutationObserver(()=>hydrate());window.addEventListener('load',()=>{obs.observe(document.body,{subtree:true,childList:true});ensurePersistent();hydrate()});
 window.CoverVault={attach,attachFile,syncOne,syncPending,pendingCount,objectUrl,hydrate,fetchAndCompress,storageInfo,ensurePersistent,hasCredentials:()=>!!(pass()&&token()),passReady:()=>!!pass(),tokenReady:()=>!!token()};
})();
