'use strict';
/* Master series browser: same series-card layout as personal Collections. Publisher chunks load on demand. */
(function(){
function publisherMark(name){
 const words=normalize(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
 const primary=words.filter(w=>!/^(editorial|ediciones|de|la|del|y|el|s|a|l)$/i.test(w));
 const parts=primary.length?primary:words;
 const letters=parts.length>1?parts[0][0]+parts[1][0]:(parts[0]||'').slice(0,2);
 return '<span class="mc-pub-mark" aria-hidden="true">'+esc(letters.toLocaleUpperCase('es'))+'</span>';
}
const state={publisher:'',q:'',header:'',volume:'',stage:'',year:'',page:1,serial:0};
const normalize=v=>String(v??'').trim();
const option=(value,label,selected)=>'<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(label)+'</option>';
const unique=(rows,key)=>[...new Set(rows.map(x=>normalize(x[key])).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
const opts=(rows,key,label,value)=>'<select data-master-filter="'+key+'" aria-label="'+esc(label)+'">'+option('',label,value)+unique(rows,key).map(v=>option(v,v,value)).join('')+'</select>';
// Stable delegated handlers: filter controls are recreated during navigation and async rendering.
window.mcMasterSetFilter=function(field,value){
 const map={catalogHeader:'header',volume:'volume',stage:'stage',startYear:'year'};
 if(!Object.prototype.hasOwnProperty.call(map,field))return;
 state[map[field]]=String(value||'');state.page=1;
 renderMaster();
};
const info=()=>'<div class="mc-master-info">Selecciona una editorial para explorar sus colecciones. Los datos se cargan por editorial para mantener el catálogo ágil.</div>';
masterView=async function(){
 const idx=await mcMasterIndexWithArchive();
 state.publisher=filters.publisher||state.publisher||'';
 state.q=filters.q||state.q||'';
 return head('Maestro',idx.totalIssues.toLocaleString('es-ES')+' ejemplares · '+idx.totalSeries.toLocaleString('es-ES')+' series · '+idx.totalPublishers.toLocaleString('es-ES')+' editoriales')+
 '<div class="mc-master-info" role="note" style="margin:8px 0 12px;padding:10px 14px;font-size:12px;line-height:1.5">El Catálogo Maestro es una referencia bibliográfica en evolución y no garantiza la inclusión de todas las publicaciones, números, ediciones o portadas. Comprueba los datos en fuentes oficiales de las editoriales y bibliotecas. Puedes añadir manualmente cualquier cómic que falte.</div>'+ 
'<div class="panel mc-master-series-panel"><div class="mc-master-filter-dashboard">'+
 '<label class="mc-mf mc-mf-search"><span>⌕ BUSCAR COLECCIÓN</span><input id="mq" value="'+esc(state.q)+'" placeholder="Editorial, serie, etapa…" aria-label="Buscar colección"></label>'+
 '<label class="mc-mf mc-mf-publisher"><span>▣ EDITORIAL</span><select id="mpub" aria-label="Editorial">'+option('','Todas las editoriales',state.publisher)+(idx.publishers||[]).map(p=>option(p.publisher,p.publisher,state.publisher)).join('')+'</select></label>'+
 '<label class="mc-mf mc-mf-header"><span>▤ CABECERA / SERIE</span><select data-master-filter="catalogHeader" onchange="mcMasterSetFilter(&quot;catalogHeader&quot;,this.value)" aria-label="Cabecera">'+option('','Todas las cabeceras',state.header)+'</select></label>'+
 '<label class="mc-mf mc-mf-volume"><span>▥ VOLUMEN</span><select data-master-filter="volume" onchange="mcMasterSetFilter(&quot;volume&quot;,this.value)" aria-label="Volumen">'+option('','Todos los volúmenes',state.volume)+'</select></label>'+
 '<label class="mc-mf mc-mf-stage"><span>◆ ETAPA</span><select data-master-filter="stage" onchange="mcMasterSetFilter(&quot;stage&quot;,this.value)" aria-label="Etapa">'+option('','Todas las etapas',state.stage)+'</select></label>'+
 '<label class="mc-mf mc-mf-year"><span>◷ AÑO DE INICIO</span><select data-master-filter="startYear" onchange="mcMasterSetFilter(&quot;startYear&quot;,this.value)" aria-label="Año de inicio">'+option('','Todos los años',state.year)+'</select></label>'+
 '<div class="mc-mf-hint" id="mc-master-filter-hint">Sin filtros activos · se muestran todos los registros</div>'+
 '</div><div id="masterbody">'+info()+'</div></div>';
};
renderMaster=async function(){
 const body=document.getElementById('masterbody');if(!body)return;
 const token=++state.serial;
 const pub=document.getElementById('mpub')?.value||'';
 state.publisher=pub;filters.publisher=pub;
 const q=normalize(document.getElementById('mq')?.value||'');state.q=q;filters.q=q;const textMatch=mcTextFilter(q);
 const idx=await mcMasterIndexWithArchive();
 if(token!==state.serial)return;
 const hint=document.getElementById('mc-master-filter-hint');
 if(hint)hint.textContent=[q&&'Búsqueda activa',pub&&'Editorial: '+pub,state.header&&'Cabecera: '+state.header,state.volume&&'Volumen: '+state.volume,state.stage&&'Etapa: '+state.stage,state.year&&'Año: '+state.year].filter(Boolean).join(' · ')||'Sin filtros activos · se muestran todos los registros';

 if(!pub){
   document.querySelectorAll('[data-master-filter]').forEach(el=>{el.innerHTML=option('',{catalogHeader:'Todas las cabeceras',volume:'Todos los volúmenes',stage:'Todas las etapas',startYear:'Todos los años'}[el.dataset.masterFilter],'');el.disabled=true;});
   const list=(idx.publishers||[]).filter(p=>!q||textMatch(p.publisher)).sort((a,b)=>(b.priority-a.priority)||b.issues-a.issues);
   const per=36,pages=Math.max(1,Math.ceil(list.length/per));state.page=Math.min(state.page,pages);
   const slice=list.slice((state.page-1)*per,state.page*per);
   body.innerHTML='<p class="mc-master-help">Selecciona una editorial para ver las colecciones en formato de fichas.</p><div class="mc-master-publishers">'+slice.map(p=>'<button type="button" class="mc-master-publisher" data-master-publisher="'+esc(p.publisher)+'">'+publisherMark(p.publisher)+'<span class="mc-pub-copy"><strong>'+esc(p.publisher)+'</strong><small>'+p.series.toLocaleString('es-ES')+' series · '+p.issues.toLocaleString('es-ES')+' números</small></span></button>').join('')+'</div>'+pager(list.length,pages);
   bind();return;
 }
 body.innerHTML='<p class="muted">Cargando colecciones de '+esc(pub)+'…</p>';
 let rows;
 try{rows=await mcMasterLoadPublisher(pub);if(!Array.isArray(rows))throw new Error('Formato de catálogo incorrecto');}
 catch(err){console.error('[Maestro] Error cargando editorial',pub,err);body.innerHTML='<p role="alert" class="muted">No se han podido cargar las colecciones de '+esc(pub)+'. Vuelve a seleccionar la editorial o recarga la página. No se han eliminado datos.</p>';return;}
 if(token!==state.serial)return;
 for(const [field,label,value] of [['catalogHeader','Todas las cabeceras',state.header],['volume','Todos los volúmenes',state.volume],['stage','Todas las etapas',state.stage],['startYear','Todos los años',state.year]]){
   const el=document.querySelector('[data-master-filter="'+field+'"]');
   if(el){el.innerHTML=option('',label,value)+unique(rows,field).map(v=>option(v,v,value)).join('');el.disabled=false;}
 }
 const checks=[['catalogHeader','header'],['volume','volume'],['stage','stage'],['startYear','year']];
 for(const [field,prop] of checks){if(state[prop]&&!rows.some(r=>normalize(r[field])===state[prop]))state[prop]='';document.querySelector('[data-master-filter="'+field+'"]').value=state[prop]}
 // Defensive UI filter: only the 17 curated ECC Astro City issues may form a card.
 const isECCAstro=r=>/^astro\s*city(?:\b|\s|:)/i.test(String(r.catalogHeader||r.series||'').trim());
 const curatedAstro=rows.filter(r=>String(r.id||'').startsWith('mc-ecc-astro-city-album-familia-'));
 if(pub==='ECC'&&curatedAstro.length===17){
   rows=rows.filter(r=>!isECCAstro(r)||String(r.id||'').startsWith('mc-ecc-astro-city-album-familia-'));
 }
 let filtered=rows.filter(r=>{
   // Quarantine unverified ECC 2019 grouping; preserve source records for later reconciliation.
   if(mcSENorm(r.publisher)==='ecc'&&mcSENorm(r.catalogHeader||r.series)==='1st issue special'&&String(r.startYear||'')==='2019')return false;
   if(q&&!textMatch([r.publisher,r.catalogHeader,r.series,r.title,r.isbn,r.issueNr].join(' ')))return false;
   return checks.every(([field,prop])=>!state[prop]||normalize(r[field])===state[prop]);
 });

 let sharedCovers={};
 try{if(typeof window.mcSharedCovers==='function')sharedCovers=await window.mcSharedCovers(true)||{};}catch(err){console.warn('[Maestro] Portadas compartidas no disponibles; se muestra el catálogo',err);}
 if(token!==state.serial)return;
 // Apply the same approved-cover and bibliographic override enrichment used by the issue modal.
 // Previously the series list only read the shared-cover map, so covers coming from
 // master overrides appeared inside a collection but not on its series card.
 let enriched=filtered;
 try{if(typeof mcMasterEnrichRows==='function')enriched=await mcMasterEnrichRows(filtered)||filtered;}catch(err){console.warn('[Maestro] Enriquecimiento no disponible; se muestran las fichas originales',err);}
 if(token!==state.serial)return;
 // Final presentation guard after bibliographic overrides: never show ECC
 // Astro City one-off series beside the authoritative 17-issue collection.
 if(pub==='ECC'){
   const canonical=enriched.filter(r=>String(r.id||'').startsWith('mc-ecc-astro-city-album-familia-'));
   if(canonical.length===17){
     enriched=enriched.filter(r=>!/^astro\s*city(?:\b|\s|:)/i.test(String(r.catalogHeader||r.series||'').trim())||String(r.id||'').startsWith('mc-ecc-astro-city-album-familia-'));
   }
 }
 const coverFor=r=>{const key=typeof window.mcMasterCoverKey==='function'?window.mcMasterCoverKey(r):'';const url=sharedCovers[key]||window.mcMasterApprovedCover?.(r,sharedCovers);return url?{...r,coverUrl:url}:r};
 const coverRank=r=>{const n=String(r.issueNr||r.issue||'').trim();return /^(?:0*1)(?:\D|$)/.test(n)?0:1};
 const groups=new Map();
 for(const original of enriched){const r=coverFor(original);const key=mcMasterGroupKey(r);if(!groups.has(key))groups.set(key,{sample:r,cover:null,count:0});const g=groups.get(key);g.count++;if(mcSENorm(r.publisher)==='novaro'&&mcSENorm(r.catalogHeader||r.series)==='batman'&&String(r.startYear)==='1954'&&!String(r.stage||'').trim()){if(!g.uniqueIssueNumbers)g.uniqueIssueNumbers=new Set();const issue=String(r.issueNr||r.issue||'').trim();if(/^0*\d+$/.test(issue))g.uniqueIssueNumbers.add(Number(issue));}if(r.coverUrl&&(!g.cover||coverRank(r)<coverRank(g.cover)))g.cover=r}
 // Curated reading/edition grouping: reuse the four original ECC bibliographic records.
 // This is an additional navigation group, not a new edition or duplicated Maestro record.
 const morrisonKey='mc-curated:ecc:batman-robin-morrison-2012';
 const morrisonIds=['gcd_935104','gcd_1036700','gcd_1171670','gcd_1171660'];
 const morrisonRows=morrisonIds.map(id=>rows.find(r=>String(r.id)===id)).filter(Boolean);
 const morrisonSecondEdition=rows.find(r=>String(r.isbn||'').replace(/\D/g,'')==='9788416303724'&&mcSENorm(r.catalogHeader||r.series).includes('batman y robin deben morir'));
 const morrisonAllRows=morrisonSecondEdition?[...morrisonRows,morrisonSecondEdition]:morrisonRows;
 const showMorrison=pub==='ECC'&&morrisonRows.length===4&&!state.header&&!state.volume&&!state.stage&&!state.year&&(!q||mcSENorm('Batman y Robin Grant Morrison cuatro tomos Batman contra Robin deben morir Caballero Oscuro contra Caballero Blanco').includes(q));
 if(showMorrison){const sample={...morrisonRows[0],catalogHeader:'Batman y Robin · Etapa Grant Morrison (4 tomos)',series:'Batman y Robin · Etapa Grant Morrison (4 tomos)',startYear:'2012–2013',volume:'',stage:'Tomos recopilatorios'};groups.set(morrisonKey,{sample,cover:coverFor(morrisonRows[0]),count:4});}
 // Personal-only series are shown as reconciliation candidates, never counted as verified Maestro records.
 let personal=[];
 try{
  if(typeof allStore==='function'){
   // Never present a pending local deletion as a personal series awaiting Maestro review.
   // The two reads share the account-scoped IndexedDB namespace; no cloud mutation.
   const [comics,outbox]=await Promise.all([allStore('comics'),allStore('sync_outbox')]);
   const deleted=new Set(outbox.filter(x=>x.op==='delete'&&(!x.uid||x.uid===MC_ACCOUNT_ID)).map(x=>String(x.id)));
   personal=comics.filter(x=>!deleted.has(String(x.id)));
  }
 }catch(err){console.warn('[Maestro] Colección local no disponible; el Maestro público sigue visible',err);}
 if(token!==state.serial)return;
 const existingNames=new Set(rows.map(r=>mcSENorm(r.catalogHeader||r.series)));
 const missing=new Map();
 for(const r of personal){
   if(mcSENorm(r.publisher)!==mcSENorm(pub))continue;
   const name=String(r.catalogHeader||r.series||'').trim();
   if(!name||existingNames.has(mcSENorm(name)))continue;
   if(q&&!textMatch([r.publisher,name,r.title,r.isbn,r.issueNr].join(' ')))continue;
   if(state.header||state.volume||state.stage||state.year)continue;
   const key=mcSeriesCollectionKey(r);
   if(!missing.has(key))missing.set(key,{sample:r,count:0,cover:null});
   const g=missing.get(key);g.count++;if(!g.cover&&(r.coverKey||r.coverUrl||r.coverData||r.coverBlob))g.cover=r;
 }
 const personalCards=[...missing.entries()].sort((a,b)=>String(a[1].sample.catalogHeader||a[1].sample.series).localeCompare(String(b[1].sample.catalogHeader||b[1].sample.series),'es',{numeric:true}));
 MCMasterUI.visibleGroups=new Map();
 for(const [key,g] of groups){MCMasterUI.visibleGroups.set(key,{publisher:pub,rows:filtered.filter(x=>mcMasterGroupKey(x)===key)});}
 if(showMorrison)MCMasterUI.visibleGroups.set(morrisonKey,{publisher:pub,rows:morrisonAllRows.map((r,i)=>({...r,issueNr:String(i===4?3:i+1),issue:String(i===4?3:i+1),title:i===4?'¡Batman y Robin deben morir! · 2.ª edición':['Batman y Robin','Batman contra Robin','¡Batman y Robin deben morir!','Caballero Oscuro contra Caballero Blanco'][i],catalogHeader:'Batman y Robin · Etapa Grant Morrison (4 tomos)',series:'Batman y Robin · Etapa Grant Morrison (4 tomos)',volume:'',stage:'Tomos recopilatorios',startYear:'2012–2013'}))});
 // Novaro Batman: the 33 Serie Águila records were separated by stage.
 // Show the 1,301 bibliographic entries across the main and Águila groups,
 // without changing, duplicating, or deleting any master record.
 for(const [key,g] of groups){
   const r=g.sample;
   if(mcSENorm(r.publisher)!=='novaro'||mcSENorm(r.catalogHeader||r.series)!=='batman'||String(r.startYear)!=='1954'||String(r.stage||'').trim())continue;
   g.novaroTotalEntries=g.count;
 }
 const list=[...groups.entries()].sort((a,b)=>mcMasterGroupLabel(a[1].sample).localeCompare(mcMasterGroupLabel(b[1].sample),'es',{numeric:true}));
 const per=48,pages=Math.max(1,Math.ceil(list.length/per));state.page=Math.min(state.page,pages);
 const slice=list.slice((state.page-1)*per,state.page*per);
 body.innerHTML='<div class="mc-master-summary"><strong>'+esc(pub)+'</strong><span>'+list.length.toLocaleString('es-ES')+' colecciones · '+filtered.length.toLocaleString('es-ES')+' números</span></div>'+
 '<div class="series-grid visual mc-master-series-grid">'+slice.map(([key,g])=>{const r=window.MCSubjects?.edition(g.sample)??g.sample;return '<article class="series-card visual mc-master-series-card" data-master-series="'+encodeURIComponent(key)+'" tabindex="0" role="button" aria-label="Abrir '+esc(mcMasterGroupLabel(r))+'"><div class="series-cover">'+((g.cover||r).coverKey||(g.cover||r).coverUrl||(g.cover||r).coverData||(g.cover||r).coverBlob?img(g.cover||r,'cover seriescover'):'<img class="cover seriescover" src="/assets/maestro-sin-portada.svg" alt="Sin portada" loading="lazy">')+'</div><div class="series-content"><div class="comic-kicker">'+esc(r.publisher)+'</div><div class="series-title">'+esc(r.catalogHeader||r.series||'Sin cabecera')+'</div><div class="master-meta">'+esc([r.volume&&'Vol. '+r.volume,r.startYear].filter(Boolean).join(' · ')||'Edición sin identificar')+'</div><div class="series-stats">'+(g.uniqueIssueNumbers?'Numeración 1–1.301 · '+(g.novaroTotalEntries||g.uniqueIssueNumbers.size).toLocaleString('es-ES')+' fichas contabilizadas (incluye Serie Águila)':g.count.toLocaleString('es-ES')+' números en Maestro')+'</div><div class="mc-master-open">Ver números</div></div></article>'}).join('')+'</div>'+pager(list.length,pages);
 if(personalCards.length){
   const section=document.createElement('section');
   section.className='mc-master-personal-only';
   section.innerHTML='<h3>Series de tu catálogo pendientes de incorporar al Maestro</h3><p>Estos registros proceden de tu colección personal; todavía no se han verificado como fichas del Maestro.</p><div class="series-grid visual mc-master-series-grid">'+personalCards.map(([key,g])=>{const r=window.MCSubjects?.edition(g.sample)??g.sample;return '<article class="series-card visual mc-master-series-card" data-master-personal="'+encodeURIComponent(key)+'" tabindex="0" role="button"><div class="series-cover">'+((g.cover||r).coverKey||(g.cover||r).coverUrl||(g.cover||r).coverData||(g.cover||r).coverBlob?img(g.cover||r,'cover seriescover'):'<img class="cover seriescover" src="/assets/maestro-sin-portada.svg" alt="Sin portada" loading="lazy">')+'</div><div class="series-content"><div class="comic-kicker">'+esc(r.publisher)+' · Catálogo personal</div><div class="series-title">'+esc(r.catalogHeader||r.series)+'</div><div class="master-meta">'+esc([r.volume&&'Vol. '+r.volume,r.startYear].filter(Boolean).join(' · ')||'Edición por verificar')+'</div><div class="series-stats">'+g.count+' números personales</div><div class="mc-master-open">Abrir colección</div></div></article>'}).join('')+'</div>';
   body.appendChild(section);
 }
 bind();
 window.mcNovaroBulkMount?.(pub);
};
// Personal-only candidates are NOT verified Maestro issues. Keep their provenance
// explicit and use the Maestro issue layout rather than the personal collection modal.
async function openPersonalReference(encoded){
 const key=decodeURIComponent(encoded);
 const rows=(await allStore('comics')).filter(x=>mcSeriesCollectionKey(x)===key).sort((a,b)=>num(a.issueNr??a.issue)-num(b.issueNr??b.issue));
 if(!rows.length){toast('No se encontraron las fichas personales');return;}
 const sample=rows[0],modal=document.getElementById('modal');if(!modal)return;
 // Mirror the verified Maestro modal's visual structure. Personal-only rows are
 // NOT promoted into MCMasterUI.activeIssueRows or the shared Maestro.
 modal.innerHTML='<div class="modalbox"><div class="modalhead"><div><b>'+esc([sample.publisher,mcMasterGroupLabel(sample)].filter(Boolean).join(' · '))+'</b><div class="muted small">'+rows.length.toLocaleString('es-ES')+' números personales · '+rows.length.toLocaleString('es-ES')+' registros pendientes de verificar en Maestro</div></div><button class="btn" onclick="closeModal()">Cerrar</button></div><div class="modalbody"><div class="issue-grid master-issues">'+rows.map(x=>{
   const raw=String(x.issueNr??x.issue??'').trim();
   const issueLabel=!raw||raw==='0'||raw==='-1'?'Número sin informar':(typeof issueNumberLabel==='function'?issueNumberLabel(x):'#'+raw);
   return '<article class="issue-card master-issue">'+img(x,'cover issuecover')+'<div class="issue-body"><div class="issue-no">'+esc(issueLabel)+'</div><div class="issue-title">'+esc(x.title||x.catalogHeader||x.series||'Sin título específico')+'</div>'+(x.publicationDate&&!/^(?:-1|0|null|undefined|nan)$/i.test(String(x.publicationDate).trim())?'<div class="muted small">'+esc(x.publicationDate)+'</div>':'')+(x.isbn&&!/^(?:-1|0|null|undefined|nan)$/i.test(String(x.isbn).trim())?'<div class="muted small">ISBN '+esc(x.isbn)+'</div>':'')+'<div class="issue-actions"><span class="pill in">Ya añadido</span></div></div></article>';
 }).join('')+'</div><p class="muted small">Referencias de tu catálogo personal aún no verificadas en el Maestro. No se publican ni modifican.</p></div></div>';
 modal.classList.remove('hidden');
}

function pager(total,pages){return '<div class="pager"><span>'+total.toLocaleString('es-ES')+' resultados · Página '+state.page+'/'+pages+'</span><span><button class="btn sm" data-master-page="-1" '+(state.page<=1?'disabled':'')+'>Anterior</button> <button class="btn sm" data-master-page="1" '+(state.page>=pages?'disabled':'')+'>Siguiente</button></span></div>'}
function bind(){
 const pub=document.getElementById('mpub');if(pub)pub.onchange=()=>{state.publisher=pub.value;state.header='';state.volume='';state.stage='';state.year='';state.page=1;renderMaster()};
 const q=document.getElementById('mq');if(q)q.oninput=()=>{state.q=q.value;state.page=1;renderMaster()};
 // Filters use stable inline onchange handlers; do not replace them here.
 document.querySelectorAll('[data-master-publisher]').forEach(el=>el.onclick=()=>{state.publisher=el.dataset.masterPublisher;state.header='';state.volume='';state.stage='';state.year='';state.page=1;pub.value=state.publisher;renderMaster()});
 document.querySelectorAll('[data-master-page]').forEach(el=>el.onclick=()=>{state.page+=Number(el.dataset.masterPage);renderMaster()});
 document.querySelectorAll('[data-master-personal]').forEach(el=>{const open=()=>openPersonalReference(el.dataset.masterPersonal);el.onclick=open;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}}});
 document.querySelectorAll('[data-master-series]').forEach(el=>{const open=()=>openMasterCollection(el.dataset.masterSeries);el.onclick=open;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}}});
}
})();