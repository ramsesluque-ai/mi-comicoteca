'use strict';
/* v66: Aceptar una coincidencia verificada no depende de que el navegador pueda hacer fetch de la imagen. */
(function(){
  const covered=x=>!!(x.coverKey||x.coverUrl||x.cover_url||x.coverSourceUrl||x.coverSha256);
  const coverUrl=c=>String(c?.data?.coverUrl||(Array.isArray(c?.data?.coverUrls)?c.data.coverUrls[0]:'')||'').trim();

  async function keepRemote(record,candidate){
    const u=coverUrl(candidate);if(!record?.id||!u)return record;
    const current=await getStore('comics',record.id)||record;
    if(covered(current))return current;
    const next={...current,coverUrl:u,coverSourceUrl:u,coverUrls:Array.isArray(candidate?.data?.coverUrls)?candidate.data.coverUrls:[u],coverRemotePending:true};
    await putStore('comics',next);return next;
  }

  if(typeof window.mcAcceptUnified==='function'){
    window.mcAcceptUnified=async function(){
      const c=MCSearch?.ficha?.[MCSearch.selectedFicha];if(!c)return toast('Selecciona un resultado');
      busy(true,'Guardando datos y portada…');
      try{
        await mcSEApplyFields(c.data||{});
        const r=await mcPersistFormForCover(c.data);
        let local=false;
        try{if(!covered(r)&&window.CoverVault?.attach&&coverUrl(c)){await mcSEAttachCover(r,c);local=true}}catch(e){console.warn('Portada remota conservada; copia local pendiente',e)}
        if(!local&&!covered(r)&&coverUrl(c))await keepRemote(r,c);
        try{window.CloudSync?.schedule?.()}catch{}
        toast(covered(r)||!coverUrl(c)?'Datos guardados sin cambiar la portada':local?'Guardado en este dispositivo. Pendiente de sincronización.':'Ficha guardada en este dispositivo. Copia de portada pendiente.');
        await editComic(r.id);
      }catch(e){console.error(e);toast('No se pudo completar la ficha: '+(e?.message||e))}
      finally{busy(false)}
    };
  }

  if(typeof window.mcAcceptSeriesQuick==='function'){
    window.mcAcceptSeriesQuick=async function(){
      const c=MCSearch?.quickId?MCSearch.quick[MCSearch.selectedQuick]:window.mcSeriesQuickCandidates?.[window.mcSeriesQuickSelected],id=MCSearch?.quickId||mcSeriesQuickId;
      if(!c||!id)return toast('Selecciona un resultado');
      const x=await getStore('comics',id);if(!x)return toast('No se encontró la ficha');
      const y=cleanComic(mcFillBibliography(x,c.data||{}).next);
      await putStore('comics',y);
      let local=false;
      try{if(!covered(x)&&coverUrl(c)&&CoverVault?.attach){await CoverVault.attach(y,coverUrl(c));local=true}}catch(e){console.warn('Portada remota conservada; copia local pendiente',e)}
      if(!local&&!covered(x)&&coverUrl(c))await keepRemote(y,c);
      const enc=MCSearch?.quickEncoded||mcSeriesReturnEncoded,scroll=MCSearch?.quickScroll||mcSeriesScrollTop;
      try{mcCancelSeriesQuick()}catch{}
      toast(!coverUrl(c)||covered(x)||local?'Guardado en este dispositivo. Pendiente de sincronización.':'Ficha guardada en este dispositivo. Copia de portada pendiente.');
      await openSeries(enc);const b=$('#modal .modalbody');if(b)b.scrollTop=scroll;
    };
  }
})();
