'use strict';
/* v55: Datos + portada prioriza Tebeosfera ya validada en el Maestro/bridge. */
(function(){
  if(typeof window.mcSESearch!=='function')return;
  const BASE_SEARCH=window.mcSESearch;
  const OWNER='ramsesluque-ai',REPO='mi-comicoteca',BRANCH='bridge-data',TOKEN_KEY='mc_github_token_v1';
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const code=v=>String(v??'').replace(/[^0-9Xx]/g,'').toUpperCase();
  const issue=v=>typeof mcSEIssue==='function'?mcSEIssue(v):String(v??'').trim();
  const slug=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,55)||'sin-dato';
  const b64text=s=>{const u=new TextEncoder().encode(s);let out='';for(let i=0;i<u.length;i+=0x8000)out+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(out)};
  const hasCover=c=>!!String(c?.data?.coverUrl||(Array.isArray(c?.data?.coverUrls)?c.data.coverUrls[0]:'')||'').trim();

  async function dataOnly(x,context={}){
    const [local,master]=await Promise.all([mcSELocalOverlay(x,context).catch(()=>[]),mcSEStaticMaster(x,context).catch(()=>[])]),all=[...local,...master],seen=new Set(),out=[];
    for(const c of all.sort((a,b)=>Number(b.score||0)-Number(a.score||0))){
      if(!mcSEValid(x,c,false))continue;
      const k=mcSECandidateKey(c);if(seen.has(k))continue;seen.add(k);out.push(c);
    }
    return out.slice(0,12);
  }

  function requestId(x,c){
    const d=c?.data||{},pub=x.publisher||d.publisher||'',series=x.catalogHeader||x.series||d.series||'',n=issue(x.issueNr??x.issue??d.issueNr??''),isbn=code(x.isbn||d.isbn||'');
    return ['auto',slug(pub),slug(series),slug(n||'sin-numero'),isbn||'sin-isbn'].join('-').slice(0,170);
  }
  function bridgeRaw(id){return `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/bridge/results/${encodeURIComponent(id)}.json`}

  function exactOverrideFor(p,over){
    if(!p||!over)return null;
    const isbn=code(p.isbn||p.barcode||'');if(isbn&&over[isbn]?.coverUrl)return over[isbn];
    const sid=String(p.sourceId||'').trim().replace(/^gcd_/i,'');if(sid&&over['gcd:'+sid]?.coverUrl)return over['gcd:'+sid];
    const rid=String(p.masterReconciledId||'').trim().replace(/^gcd_/i,'');if(rid&&over['gcd:'+rid]?.coverUrl)return over['gcd:'+rid];
    if(typeof window.mcMasterCompositeCoverKey==='function'){const k=window.mcMasterCompositeCoverKey(p);if(k&&over[k]?.coverUrl)return over[k]}
    if(typeof window.mcMasterCompositeCoverKeyNoVolume==='function'){const k=window.mcMasterCompositeCoverKeyNoVolume(p);if(k&&over[k]?.coverUrl)return over[k]}
    return null;
  }

  async function overlayTebeosfera(x,rows,force=true){
    try{
      if(force&&typeof window.mcRefreshMasterCoverOverlay==='function')await window.mcRefreshMasterCoverOverlay();
      const over=await mcSEOverrides(),probes=[x,...(rows||[]).map(c=>c?.data||{} )];
      for(const p of probes){
        const o=exactOverrideFor(p,over);if(!o?.coverUrl)continue;
        const urls=mcSEMergeCovers(o.coverUrls||[],o.coverUrl||''),d={...p,...o,coverUrl:urls[0]||o.coverUrl,coverUrls:urls};
        const src=/tebeosfera/i.test(String(o.source||''))?'Tebeosfera · Maestro':'Maestro · portada verificada';
        return [mcSECandidate(src,d,55000,urls)];
      }
    }catch(e){console.warn('Overlay Tebeosfera',e)}
    return[];
  }

  async function readBridge(id,x){
    try{
      const r=await fetch(bridgeRaw(id)+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)return[];const j=await r.json(),out=[];
      for(const c of j.candidates||[]){
        const d=c?.data||{},urls=mcSEMergeCovers(d.coverUrls||[],d.coverUrl||'');
        const cc=mcSECandidate('Bridge · '+(c.source||'fuente externa'),{...d,coverUrl:urls[0]||'',coverUrls:urls},Number(c.score||0)+3000,urls);
        if(mcSEValid(x,cc,true))out.push(cc);
      }
      return out.sort((a,b)=>Number(b.score||0)-Number(a.score||0));
    }catch{return[]}
  }
  async function cachedBridge(x,rows){
    const ids=[...new Set([...(rows||[]).map(c=>requestId(x,c)),requestId(x,null)])];
    for(const id of ids){const a=await readBridge(id,x);if(a.length)return a}
    return[];
  }

  async function coverByISBN(isbn){
    const k=code(isbn);if(!k)return'';
    try{
      const key='ISBN:'+k,r=await fetch('https://openlibrary.org/api/books?bibkeys='+encodeURIComponent(key)+'&format=json&jscmd=data',{cache:'no-store'}),j=await r.json(),b=j[key];
      const u=String(b?.cover?.large||b?.cover?.medium||b?.cover?.small||'').replace(/^http:/,'https:');if(u)return u;
    }catch{}
    try{
      const r=await fetch('https://www.googleapis.com/books/v1/volumes?q='+encodeURIComponent('isbn:'+k)+'&maxResults=10',{cache:'no-store'}),j=await r.json();
      for(const it of j.items||[]){
        const v=it.volumeInfo||{},ids=v.industryIdentifiers||[],exact=ids.some(z=>code(z.identifier)===k);if(!exact)continue;
        const u=String(v.imageLinks?.extraLarge||v.imageLinks?.large||v.imageLinks?.medium||v.imageLinks?.small||v.imageLinks?.thumbnail||'').replace(/^http:/,'https:');if(u)return u;
      }
    }catch{}
    return'';
  }
  async function openISBN(x,rows){
    const out=[];
    const probes=[{data:{isbn:x.isbn||'',series:x.catalogHeader||x.series||'',publisher:x.publisher||'',title:x.title||''}},...(rows||[])].slice(0,9);
    for(const c of probes){
      const d=c?.data||{},isbn=code(d.isbn||x.isbn||'');if(!isbn)continue;
      const cover=await coverByISBN(isbn);if(!cover)continue;
      // Do not pre-download or cache images during a per-ficha lookup.
      const cc=mcSECandidate((c.source||'Maestro España')+' · portada por ISBN',{...d,coverUrl:cover,coverUrls:[cover]},Number(c.score||0)+2400,[cover]);
      if(mcSEValid(x,cc,true))out.push(cc);
    }
    return out.sort((a,b)=>Number(b.score||0)-Number(a.score||0));
  }

  async function titleCoverCandidates(x){
    // Deshabilitado: buscar por título/personaje devuelve otras ediciones
    // (p. ej. Batman Bruguera 1979 -> Batman DC 1988).
    // Solo se admiten coincidencias por edición en Maestro/Bridge o ISBN exacto.
    return [];
  }

  async function triggerBridge(x,rows){
    const token=localStorage.getItem(TOKEN_KEY)||'';if(!token)return[];
    const c=(rows||[])[0],d=c?.data||{},id=requestId(x,c),cached=await readBridge(id,x);if(cached.length)return cached;
    const req={requestId:id,cacheKey:id,publisher:x.publisher||d.publisher||'',series:x.catalogHeader||x.series||d.series||'',stage:x.stage||d.stage||'',volume:x.volume||d.volume||'',startYear:String(x.startYear||d.startYear||''),issue:String(x.issueNr??x.issue??d.issueNr??''),isbn:code(x.isbn||d.isbn||''),sourceId:String(x.sourceId||d.sourceId||'').replace(/^gcd_/i,''),requestedAt:new Date().toISOString()};
    const api=`https://api.github.com/repos/${OWNER}/${REPO}/contents/bridge/requests/${encodeURIComponent(id)}.json`,headers={Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'};
    let sha='';try{const g=await fetch(api+'?ref='+encodeURIComponent(BRANCH),{headers,cache:'no-store'});if(g.ok)sha=(await g.json()).sha||''}catch{}
    const body={message:'Busca portada '+id,content:b64text(JSON.stringify(req,null,2)),branch:BRANCH};if(sha)body.sha=sha;
    const put=await fetch(api,{method:'PUT',headers,body:JSON.stringify(body)});if(!put.ok)return[];
    const started=Date.now();
    for(let i=0;i<28;i++){
      await sleep(2200);
      try{
        const r=await fetch(bridgeRaw(id)+'?t='+Date.now(),{cache:'no-store'});if(!r.ok)continue;const j=await r.json(),when=Date.parse(j.generatedAt||0)||0;if(when&&when<started-5000)continue;
        const a=[];for(const c2 of j.candidates||[]){const dd=c2?.data||{},urls=mcSEMergeCovers(dd.coverUrls||[],dd.coverUrl||''),cc=mcSECandidate('Bridge · '+(c2.source||'fuente externa'),{...dd,coverUrl:urls[0]||'',coverUrls:urls},Number(c2.score||0)+3000,urls);if(mcSEValid(x,cc,true))a.push(cc)}
        if(a.length){await window.mcRefreshMasterCoverOverlay?.().catch(()=>{});return a.sort((a,b)=>Number(b.score||0)-Number(a.score||0))}
        if(j.ok)return[];
      }catch{}
    }
    return[];
  }

  window.mcSESearch=async function(x){
    const base=await BASE_SEARCH(x),baseWithCover=(base||[]).filter(hasCover);if(baseWithCover.length)return baseWithCover;
    const rows=await dataOnly(x);if(rows.length)MCSearch.lastDataOnly=Math.max(Number(MCSearch.lastDataOnly||0),rows.length);
    const overlay=await overlayTebeosfera(x,rows,true);if(overlay.length)return overlay;
    const cached=await cachedBridge(x,rows);if(cached.length)return cached.slice(0,10);
    const isbn=await openISBN(x,rows);if(isbn.length)return isbn.slice(0,10);
    // No presentar portadas de otras ediciones por coincidencia de personaje.
    return (base||[]).length?base:rows;
  };

  window.mcLookupEdition=async function(x,{overlay=null,active=()=>true,menu=false,batch=false,context={}}={}){
      const sourceErrors=[];
      const privateRows=batch||typeof mcRecoveryPrivate!=='function'?Promise.resolve([]):mcRecoveryPrivate(x,sourceErrors);
      const spanish=window.mcSpanishSeries?.lookup(x,context,sourceErrors);
      const zero=issue(x.issueNr??x.issue)==='0';
      let base=await BASE_SEARCH(x,true,context),list=(base||[]).filter(hasCover),rows=[];
      if(zero&&!base.length&&!overlay?.data){
        base=await mcUnnumberedCandidates(x,context);
        list=base;
      }
      if(!active())return;
      // Preserve competing editions even if only one of them has a cover.
      if(base.length>1)list=base;
      if(overlay?.data){
        const same=base.find(c=>c.data.gcdId&&c.data.gcdId===overlay.data.gcdId)||
          (base.length===1&&(!base[0].data.gcdId||!overlay.data.gcdId)&&mcSameBook(base[0].data,overlay.data)?base[0]:null);
        if(same)overlay.data=mcJoinEdition(overlay.data,same.data);
        list=[overlay,...base.filter(c=>c!==same)];
      }
      if(!list.length)rows=base.length?base:await dataOnly(x,context);
      if(!rows.length&&base?.length)rows=base;
      if(!menu&&rows.length)MCSearch.lastDataOnly=rows.length;
      if(!list.length){
        // Share one fresh overlay across the selection, without submitting
        // a separate GitHub bridge write for each comic.
        if(batch&&typeof window.mcRefreshMasterCoverOverlay==='function'){
          await (context.overlayRefresh ||= Promise.resolve().then(()=>window.mcRefreshMasterCoverOverlay()).catch(()=>null));
        }
        list=await overlayTebeosfera(x,rows,!batch);
      }
      if(!list.length)list=await cachedBridge(x,rows);
      if(!active())return;
      if(!batch&&!list.length&&localStorage.getItem(TOKEN_KEY)){
        if(!menu)mcShowSearch('Buscar datos y portada',`<div class="muted">Buscando directamente en Tebeosfera una portada verificada…</div>`);
        list=await triggerBridge(x,rows);
      }
      if(!active())return;
      const errors=[];
      if(!menu)mcShowSearch('Buscar datos y portada','<p role="status">Comprobando créditos y portada por edición…</p>');
      // Sin coincidencia por edición: mostrar solo datos verificables, sin portada ajena.
      if(!list.length)list=rows.length?rows:base;
      const found=await spanish;
      if(!active())return;
      errors.push(...sourceErrors);
      if(!mcBookCode(x)&&!list.some(c=>mcGcdId(c.data)||mcBookCode(c.data))){
        list=[...list,...await mcGcdByNumber(x,errors,context.gcdCache)];
      }
      if(found)list=window.mcSpanishSeries.combine(x,list,found);
      for(const c of list){
        const matches=rows.filter(r=>r!==c&&((mcGcdId(c.data)&&mcGcdId(c.data)===mcGcdId(r.data))||
          (!mcGcdId(c.data)&&mcSameBook(c.data,r.data))));
        if(matches.length===1)c.data=mcJoinEdition(c.data,matches[0].data);
      }
      const enriched=await mcEnrichEditions(x,list||[],errors,{cache:context.gcdCache,batch:!!found&&batch});
      if(!active())return;
      const pending=await privateRows;
      if(!active())return;
      for(const c of pending)if(!enriched.some(v=>mcSameBook(v.data,c.data)&&v.data.coverUrl&&v.data.title&&v.data.pages))enriched.push(c);
      return {zero,enriched,errors:[...new Set([...errors,...sourceErrors])]};
  };

  let request=0;
  window.mcSearchFichaAll=async function(overlay=null){
    const ticket=++request,box=document.getElementById('mcFichaSearchBox');
    const active=()=>ticket===request&&box&&box===document.getElementById('mcFichaSearchBox');
    const x=mcFormComic();
    if(!issue(x.issueNr??x.issue??'')&&!code(x.isbn||'')&&!String(x.title||x.catalogHeader||x.series||'').trim())return toast('Indica título, cabecera o ISBN');
    MCSearch.ficha=[];MCSearch.selectedFicha=0;MCSearch.lastDataOnly=0;
    mcShowSearch('Buscar datos y portada',`<div class="muted">Buscando información y portada del cómic…</div>`);
    try{
      const result=await mcLookupEdition(x,{overlay,active});
      if(!result||!active())return;
      const {enriched,errors}=result;
      // Keep display order and acceptance indices identical. Prefer the
      // entered ISBN, then editions with covers, then the original order.
      const isbn=mcBookCode(x);
      const rank=c=>(isbn&&mcBookCode(c.data)===isbn?4:0)+(c.data.coverUrl?2:0)+(mcBookCode(c.data)?1:0);
      MCSearch.ficha=[...enriched].sort((a,b)=>rank(b)-rank(a));
      const choose=enriched.length>1||enriched.some(c=>c.source?.includes('verificar edición')&&!mcSameBook(x,c.data));
      MCSearch.selectedFicha=choose?-1:0;
      let warning=errors.length?'<p role="status">Puede que falten resultados. Vuelve a intentarlo más tarde.</p>':'';
      if(errors.length&&enriched.length<=1&&!enriched.some(c=>c.data?.coverUrl)&&window.AutoCover?.queueOne){
        try{
          const msg=await window.AutoCover.queueOne(x);
          if(!active())return;
          if(msg)warning='<p role="status">'+esc(msg)+'</p>';
        }catch{warning='<p>No se pudo completar la búsqueda. Vuelve a intentarlo.</p>'}
      }
      const hint=choose?'<p class="small" style="margin:0 0 6px">Selecciona tu edición y comprueba el año y el ISBN antes de aceptar.</p>':'';
      if(!MCSearch.ficha.length){
        const ext='No se ha localizado una ficha de esta edición en las fuentes consultadas. Puedes guardar los datos disponibles sin portada y revisar la imagen por separado.';
        return mcShowSearch('Resultados: datos y portada',warning+mcSEEmpty(x)+`<div class="notice" style="margin-top:12px"><span class="muted">${esc(ext)}</span></div><div class="result-actions"><button class="btn" onclick="mcCancelUnified()">Cancelar</button></div>`);
      }
      mcShowSearch('Resultados: datos y portada',hint+mcSERenderCards(MCSearch.ficha,MCSearch.selectedFicha,'mcSESelectFicha')+warning+`<div class="result-actions"><button class="btn" onclick="mcCancelUnified()">Cancelar</button><button class="btn primary" onclick="mcAcceptUnified()">Aceptar</button></div>`);
    }catch(e){if(!active())return;console.error(e);mcShowSearch('Resultados',`<div class="notice"><b>No se pudo completar la búsqueda.</b></div><div class="result-actions"><button class="btn" onclick="mcCancelUnified()">Cancelar</button></div>`)}
  };
  window.mcSearchFichaData=window.mcSearchFichaAll;window.mcSearchFichaCover=window.mcSearchFichaAll;window.mcCompleteByCode=async function(){await window.mcSearchFichaAll()};
})();
