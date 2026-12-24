'use strict';
/* v40: portadas local-first. Completar = pegar localmente; sincronizar = segunda capa cifrada por lotes. */
(function(){
  if(!window.CoverVault)return;

  /* app24 usaba hasCredentials para exigir GitHub incluso al guardar localmente. Desde v40 la copia local no lo necesita. */
  window.CoverVault.hasSyncCredentials=()=>!!(window.CoverVault.passReady?.()&&window.CoverVault.tokenReady?.());
  window.CoverVault.hasCredentials=()=>true;

  const baseRun=window.AutoCover?.runSelected;
  if(typeof baseRun==='function'){
    window.AutoCover.runSelected=async function(...args){
      if(window.__mcCoverBatchRunning)return baseRun(...args);
      window.__mcCoverBatchRunning=true;
      try{return await baseRun(...args)}
      finally{
        window.__mcCoverBatchRunning=false;
        setTimeout(()=>window.CloudSync?.schedule?.(),250);
      }
    };
  }

  window.mcSyncPendingCovers=async function(){
    if(!window.CoverVault.hasSyncCredentials()){
      toast('No se pueden actualizar las portadas ahora. Vuelve a intentarlo más tarde.');
      window.CloudSync?.show?.();return;
    }
    const btn=document.querySelector('[data-cover-sync-pending]');if(btn)btn.disabled=true;
    try{
      const r=await window.CoverVault.syncPending(30,p=>{if(btn)btn.textContent=`Sincronizando ${p.done+p.errors}/${p.total} · errores ${p.errors}`});
      toast(`Sincronización de portadas: ${r.done} guardadas${r.errors?` · ${r.errors} incidencias`:''}${r.remaining?` · ${r.remaining} pendientes`:''}`);
    }catch(e){toast('No se han podido actualizar las portadas.')}
    finally{try{await window.renderCovers?.()}catch{}}
  };

  window.addEventListener('load',()=>window.CoverVault.ensurePersistent?.());
})();
