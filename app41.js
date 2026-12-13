'use strict';
/* v57: portada propia en toda la UI + importación de portada desde archivo local en la ficha. */
(function(){
  if(typeof img==='function'){
    const baseImg=img;
    img=function(r,cls='cover'){
      const key=String(r?.coverKey||'').trim();
      if(key){
        const src=String(r?.coverSourceUrl||'').trim();
        return `<div class="${cls} mc-cover-slot coverph" data-cover-key="${esc(key)}" data-cover-source="${esc(src)}">Cargando portada…</div>`;
      }
      return baseImg(r,cls);
    };
    window.img=img;
  }

  /* app4 reconstruía la ficha desde los campos visibles y podía borrar coverKey y metadatos técnicos. */
  if(typeof window.saveComic==='function'&&typeof getStore==='function'&&typeof putStore==='function'){
    const baseSave=window.saveComic;
    window.saveComic=saveComic=async function(id,mode='close'){
      const before=id?await getStore('comics',id):null;
      const typedCover=String(document.getElementById('m_coverUrl')?.value||'').trim();
      const saved=await baseSave(id,mode);
      if(saved!==true)return saved;
      if(!before)return saved;
      const after=await getStore('comics',id);if(!after)return;
      const next={...after,
        sourceId:before.sourceId||after.sourceId||'',
        barcode:before.barcode||after.barcode||'',
        masterReconciledId:before.masterReconciledId||after.masterReconciledId||'',
        masterReconciledAt:before.masterReconciledAt||after.masterReconciledAt||'',
        masterReconciledFingerprint:before.masterReconciledFingerprint||after.masterReconciledFingerprint||''
      };
      if(!typedCover&&before.coverKey){
        Object.assign(next,{
          coverKey:before.coverKey,
          coverUrl:'',
          coverUrls:Array.isArray(before.coverUrls)?before.coverUrls:[],
          coverSourceUrl:before.coverSourceUrl||'',
          coverSyncPending:before.coverSyncPending===true,
          coverSyncedAt:before.coverSyncedAt||'',
          coverRejectedSourceUrl:before.coverRejectedSourceUrl||'',
          coverRejectedAt:before.coverRejectedAt||''
        });
      }
      // Base save already preserves the original fields. Avoid a second queued
      // write for the pilot, which can race the acknowledged cloud revision.
      if(typeof MC_ACCOUNT_ID==='string'&&MC_ACCOUNT_ID==='f7847aa2-1243-4d04-87a8-18b41e2a1aa6'&&window.MCAutoSyncRuntimeV4?.enabled===true)return saved;
      await putStore('comics',next);
      try{window.CloudSync?.schedule?.()}catch{}
      // El controlador base ya gestiona la navegación según mode.
      // En stay y copy, volver a renderizar aquí expulsaba al usuario de la ficha.
      return saved;
    };
  }

  async function importLocalCover(input){
    const file=input?.files?.[0];
    if(!file)return;
    input.value='';
    if(!String(file.type||'').startsWith('image/'))return window.toast?.('Selecciona un archivo de imagen');
    if(!window.CoverVault?.attachFile)return window.toast?.('La bóveda de portadas no está disponible');
    try{
      window.busy?.(true,'Guardando portada del ordenador…');
      let record=null;
      if(typeof window.mcPersistFormForCover==='function')record=await window.mcPersistFormForCover();
      if(!record?.id){
        const save=document.querySelector('#modal .modalfoot button[onclick*="saveComic"]');
        const m=String(save?.getAttribute('onclick')||'').match(/saveComic\(['\"]([^'\"]+)['\"]\)/);
        const id=m?.[1]||'';
        record=id&&typeof getStore==='function'?await getStore('comics',id):null;
      }
      if(!record?.id)throw Error('No se pudo identificar la ficha abierta');
      await window.CoverVault.attachFile(record,file,{sync:false});
      try{window.CloudSync?.schedule?.()}catch{}
      window.toast?.('Portada guardada en este dispositivo. Pendiente de sincronización.');
      await window.editComic?.(record.id);
    }catch(e){
      console.error(e);
      window.toast?.('No se pudo importar la portada: '+(e?.message||e));
    }finally{
      window.busy?.(false);
    }
  }
  window.mcImportLocalCover=importLocalCover;

  let statusRead=0;
  async function showSyncStatus(){
    const node=document.querySelector('#modal [data-cover-status]');
    if(!node||typeof db==='undefined'||!db||typeof MC_ACCOUNT_ID!=='string'||typeof DBN!=='string')return;
    const uid=MC_ACCOUNT_ID,database=db,api=window.MCAutoSyncV4;
    if(!api||!uid||DBN!=='comicteca-user-'+uid)return;
    const save=document.querySelector('#modal button[onclick*="saveComic("]');
    const id=save?.getAttribute('onclick')?.match(/saveComic\(['"]([^'"]+)/)?.[1];
    if(!id)return;
    const request=++statusRead;
    try{
      const [live,queued,base]=await Promise.all(['comics','sync_outbox','sync_baseline'].map(k=>api.txOne(database,k,id)));
      if(!node.isConnected||request!==statusRead||uid!==MC_ACCOUNT_ID||database!==db||!live)return;
      const same=(x,y)=>x&&y&&window.MCSyncV3Core.canonical(x)===window.MCSyncV3Core.canonical(y);
      let label='Sin confirmación de la nube';
      if(queued?.uid===uid){
        label=queued.coverOnly&&base?.uid===uid&&same(base.record,queued.preEditRecord)&&same(live,queued.desiredRecord)?
          'Datos confirmados en la nube · copia de portada pendiente':'Guardado en este dispositivo · sincronización pendiente';
      }else if(!queued&&base?.uid===uid&&!base.deleted&&same(live,base.record)){
        label=live.coverKey?'Ficha en la nube · referencia privada':live.coverUrl?'Ficha y enlace en la nube · sin copia privada':'Ficha en la nube · sin portada';
      }
      if(node.textContent!==label)node.textContent=label;
    }catch{if(request===statusRead)node.textContent='No se pudo comprobar el guardado'}
  }
  window.addEventListener('mc-local-comic-saved',showSyncStatus);
  window.addEventListener('mc-sync-v4-status',showSyncStatus);
  function enhanceCoverImport(){
    const modal=document.getElementById('modal');
    if(!modal||modal.classList.contains('hidden'))return;
    const toolbar=modal.querySelector('.modalbody .formgrid .span4.toolbar');
    if(!toolbar||toolbar.querySelector('[data-local-cover-import]'))return;
    const box=document.createElement('div');
    box.setAttribute('data-local-cover-import','');
    box.style.cssText='display:flex;flex-wrap:wrap;gap:8px;align-items:center;width:100%;margin-top:8px';
    box.innerHTML=`<input id="mcLocalCoverFile" type="file" accept="image/*" hidden onchange="mcImportLocalCover(this)"><button type="button" class="btn mc-local-cover-btn" onclick="document.getElementById('mcLocalCoverFile')?.click()">📁 Importar portada</button>`;
    const status=document.createElement('span');
    status.setAttribute('data-cover-status','');
    status.setAttribute('role','status');
    box.appendChild(status);
    const actions=toolbar.querySelector('.ficha-top-actions');
    if(actions)actions.appendChild(box);else toolbar.appendChild(box);
    showSyncStatus();
  }

  /* Compras también debe considerar una portada propia aunque coverUrl esté vacío. */
  if(typeof window.purchasesView==='function'){
    const basePurchases=window.purchasesView;
    window.purchasesView=async function(){return await basePurchases()};
  }

  const kick=()=>setTimeout(()=>{window.CoverVault?.hydrate?.();enhanceCoverImport()},0);
  if(typeof window.renderCat==='function'){
    const b=window.renderCat;window.renderCat=renderCat=async function(...a){const r=await b.apply(this,a);kick();return r};
  }
  if(typeof window.editComic==='function'){
    const b=window.editComic;window.editComic=editComic=async function(...a){const r=await b.apply(this,a);kick();return r};
  }
  const modal=document.getElementById('modal');
  if(modal)new MutationObserver(kick).observe(modal,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  window.addEventListener('load',kick);
})();