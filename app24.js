'use strict';
/* v34: gestor seguro de portadas por filtros, selección y lotes para catálogos grandes. */
(function(){
  const MAX_SELECT=500,PER_PAGE=60;
  const order=['publisher','catalogHeader','volume','stage','startYear'];
  const f={q:'',publisher:'',catalogHeader:'',volume:'',stage:'',startYear:'',status:'',coverState:'missing'};
  const selected=new Set();
  let coverPage=1,running=false,stopRequested=false,lastFilteredIds=[];
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const code=v=>String(v??'').replace(/[^0-9Xx]/g,'').toUpperCase();
  const issue=v=>String(v??'').trim();
  const val=(x,k)=>k==='catalogHeader'?String(x.catalogHeader||x.series||''):String(x[k]??'');
  const encId=id=>encodeURIComponent(String(id??'')).replace(/'/g,'%27');
  const decId=id=>decodeURIComponent(String(id??''));
  const hasExternal=x=>/^https:\/\//i.test(String(x?.coverUrl||''))||/^data:image\//i.test(String(x?.coverUrl||''));

  function escOpt(v){return typeof esc==='function'?esc(v):String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
  function byStatus(rows){if(!f.status)return rows;if(f.status==='__blank__')return rows.filter(x=>!x.status);return rows.filter(x=>x.status===f.status)}
  // Review flags live in this account's private IndexedDB. Do not write to comics
  // or its sync outbox for an unsuccessful lookup.
  const flags=new Map(),prefix='mc-cover-review-v1:';
  const labels={all:'Todas las fichas',missing:'Sin portada',covered:'Con portada',retry:'Pendientes de reintento',review:'Pendientes de revisión',none:'Sin coincidencias',error:'Con incidencias'};
  let storageWarning=false,renderTicket=0,latestRun='',onlyRun=false,restored=false;
  async function loadFlags(){
    if(storageWarning)return;
    try{
      const data=await new Promise((resolve,reject)=>{
        const req=db.transaction('settings','readonly').objectStore('settings').getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'));
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      if(!running&&!restored){
        restored=true;
        const summary=data.find(row=>row.key===prefix+'last');
        if(summary)latestRun=summary.run;
      }
      flags.clear();
      for(const row of data)if(['retry','review','none','error'].includes(row.state))flags.set(String(row.id),row);
    }catch{storageWarning=true}
  }
  async function mark(x,state,run='',reason='',options=[]){
    const id=String(x.id),key=prefix+'comic:'+id;
    const record={key,id,state,run:run||flags.get(id)?.run||'',reason};
    if(state==='review'&&options.length){
      record.identity=identity(x);
      record.options=options.slice(0,20).map(({source,data})=>{
        const copy={};
        for(const key of ['publisher','catalogHeader','series','title','subtitle','volume','stage','startYear','issueNr','edition','pages','format','publicationDate','color','isbn','gcdId','coverUrl','writer','artist','cover_artist','inker','colorist','translator','letterer','unspecified','creditSource','synopsis','arc','legalDeposit','universe','character']){
          if(['number','string'].includes(typeof data[key]))copy[key]=data[key];
        }
        copy.coverUrls=(data.coverUrls||[]).filter?.(v=>typeof v==='string'&&v.startsWith('https://'))?.slice(0,8)||[];
        return {source,data:copy};
      });
    }
    if(state)flags.set(id,record);else flags.delete(id);
    try{
      if(state)await putStore('settings',record);
      else await delStore('settings',key);
    }catch{storageWarning=true}
  }
  function matches(x,state){
    if(state==='all')return true;
    if(state==='missing')return !covered(x);
    if(state==='covered')return covered(x);
    const flag=flags.get(String(x.id));
    return flag?.state===state&&(!onlyRun||flag.run===latestRun);
  }
  function byCover(rows){return rows.filter(x=>matches(x,f.coverState))}
  function flagCard(x,id){
    const flag=flags.get(String(x.id));
    const controls=`<div hidden data-job-id="${escOpt(x.id)}"><span class="small"></span> <button class="btn sm" onclick="AutoCover.cancelJob('${id}')">Cancelar solicitud</button></div>`;
    return controls+(flag?.options?.length&&flag.identity===identity(x)?`<button class="btn sm" ${running?'disabled':''} onclick="AutoCover.find('${id}',true)">Ver coincidencias guardadas</button>`:'');
  }
  async function resolve(id){
    if(locked())return;
    id=decId(id);
    await mark({id},'');selected.delete(id);await renderCovers();
  }
  function stateButtons(rows,extra=false){
    const totals={all:rows.length,missing:0,covered:0,retry:0,review:0,none:0,error:0};
    for(const x of rows){
      totals[covered(x)?'covered':'missing']++;
      const state=flags.get(String(x.id))?.state;
      if(state)totals[state]++;
    }
    const buttons=Object.entries(labels).filter(([key])=>extra!==['all','missing','covered'].includes(key)).map(([key,title])=>{
      const active=!onlyRun&&key===f.coverState;
      return '<button type="button" class="btn sm '+(active?'primary':'')+'" data-cover-state="'+key+'" aria-pressed="'+active+'" '+(running?'disabled':'')+' onclick="AutoCover.setCoverState(\''+key+'\')">'+title+' · '+totals[key].toLocaleString('es-ES')+'</button>';
    }).join('');
    return '<div role="group" aria-label="Filtrar por portada y resultado" style="display:flex;flex-wrap:wrap;gap:8px;padding:12px 15px">'+buttons+'</div>'+
      (!extra&&onlyRun?'<div style="padding:0 15px 10px"><b>Último lote · '+labels[f.coverState]+'</b> <button class="btn sm" onclick="AutoCover.setCoverState(\''+f.coverState+'\')">Ver todos los lotes</button></div>':'')+
      (!extra&&storageWarning?'<p role="alert">No se han podido conservar los estados en este navegador. Comprueba el espacio disponible.</p>':'');
  }
  function filterCore(rows,includeSearch=true,useState=true){let a=byStatus(rows);for(const k of order)if(f[k])a=a.filter(x=>val(x,k)===String(f[k]));if(includeSearch&&f.q){const q=mcTextFilter(f.q);a=a.filter(x=>q([x.publisher,x.catalogHeader,x.series,x.volume,x.stage,x.startYear,x.title,x.issueNr,x.isbn].join(' ')))}return useState?byCover(a):a}
  function rowsBefore(rows,field){let a=byStatus(rows);for(const k of order){if(k===field)break;if(f[k])a=a.filter(x=>val(x,k)===String(f[k]))}return a}
  function values(rows,field){return [...new Set(rows.map(x=>val(x,field)).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'es',{numeric:true,sensitivity:'base'}))}
  function selectHtml(id,label,vals,current){return `<select id="${id}" ${running?'disabled':''} onchange="AutoCover.setFilter('${id}',this.value)"><option value="">${label}</option>${vals.map(v=>`<option value="${escOpt(v)}" ${String(current)===String(v)?'selected':''}>${escOpt(v)}</option>`).join('')}</select>`}
  function locked(){if(!running&&!starting)return false;toast('Detén primero el lote de portadas');return true}
  function clearSelected(){cancelResume();batchMessage="";selected.clear();updateSelectedCount()}

  // Match the exact, published Maestro issue rather than the legacy search score.
  // The three legacy Batman Novaro identities are already grouped as 1954 by
  // Colecciones. Allow an unknown year only for that known group, never for a
  // different format, volume, ISBN, date, or publisher.
  const normIdentity=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  function novaroApprovedEligible(x){
    return normIdentity(x.publisher)==='novaro'&&['batman','batman novaro'].includes(normIdentity(x.catalogHeader||x.series))&&
      !String(x.volume||'').trim()&&['','serie aguila'].includes(normIdentity(x.stage))&&
      ['','1954'].includes(String(x.startYear||'').trim())&&!code(x.isbn||x.barcode)&&
      !!mcSEIssue(x.issueNr??x.issue);
  }
  function novaroApprovedCandidate(x,index){
    if(!novaroApprovedEligible(x))return null;
    const matches=new Map(),date=String(x.publicationDate||'').trim(),wanted=mcSEIssue(x.issueNr??x.issue);
    for(const [key,url] of Object.entries(index||{})){
      if(!key.startsWith('issue:novaro|batman|')||!/^https:\/\//i.test(String(url||'')))continue;
      let p;try{p=key.slice(6).split('|').map(decodeURIComponent)}catch(_){continue}
      if(p.length!==7||p[2]||!['','serie aguila'].includes(normIdentity(p[3]))||p[4]!=='1954'||mcSEIssue(p[5])!==wanted||
         (!/^\d{4}-\d{2}-\d{2}$/.test(p[6])&&!['','-1'].includes(p[6]))||(date&&!['','-1'].includes(date)&&date!==p[6]))continue;
      const publishedDate=p[6]==='-1'?'':p[6];
      const identity=JSON.stringify([publishedDate,url]);
      matches.set(identity,{source:'Maestro · portada publicada',data:{publisher:'Novaro',series:'Batman',issueNr:p[5],startYear:'1954',volume:'',stage:p[3],publicationDate:publishedDate,coverUrl:url,coverUrls:[url]},score:60000});
    }
    // Duplicate navigation entries with identical date and image are one issue.
    // Different images or publication dates are ambiguous and require manual review.
    return matches.size===1?[...matches.values()][0]:null;
  }
  window.mcNovaroApprovedBatchCandidate=novaroApprovedCandidate;
  let batchContext={},resume=null;
  function cancelResume(){
    if(resume){clearTimeout(resume.timer);resume=null}
  }
  function planResume(owner,waiting){
    if(!waiting.size||stopRequested||account()!==owner)return;
    const run=latestRun;
    const wake=()=>{
      if(!resume||resume.run!==run)return;
      if(running||owner!==account()||run!==latestRun||!document.getElementById('mcCoverRun')){
        cancelResume();return;
      }
      const now=Date.now();
      const ready=new Map([...waiting].filter(([id,v])=>v.until<=now&&flags.get(id)?.state==='retry'));
      if(ready.size){
        cancelResume();
        window.AutoCover.runSelected(ready).catch(()=>toast('No se pudo reanudar. Se conserva la selección.'));
      }else cancelResume();
    };
    // One automatic second pass, only on the same open screen and only
    // for the original selection. Nothing is scheduled outside this tab.
    const at=Math.max(Date.now()+1500,...[...waiting.values()].map(v=>v.until+500));
    resume={run,at,timer:setTimeout(wake,at-Date.now())};
  }

  const covered=x=>!!(x.coverKey||x.coverUrl||x.cover_url||x.coverSourceUrl||x.coverSha256);
  const account=()=>typeof DBN==='string'?DBN:'';
  const empty=v=>!String(v??'').trim();
  const identity=x=>JSON.stringify(['publisher','series','catalogHeader','issueNr','issue','volume','stage','startYear','isbn','barcode','publicationDate','edition','title'].map(k=>x[k]));
  function queryFor(x){
    const q={};
    for(const k of ['publisher','catalogHeader','series','volume','stage','startYear','issueNr','issue','title','isbn','sourceId','source','gcdId','masterSourceId','masterReconciledId','publicationDate','format','edition'])q[k]=x[k]??'';
    q.issueNr=x.issueNr??x.issue??'';
    q.isbn=x.isbn||x.barcode||x.ean||x.upc||'';
    return q;
  }
  async function lookup(x,batch,active){
    const q=queryFor(x);
    if(!q.isbn&&!q.catalogHeader&&!q.series&&!q.title)return {enriched:[],errors:[]};
    const context=batch?batchContext:{};
    const approved=novaroApprovedEligible(x)&&typeof window.mcSharedCovers==='function';
    let exact=null;
    if(approved){
      const index=await (context.shared ||= window.mcSharedCovers(true));
      exact=novaroApprovedCandidate(x,index);
      // Missing approved cover: still look for a matching edition and credits.
    }
    const result=await mcLookupEdition(q,{menu:true,batch,active,context});
    if(!result)return null;
    if(exact){
      const matches=result.enriched.filter(c=>window.mcStrictCoverMatch({...q,startYear:'1954'},c,true)&&
        (!c.data.publicationDate||!exact.data.publicationDate||c.data.publicationDate===exact.data.publicationDate));
      if(matches.length===1)exact.data=mcJoinEdition(exact.data,matches[0].data);
      if(batch)return {...result,enriched:[exact],approved:true};
      result.enriched=[exact,...result.enriched.filter(c=>c.data.coverUrl!==exact.data.coverUrl)];
    }
    return result;
  }
  function automatic(x,result){
    if(!result?.enriched?.length)return null;
    if(result.approved)return result.enriched[0];
    const q=queryFor(x),gid=typeof mcGcdId==='function'?mcGcdId(q):'';
    const isbn=typeof mcBookCode==='function'?mcBookCode(q):'';
    let options=result.enriched;
    if(options.length>1){
      // A shared title/number alone cannot distinguish reprints.
      options=options.filter(c=>gid?mcGcdId(c.data)===gid:isbn&&mcSameBook(q,c.data));
    }
    if(options.length!==1)return null;
    const c=options[0],d=c.data;
    if(gid&&mcGcdId(d)&&mcGcdId(d)!==gid)return null;
    if(isbn&&mcBookCode(d)&&!mcSameBook(q,d))return null;
    if(q.publisher&&d.publisher&&!mcSEPubCompatible(q.publisher,d.publisher))return null;
    for(const k of ['startYear','volume','stage','edition'])if(!empty(q[k])&&!empty(d[k])&&normIdentity(q[k])!==normIdentity(d[k]))return null;
    if(q.publicationDate&&d.publicationDate&&/^\d{4}-\d{2}/.test(q.publicationDate)&&/^\d{4}-\d{2}/.test(d.publicationDate)&&q.publicationDate.slice(0,7)!==d.publicationDate.slice(0,7))return null;
    if(mcSEIssue(q.issueNr)==='0'&&mcUnnumbered(d.issueNr)){
      if(!mcSameBook(q,d))return null;
    }else if(!empty(q.issueNr)&&!empty(d.issueNr)&&!mcSEIssueExact(q.issueNr,d.issueNr)&&!(mcUnnumbered(q.issueNr)&&mcUnnumbered(d.issueNr)))return null;
    if(c.seriesExact&&result.enriched.length===1&&!q.isbn&&mcSEIssueExact(q.issueNr,d.issueNr))return c;
    // A single documented Maestro issue can identify an older collection without a volume.
    const series=q.catalogHeader||q.series;
    if(d.documentedMaster&&d.gcdId&&d.creditSource&&d.bookStories?.length&&q.publisher&&d.publisher&&series&&
       mcSENorm(series)===mcSENorm(d.series)&&mcSENorm(mcSECanonPub(q.publisher))===mcSENorm(mcSECanonPub(d.publisher))&&
       mcSEIssueExact(q.issueNr,d.issueNr)&&!q.isbn&&!q.stage&&!q.volume&&!q.edition&&
       (!q.publicationDate||String(d.publicationDate||'').startsWith(q.publicationDate))&&
       (!q.title||[series,d.title].some(t=>mcSENorm(t)===mcSENorm(q.title))))return c;
    if(!window.mcStrictCoverMatch(q,c,true))return null;
    if(!q.isbn&&Number(c.score||0)<9000&&!(d.gcdId&&q.startYear))return null;
    return c;
  }
  function fill(row,d){
    if(typeof mcFillBibliography==='function')return mcFillBibliography(row,d);
    const next={...row},known=mcCredits(row);
    let changed=false;
    for(const k of ['publisher','catalogHeader','series','title','subtitle','volume','stage','startYear','edition','pages','format','publicationDate','color','isbn']){
      const v=k==='catalogHeader'?d.series:d[k];
      if(empty(row[k])&&!empty(v)&&typeof v!=='object'&&mcSEBibliographic(v)){
        next[k]=v;changed=true;
      }
    }
    const roles=mcCredits(d);
    if(!row.authors||typeof row.authors==='object'&&!Array.isArray(row.authors)){
      for(const [role,name] of Object.entries(roles))if(name&&!known[role]&&empty(row.authors?.[role])){
        next.authors={...next.authors,[role]:name};changed=true;
      }
    }
    return {next,changed};
  }
  async function applyCandidate(original,c,owner){
    const d=c.data;
    const read=async()=>{
      if(account()!==owner)throw Error('Sesión cambiada');
      const row=await getStore('comics',original.id);
      if(!row||account()!==owner||identity(row)!==identity(original))throw Error('La ficha ha cambiado. Repite la búsqueda.');
      return row;
    };
    const row=await read();
    let failed=false,links=[];
    if(!covered(row)&&!covered(original)&&d.coverUrl){
      const urls=mcSEMergeCovers(d.coverUrl,d.coverUrls||[]).filter(u=>u!==row.coverRejectedSourceUrl);
      for(const url of urls){
        if(!/^https:\/\/[^/?#@\s]+(?:[/?#]|$)/i.test(url))continue;
        links.push(url);
        try{
          let changed=false;
          await CoverVault.attach(row,url,{sync:false,beforeSave:async()=>{
            const latest=await read();
            if(covered(latest)||latest.coverRejectedSourceUrl===url)throw Error('Portada modificada');
            const update=fill(latest,d);changed=update.changed;return update.next;
          }});
          return {cover:true,changed,failed:false};
        }catch(e){failed=true}
      }
    }
    // Read again after the network round trip. A newer cover, a rejection,
    // a deleted record or a different account must always win.
    const latest=await read(),update=fill(latest,d);
    links=links.filter(url=>url!==latest.coverRejectedSourceUrl);
    const linked=failed&&links.length>0&&!covered(latest)&&!covered(original);
    if(linked)Object.assign(update.next,{coverUrl:links[0],coverSourceUrl:links[0],
      coverUrls:links,coverRemotePending:true,coverSyncPending:false});
    if(update.changed||linked)await putStore('comics',update.next);
    return {cover:false,linked,record:update.next,changed:update.changed,failed:failed&&!linked&&!covered(latest)};
  }

  // Only bibliographic identifiers go to the caller's authenticated queue.
  const background=new Map();
  let starting=false,queueOwner='',queueEpoch=0;
  async function queueCall(action,rows=[]){
    const cfg=window.MI_COMICOTECA_CLOUD,owner=account();
    if(!cfg?.url||typeof MC_ACCOUNT_ID!=='string'||!MC_ACCOUNT_ID||owner!=='comicteca-user-'+MC_ACCOUNT_ID)return null;
    try{
      const uid=MC_ACCOUNT_ID;
      const auth=[localStorage,sessionStorage].map(s=>JSON.parse(s.getItem('mc_supabase_session_v1')||'null'))
        .find(s=>s?.user?.id===uid&&s.access_token);
      if(!auth)return null;
      const items=rows.map(row=>{
        const item={id:String(row.id)};
        if(action==='add')for(const k of ['publisher','catalogHeader','volume','stage','startYear','issueNr','edition','isbn','barcode'])item[k]=String(row[k]??'');
        return item;
      });
      const res=await fetch(cfg.url+'/rest/v1/rpc/mc_cover_queue',{
        method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({p_action:action,p_items:items}),signal:AbortSignal.timeout(15000)
      });
      if(!res.ok||owner!==account()||uid!==MC_ACCOUNT_ID)return null;
      const data=await res.json();
      return Array.isArray(data)&&owner===account()?data:null;
    }catch{return null}
  }
  async function enqueue(rows){
    const owner=account(),accepted=new Set();
    if(!rows.length)return accepted;
    if(queueOwner!==owner){queueOwner=owner;background.clear()}
    for(let i=0;i<rows.length;i+=250){
      const ids=await queueCall('add',rows.slice(i,i+250));
      if(!ids||owner!==account())break;
      for(const id of ids){
        accepted.add(String(id));
        background.set(String(id),{id:String(id),state:'waiting'});
      }
    }
    queueEpoch++;
    return accepted;
  }
  async function queueOne(row){
    if(!row?.id||row.id==='preview'||covered(row))return '';
    const owner=account(),live=await getStore('comics',row.id);
    if(!live||owner!==account()||covered(live))return '';
    if(['publisher','catalogHeader','volume','stage','startYear','issueNr','isbn','edition'].some(k=>String(row[k]??'').trim()!==String(live[k]??'').trim()))return 'Guarda primero los cambios de la ficha.';
    const ids=await enqueue([live]);
    if(!ids.has(String(row.id)))return 'Sin confirmación del servidor. Comprueba la sincronización y la edición.';
    await mark(live,'retry','','Servidor');
    return 'Actualizando la portada en segundo plano.';
  }
  async function cancelJob(encoded){
    if(locked())return;
    const id=decId(encoded);
    const ids=await queueCall('cancel',[{id}]);
    if(ids?.includes(id)){
      queueEpoch++;background.delete(id);await mark({id},'');toast('Solicitud cancelada');
    }else toast('No se confirmó la cancelación. Actualiza el estado.');
    await renderCovers();
  }
  async function refreshJobs(){
    if(running||starting)return;
    const ticket=++queueEpoch,owner=account();
    if(queueOwner!==owner){queueOwner=owner;background.clear()}
    const jobs=await queueCall('list');
    if(ticket!==queueEpoch||owner!==account()||running)return;
    if(!jobs)return;
    const activeJobs=jobs.filter(j=>['waiting','fetching'].includes(j.state));
    let changed=activeJobs.length!==background.size||activeJobs.some(j=>!background.has(String(j.id)));
    background.clear();
    for(const job of activeJobs){
      const id=String(job.id);
      background.set(id,job);
      if(selected.delete(id))changed=true;
    }
    for(const job of jobs){
      if(ticket!==queueEpoch||running||account()!==owner)return;
      const id=String(job.id),flag=flags.get(id);
      if(['waiting','fetching'].includes(job.state)){
        if(!flag){await mark({id},'retry','','Servidor');changed=true}
      }else{
        if(flag?.state==='retry'&&flag.reason==='Servidor'){
          await mark({id},job.state==='review'?'review':'');changed=true;
        }
      }
    }
    if(ticket!==queueEpoch||running)return;
    showMessage();
    if(changed&&!running&&ticket===queueEpoch)await renderCovers(false);
    if(background.size&&ticket===queueEpoch&&document.getElementById('mcCoverControls')){
      clearTimeout(refreshJobs.timer);
      refreshJobs.timer=setTimeout(()=>{
        if(document.getElementById('mcCoverControls')&&owner===account()&&ticket===queueEpoch)refreshJobs().catch(()=>{});
      },60000);
    }
    for(const el of document.querySelectorAll?.('[data-job-id]')||[]){
      const job=background.get(el.dataset.jobId);
      el.hidden=!job;
      if(job)el.querySelector('span').textContent='En proceso';
    }
  }
  let pending=null;
  async function find(id,useSaved=false){
    if(locked())return;
    const owner=account(),x=await getStore('comics',decId(id));
    if(!x||owner!==account())return;
    const modal=document.getElementById('modal');
    modal.innerHTML='<div class="modalbox wide"><div class="modalhead"><b>Buscar portada y datos</b><button class="btn" onclick="closeModal()">Cerrar</button></div><div class="modalbody"><p>'+escOpt([x.publisher,x.catalogHeader||x.series,mcIssueLabel(x.issueNr),x.startYear].filter(Boolean).join(' · '))+'</p><div id="mcMenuResults" class="ficha-search-box" aria-live="polite">Buscando ediciones y créditos…</div></div></div>';
    modal.classList.remove('hidden');
    const box=document.getElementById('mcMenuResults'),active=()=>box.isConnected&&account()===owner;
    pending=null;
    try{
      const cached=flags.get(String(x.id));
      const saved=useSaved&&cached?.identity===identity(x)&&cached.options?.length;
      const result=saved?{enriched:cached.options,errors:[]}:await lookup(x,false,active);
      if(!active()||!result)return;
      const list=result.enriched;
      let warning=result.errors.length?'<p class="small muted">Consulta parcial · '+mcSourceNotice(result.errors)+'</p>':'';
      if(!list.length||list.length>1||flags.has(String(x.id))){
        if(list.length||!cached?.options?.length)await mark(x,list.length?'review':result.errors.length?'error':'none','','',list);
        await renderCovers();
        if(!active())return;
      }
      if(!saved&&list.length<=1&&!list.some(c=>c.data?.coverUrl)&&result.errors?.length&&active()){
        const msg=await queueOne(x);
        if(!active())return;
        if(msg)warning+='<p role="status">'+escOpt(msg)+'</p>';
      }
      if(!list.length){box.innerHTML=warning+(result.errors.length?'<p>La búsqueda quedó incompleta. Vuelve a intentarlo.</p>':'<p>No se encontró una edición. Comprueba el ISBN o la cabecera en la ficha.</p>');return}
      pending={x,owner,list,box,index:list.length===1?0:-1};
      const message=covered(x)?'Se conservará tu portada. Solo se completarán los campos vacíos.':'Solo se completarán los campos vacíos y la portada que falte.';
      box.innerHTML='<p>'+message+' Comprueba la edición y el ISBN.</p>'+warning+mcSERenderCards(list,pending.index,'AutoCover.pick')+'<div class="result-actions"><button type="button" class="btn primary" id="mcCoverApply" onclick="AutoCover.accept()" '+(list.length>1?'disabled':'')+'>Completar ficha</button></div>';
    }catch(e){if(active()){box.textContent='No se pudo completar la búsqueda. Vuelve a intentarlo.';await mark(x,'error');await renderCovers()}}
  }
  function pick(i){
    if(!pending?.box.isConnected||!pending.list[i]||pending.saving)return;
    pending.index=i;
    pending.box.querySelectorAll('.unified-result').forEach((el,j)=>{
      el.classList.toggle('selected',i===j);el.querySelector('input').checked=i===j;
    });
    pending.box.querySelector('button').disabled=false;
  }
  async function accept(){
    const p=pending;
    if(!p?.box.isConnected||p.saving||!p.list[p.index]||locked())return;
    p.saving=true;p.box.querySelector('button').disabled=true;
    try{
      const r=await applyCandidate(p.x,p.list[p.index],p.owner);
      if(p.box.isConnected)closeModal();
      selected.delete(String(p.x.id));await mark(p.x,r.failed?'error':'');
      window.CloudSync?.schedule?.();
      toast(r.linked?'Enlace guardado. Copia privada de la portada pendiente.':r.failed?(r.changed?'Datos guardados. Queda pendiente la portada.':'No se pudo descargar la portada.'):r.cover?'Portada guardada y ficha revisada':r.changed?'Datos completados':'No hay campos pendientes con datos disponibles');
      await renderCovers();
    }catch(e){await mark(p.x,'error');await renderCovers();toast('No se pudo guardar. Vuelve a buscar la edición.')}
    finally{p.saving=false;if(p.box.isConnected)p.box.querySelector('button').disabled=false}
  }
  function progressText(s,finished=false){return `Revisadas ${s.checked}/${s.total} · portadas copiadas ${s.saved} · enlaces pendientes de copia ${s.linked} · fichas con datos nuevos ${s.updated}${s.same?' · sin cambios '+s.same:''}${s.retry?' · para reintentar '+s.retry:''}${!finished||s.errors||s.skipped||s.none?' · para revisar '+s.skipped+' · sin coincidencias '+s.none+' · incidencias '+s.errors:''}${stopRequested?(finished?' · detenido':' · deteniendo…'):''}`}
  let batchMessage='',currentBatch=null;
  function jobPending(id){return queueOwner===account()&&background.has(String(id))}
  function resultCounts(s){
    return `Portadas guardadas: ${s.results.covers.size} · Fichas con datos nuevos: ${s.results.data.size}`;
  }
  function searchMessage(){
    if(currentBatch&&currentBatch.owner!==account())return "";
    if(running&&currentBatch){
      const {checked,total}=currentBatch;
      return `${stopRequested?'Deteniendo la actualización':'Actualizando portadas y datos'} · ${checked} de ${total} fichas · ${resultCounts(currentBatch)}`;
    }
    if(!selected.size&&(resume||currentBatch?.ids.some(jobPending)))return `Actualización de portadas y datos en proceso · ${resultCounts(currentBatch)}`;
    return batchMessage||(!currentBatch&&background.size&&queueOwner===account()?'Actualización de portadas y datos en proceso':'');
  }
  function showMessage(){
    const node=document.getElementById('mcAutoCoverProgress');
    if(node){node.textContent=searchMessage();node.hidden=!node.textContent}
    const bar=document.getElementById('mcCoverBar');
    if(bar&&currentBatch){bar.hidden=!running;bar.max=currentBatch.total;bar.value=currentBatch.checked}
  }
  function paint(s){currentBatch=s;showMessage()}
  function updateSelectedCount(){const btn=document.getElementById("mcCoverRun");if(btn)btn.disabled=running||!selected.size;const e=document.getElementById('mcSelectedCount');if(e)e.textContent=`${selected.size.toLocaleString('es-ES')} seleccionadas`}

  window.coversView=async function(){return head('Portadas','Filtra por colección, selecciona las fichas que quieras y completa únicamente ese bloque.')+`<div class="notice oknotice"><b>Trabajo por colecciones</b><div class="small muted">Editorial → Serie/Cabecera → Volumen/Etapa → Año. Se completan los datos vacíos y se conservan las portadas existentes. Si hay varias ediciones, elige una en la búsqueda individual.</div></div><div class="panel"><div id="mcCoverControls"></div><div id="coversbody"></div></div>`};

  window.renderCovers=async function(checkServer=true){
    const ticket=++renderTicket;
    await loadFlags();
    const all=(await allStore('comics')).slice().sort(mcSortRecord);
    if(ticket!==renderTicket)return;
    const scoped=filterCore(all,true,false),filtered=byCover(scoped);
    const pubs=values(rowsBefore(all,'publisher'),'publisher'),headers=values(rowsBefore(all,'catalogHeader'),'catalogHeader'),vols=values(rowsBefore(all,'volume'),'volume'),stages=values(rowsBefore(all,'stage'),'stage'),years=values(rowsBefore(all,'startYear'),'startYear');
    const pages=Math.max(1,Math.ceil(filtered.length/PER_PAGE));coverPage=Math.max(1,Math.min(coverPage,pages));const slice=filtered.slice((coverPage-1)*PER_PAGE,coverPage*PER_PAGE);lastFilteredIds=slice.map(x=>String(x.id));
    const controls=document.getElementById('mcCoverControls');if(!controls)return;
    controls.innerHTML=`
    <div class="mc-cover-filter-dashboard mc-cover-filter-dashboard-v2">
      <label class="mc-cf mc-cf-search"><span>⌕ BUSCAR FICHA</span><input id="coverQ" ${running?'disabled':''} value="${escOpt(f.q)}" placeholder="Editorial, serie, número, ISBN…" oninput="AutoCover.setSearch(this.value)"></label>
      <label class="mc-cf mc-cf-pub"><span>▣ EDITORIAL</span>${selectHtml('publisher','Todas las editoriales',pubs,f.publisher)}</label>
      <label class="mc-cf mc-cf-series"><span>▤ CABECERA / SERIE</span>${selectHtml('catalogHeader','Todas las cabeceras',headers,f.catalogHeader)}</label>
      <label class="mc-cf mc-cf-volume"><span>▥ VOLUMEN</span>${selectHtml('volume','Todos los volúmenes',vols,f.volume)}</label>
      <label class="mc-cf mc-cf-stage"><span>◆ ETAPA</span>${selectHtml('stage','Todas las etapas',stages,f.stage)}</label>
      <label class="mc-cf mc-cf-year"><span>◷ AÑO DE INICIO</span>${selectHtml('startYear','Todos los años',years,f.startYear)}</label>
      <label class="mc-cf mc-cf-state"><span>● ESTADO</span><select ${running?'disabled':''} onchange="AutoCover.setStatus(this.value)"><option value="" ${!f.status?'selected':''}>Todos los estados</option><option value="In Collection" ${f.status==='In Collection'?'selected':''}>En colección</option><option value="On Wish List" ${f.status==='On Wish List'?'selected':''}>Wishlist</option><option value="__blank__" ${f.status==='__blank__'?'selected':''}>Sin estado</option></select></label>
      <div class="mc-cf-hint">${filtered.length.toLocaleString('es-ES')} fichas con estos filtros</div>
    </div>
    ${stateButtons(scoped)}
    <div class="toolbar" style="padding:12px 15px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      ${running?'<button class="btn" onclick="AutoCover.stop()">Detener</button>':`
      <button class="btn" onclick="AutoCover.selectPage()">Seleccionar página (${lastFilteredIds.length})</button>
      <button class="btn" ${running?'disabled':''} onclick="AutoCover.selectFiltered()">Seleccionar todas las filtradas (${filtered.length.toLocaleString('es-ES')})</button>
      <button class="btn" ${running?'disabled':''} onclick="AutoCover.clearSelection()">Deseleccionar</button>
      <span id="mcSelectedCount" class="small muted">${selected.size.toLocaleString('es-ES')} seleccionadas</span>
      <button class="btn primary" ${running||!selected.size?'disabled':''} id="mcCoverRun" onclick="AutoCover.runSelected()">Completar portadas y datos</button>
      `}
    </div>
    <div style="padding:10px 15px">
      <strong id="mcAutoCoverProgress" role="status" ${searchMessage()?'':'hidden'}>${escOpt(searchMessage())}</strong>
      ${running?'<progress id="mcCoverBar" aria-label="Actualización de portadas y datos" style="width:100%;height:8px;accent-color:#6885ff"></progress>':''}
    </div>`;
    const gallery=f.coverState==='covered';
    const items=slice.map(x=>{
      const id=encId(x.id),checked=selected.has(String(x.id)),disabled=running||jobPending(x.id);
      const name=x.catalogHeader||x.series||x.title||'Sin título';
      const number=String(x.issueNr??'').trim();
      const checkbox=`<input aria-label="Seleccionar ${escOpt(name)} ${escOpt(number)}" type="checkbox" ${checked?'checked':''} ${disabled?'disabled':''} onchange="AutoCover.toggle('${id}',this.checked)">`;
      const actions=`<button class="btn sm primary" ${running?'disabled':''} onclick="AutoCover.find('${id}')">${covered(x)?'Buscar datos':'Buscar portada y datos'}</button>${!x.coverKey&&x.coverUrl?`<button class="btn sm" ${running?'disabled':''} onclick="AutoCover.internalize('${id}')">Guardar esta portada</button>`:''}<label class="btn sm ${running?'disabled':''}">Subir imagen<input class="hidden" ${running?'disabled':''} type="file" accept="image/*" onchange="AutoCover.upload('${id}',this.files[0]);this.value='' "></label><button class="btn sm" ${running?'disabled':''} onclick="AutoCover.edit('${id}')">Ficha</button>`;
      if(gallery)return `<article class="cover-manager-card ${x.coverKey?'found':'missing'}" style="position:relative"><label style="position:absolute;top:8px;left:8px;z-index:3;background:rgba(3,11,22,.86);padding:5px 7px;border-radius:8px">${checkbox}</label>${img(x,'cover gallerycover')}<div><div class="record-kicker">${escOpt(x.publisher)} · ${escOpt([x.volume,x.stage,x.startYear].filter(Boolean).join(' · '))}</div><div class="record-title">${escOpt(x.catalogHeader||x.series)}</div><div class="record-sub">${x.issueNr!==''?'Nº '+escOpt(x.issueNr):''}${x.title?' · '+escOpt(x.title):''}</div><div class="isbn">ISBN: ${escOpt(x.isbn||'sin informar')}</div>${flagCard(x,id)}<div class="cover-actions">${actions}</div></div></article>`;
      const meta=[x.publisher,x.volume,x.stage,x.startYear,x.isbn&&'ISBN '+x.isbn].filter(Boolean);
      return `<li class="mc-issue-row">
        <label class="mc-issue-check">${checkbox}</label>
        ${covered(x)?img(x,'mc-issue-thumb'):''}
        <div class="mc-issue-info">
          <div>${number?`<strong class="mc-issue-nr">Nº ${escOpt(number)}</strong>`:''}<b>${escOpt(name)}</b>${x.title&&x.title!==name?' · '+escOpt(x.title):''}</div>
          <div class="small muted">${escOpt(meta.join(' · '))}</div>
          ${flagCard(x,id)}
        </div>
        <div class="mc-issue-actions">${actions}</div>
      </li>`;
    }).join('');
    const results=!items?'<div class="empty">No hay fichas con estos filtros.</div>':
      gallery?`<div class="cover-manager-grid">${items}</div>`:`<style>
        #coversbody .mc-issue-list{list-style:none;padding:0;margin:0;container-type:inline-size}
        #coversbody .mc-issue-row{display:flex;align-items:center;gap:10px;padding:9px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}
        #coversbody .mc-issue-row:has(input:checked){background:rgba(85,125,255,.12)}
        #coversbody .mc-issue-check{display:grid;place-items:center;cursor:pointer;width:28px;min-height:36px;margin:0}
        #coversbody .mc-issue-check input{width:17px;height:17px;margin:0;cursor:pointer;accent-color:#537aff}
        #coversbody .mc-issue-thumb{width:32px;height:45px;min-height:0;padding:0;object-fit:contain;overflow:hidden;font-size:0}
        #coversbody .mc-issue-info{flex:1;min-width:0;overflow-wrap:anywhere;line-height:1.45;font-size:14px}
        #coversbody .mc-issue-info .small{font-size:12px}
        #coversbody .mc-issue-nr{display:inline-block;margin-right:9px;background:rgba(85,125,255,.18);padding:1px 6px;border-radius:5px}
        #coversbody .mc-issue-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
        #coversbody .mc-issue-actions .btn{width:auto;margin:0;min-height:34px;cursor:pointer}
        @container (max-width:740px){
          #coversbody .mc-issue-row{padding:10px 6px;gap:6px}
          #coversbody .mc-issue-actions{flex-basis:100%;gap:4px}
          #coversbody .mc-issue-actions .btn{font-size:12px;padding:6px;flex:auto;min-height:38px;text-align:center;justify-content:center}
        }
      </style><ul class="mc-issue-list" aria-label="Fichas de cómics">${items}</ul>`;
    document.getElementById('coversbody').innerHTML=`${results}<div class="pager"><span>${filtered.length.toLocaleString('es-ES')} fichas · Página ${coverPage}/${pages}</span><span><button class="btn sm" ${running||coverPage<=1?'disabled':''} onclick="AutoCover.prev()">Anterior</button> <button class="btn sm" ${running||coverPage>=pages?'disabled':''} onclick="AutoCover.next()">Siguiente</button></span></div>`;
    CoverVault?.hydrate?.();showMessage();updateSelectedCount();if(checkServer&&!running)refreshJobs().catch(()=>{});
  };

  async function runSelected(retryOnly=null){
    if(running||starting)return;
    if(!retryOnly&&!selected.size)return toast('Selecciona primero las fichas que quieras completar');
    if(!window.CoverVault?.attach)return toast('No se pudo iniciar el gestor de portadas');
    cancelResume();
    const waiting=new Map(),serverRows=[],owner=account();
    let targets;
    starting=true;
    try{
      const all=await allStore('comics');
      if(owner!==account())return;
      const map=new Map(all.map(x=>[String(x.id),x]));
      targets=[...(retryOnly||selected).keys()].filter(id=>!jobPending(id)).map(id=>map.get(id))
        .filter(x=>x&&matches(x,f.coverState)&&(!retryOnly||(!covered(x)&&retryOnly.get(String(x.id))?.identity===identity(x))));
      if(!retryOnly){
        selected.clear();
        for(const x of targets)selected.add(String(x.id));
      }
    }finally{starting=false}
    if(retryOnly&&!targets.length){await renderCovers();return}
    if(!targets.length){clearSelected();await renderCovers();return}
    // A scheduled second pass belongs to the same selection. Count each comic once per category.
    const previous=retryOnly&&currentBatch?.owner===owner?currentBatch:null;
    const results=previous?.results||{covers:new Set(),data:new Set()};
    const batch=targets,s={owner,results,ids:previous?.ids||batch.map(x=>String(x.id)),checked:0,total:batch.length,saved:0,linked:0,updated:0,same:0,retry:0,skipped:0,none:0,errors:0};running=true;stopRequested=false;batchMessage='';currentBatch=s;batchContext={};onlyRun=false;latestRun=uuid('cover-run');
    try{
      await renderCovers();paint(s);
      batchContext.batchRows=batch;
      if(typeof mcBatchCache==='function')batchContext.gcdCache=await mcBatchCache(batch);
      for(const x of batch){
        if(stopRequested)break;
        if(account()!==owner){stopRequested=true;break}
        let savedCover=false;
        try{
          const active=()=>account()===owner&&!stopRequested;
          let result=await lookup(x,true,active);
          if(!active()){stopRequested=true;break}
          let candidate=automatic(x,result);
          // The shared gate spaces uncached GCD reads. Retry a very short
          // wait once, but never block the whole selection on a quota pause.
          const until=typeof mcProviderPause!=='undefined'?mcProviderPause.get('GCD'):0;
          const delay=until-Date.now();
          if(result?.errors?.limited?.has('GCD')&&!candidate?.data?.coverUrl&&delay>0&&delay<=3100){
            await sleep(delay+100);
            if(!active()){stopRequested=true;break}
            const retry=await lookup(x,true,active);
            if(!active()){stopRequested=true;break}
            if(retry&&(!retry.errors?.length||retry.enriched?.length)){
              result=retry;candidate=automatic(x,result);
            }
          }
          const limited=result?.errors?.limited?.size>0||result?.errors?.some(reason=>String(reason).includes('(límite de consultas'));
          const defer=async(row=x)=>{
            const sources=[...(result.errors.limited||[])];
            const provider=sources.includes('GCD')?'GCD':sources[0];
            const until=typeof mcProviderPause==='undefined'?0:mcProviderPause.get(provider);
            if(!retryOnly&&until&&until-Date.now()>3100&&!covered(row))
              waiting.set(String(x.id),{until,identity:identity(row)});
            if(!covered(row)&&result?.enriched?.length<=1)serverRows.push(row);
            s.retry++;await mark(x,'retry',latestRun,provider||'');
          };
          if(!candidate){
            if(limited&&!result?.manual&&!result?.enriched?.some(c=>c.data?.coverUrl))await defer();
            else if(result?.manual||result?.enriched?.length){s.skipped++;await mark(x,'review',latestRun,'',result.enriched)}
            else if(!result||result.errors?.length){s.errors++;await mark(x,'error',latestRun)}
            else{s.none++;await mark(x,'none',latestRun)}
          }
          
          else{
            const r=await applyCandidate(x,candidate,owner);
            if(r.changed){s.updated++;results.data.add(String(x.id))}
            if(r.cover){savedCover=true;s.saved++;results.covers.add(String(x.id))}
            if(r.linked){s.linked++;await mark(x,'')}
            else if(r.failed){s.errors++;await mark(x,'error',latestRun)}
            else if(!r.cover&&!covered(x)&&!candidate.data.coverUrl){
              if(limited)await defer(r.record||x);
              else if(result.errors?.length){s.errors++;await mark(x,'error',latestRun)}
              else{s.none++;await mark(x,'none',latestRun,'image')}
            }else await mark(x,'');
            if(!r.cover&&!r.changed&&!r.failed&&covered(x))s.same++;
          }
        }catch(e){if(account()!==owner){stopRequested=true;break}console.warn('AutoCover',x.id,e);s.errors++;await mark(x,'error',latestRun)}
        selected.delete(String(x.id));
        s.checked++;paint(s);updateSelectedCount();if(!stopRequested)await sleep(savedCover?1220:120);
      }
      if(account()!==owner)return;
      window.CloudSync?.schedule?.();
      if(!stopRequested&&serverRows.length){
        const ids=await enqueue(serverRows);
        if(account()!==owner)return;
        for(const id of ids){
          waiting.delete(id);selected.delete(id);await mark({id},'retry',latestRun,'Servidor');
        }
      }
      planResume(owner,waiting);
      try{await putStore('settings',{key:prefix+'last',run:latestRun,text:'Último lote · '+progressText(s,true)})}catch{storageWarning=true}
      batchMessage=stopRequested?`Actualización detenida · ${s.checked} de ${s.total} fichas · ${resultCounts(s)}`:
        `Revisión finalizada · ${previous?.checked??s.checked} ${(previous?.checked??s.checked)===1?'ficha revisada':'fichas revisadas'} · ${resultCounts(s)}`;
    }finally{running=false;stopRequested=false;showMessage();batchContext={};await renderCovers()}
  }

  function resetAfterFilter(){clearSelected();coverPage=1;onlyRun=false}
  function setFilter(k,v){if(locked())return;resetAfterFilter();f[k]=v;const i=order.indexOf(k);if(i>=0)order.slice(i+1).forEach(z=>f[z]='');renderCovers()}
  function setSearch(v){if(locked())return;clearSelected();f.q=v;coverPage=1;clearTimeout(setSearch.t);setSearch.t=setTimeout(()=>renderCovers(),180)}
  function setStatus(v){if(locked())return;resetAfterFilter();f.status=v;renderCovers()}
  function setCoverState(state,run=false){
    if(locked())return;
    if(typeof state==='boolean')state=state?'all':'missing';
    if(!Object.prototype.hasOwnProperty.call(labels,state))return;
    clearSelected();coverPage=1;f.coverState=state;onlyRun=run;return renderCovers();
  }
  async function selectPage(){
    if(locked())return;
    clearSelected();
    for(const id of lastFilteredIds)if(!jobPending(id))selected.add(id);
    await renderCovers();
  }
  async function selectFiltered(){
    if(locked())return;
    const owner=account(),rows=filterCore(await allStore('comics')).filter(x=>!jobPending(x.id));
    if(locked()||owner!==account())return;
    clearSelected();
    if(rows.length>MAX_SELECT){
      await renderCovers();
      return toast(`Elige una página o filtra hasta un máximo de ${MAX_SELECT} fichas.`);
    }
    for(const x of rows)selected.add(String(x.id));
    await renderCovers();
  }
  function clearSelection(){if(locked())return;clearSelected();renderCovers()}
  function toggle(id,on){if(locked())return;id=decId(id);if(on&&jobPending(id)){renderCovers();return}cancelResume();batchMessage="";if(on&&selected.size>=MAX_SELECT){toast(`Máximo ${MAX_SELECT} fichas seleccionadas`);renderCovers();return}on?selected.add(id):selected.delete(id);updateSelectedCount()}
  function stop(){if(running){stopRequested=true;showMessage()}}
  function prev(){if(locked())return;coverPage=Math.max(1,coverPage-1);renderCovers()}
  function next(){if(locked())return;coverPage++;renderCovers()}
  
  async function afterUpload(id,action){
    const prior=await getStore('comics',id);await action(id);
    const now=await getStore('comics',id);
    if(now?.coverKey&&now.coverKey!==prior?.coverKey)await mark(now,'');
    await renderCovers();
  }
  async function internalize(id){if(locked())return;await afterUpload(decId(id),mcInternalizeOne)}
  async function upload(id,file){if(locked()||!file)return;await afterUpload(decId(id),key=>mcUploadCover(key,file))}
  function edit(id){if(locked())return;editComic(decId(id))}

  window.AutoCover={queueOne,cancelJob,refreshJobs,runSelected,stop,cancelRetry(){cancelResume();return renderCovers()},setFilter,setSearch,setStatus,setCoverState,resolve,selectPage,selectFiltered,clearSelection,toggle,prev,next,find,pick,accept,internalize,upload,edit};
})();
