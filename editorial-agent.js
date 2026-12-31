'use strict';
(()=>{
 const owner='0bcbe06d-263d-4ac1-a516-355d27d417f1';
 let dialog,navButton,verified='',busy=false,sessionEpoch=0;
 const session=()=>{for(const storage of [sessionStorage,localStorage]){
  try{const x=JSON.parse(storage.getItem('mc_supabase_session_v1'));if(x?.access_token)return x}catch{}
 }};
 const allowed=()=>session()?.user?.id===owner&&(typeof MC_ACCOUNT_ID==='undefined'||MC_ACCOUNT_ID===owner);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const url=s=>/^https:\/\/[a-z0-9.-]+\/[^<>"'\s]+$/i.test(s||'')?esc(s):'';
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 async function rpc(op,args={},fn='mc_editorial_agent'){
  const c=window.MI_COMICOTECA_CLOUD,t=session()?.access_token,e=sessionEpoch;
  if(!allowed()||!t)throw Error('Sesión cerrada');
  const r=await fetch(c.url+'/rest/v1/rpc/'+fn,{method:'POST',cache:'no-store',signal:AbortSignal.timeout(25000),headers:{apikey:c.publishableKey,Authorization:'Bearer '+t,'Content-Type':'application/json'},body:JSON.stringify(fn==='mc_editorial_agent'?{op,args}:args)});
  if(!allowed()||e!==sessionEpoch||session()?.access_token!==t)throw Error('Sesión cerrada');
  const data=await r.json();if(!r.ok)throw Error(r.status===403||r.status===401?'Acceso restringido':(data.code==='P0001'?data.message:'No se pudo completar la consulta. Actualiza el panel e inténtalo de nuevo.'));return data
 }
 async function init(){
  const token=allowed()?session()?.access_token:'';
  if(!token){verified='';navButton?.remove();if(dialog){dialog.close();dialog.remove();dialog=null;sessionEpoch++}return}
  if(busy)return;
  if(token!==verified){
   busy=true;try{await rpc('stats');verified=token}catch{navButton?.remove();dialog?.close();return}finally{busy=false}
  }
  const nav=document.querySelector('.side .nav');if(!nav||!allowed()||navButton?.isConnected)return;
  navButton=document.createElement('button');navButton.id='mcEditorialAgent';navButton.textContent='Agente editorial';navButton.onclick=open;nav.append(navButton)
 }
 function open(){
  if(!allowed())return;
  dialog?.remove();const d=dialog=document.createElement('dialog');document.body.append(d);
  const host=document.createElement('div');d.append(host);const root=host.attachShadow({mode:'open'});
  d.style.cssText='width:min(1080px,96vw);max-width:96vw;height:90dvh;max-height:94dvh;padding:0;border:1px solid #315679;border-radius:18px;background:#081827;color:#ebf4ff;z-index:2147483646';
  root.innerHTML=`<style>
  *{box-sizing:border-box}main{font:14px/1.5 system-ui;color:#e5f1ff;padding:clamp(12px,3vw,26px)}h2,h3,p{margin:0 0 8px}small,.sub{color:#aac2da}button,input,select{font:inherit;background:#102b42;color:inherit;padding:8px 11px;border:1px solid #315679;border-radius:8px;max-width:100%}button{cursor:pointer}button:hover,button.on{background:#1c5482}button.primary{background:#057362}button:disabled{opacity:.5;cursor:default}a{color:#79cfff}header,.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between}.row{margin:10px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}.stat,article,details{background:#0d2438;border:1px solid #1e405e;border-radius:12px;padding:12px}.stat b{display:block;font-size:23px;color:#72e6cd}article{display:flex;align-items:center;gap:12px;margin:7px 0;flex-wrap:wrap}article div{flex:1;min-width:150px;overflow-wrap:anywhere}img{width:55px;max-height:95px;object-fit:contain}label{display:block;color:#b5cbe1}label input:not([type=checkbox]){width:100%;display:block;color:white}.edit{grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr))}#msg{color:#ffd591}summary{cursor:pointer}form{padding:10px 0}#list{overflow-wrap:anywhere}button:focus-visible,input:focus-visible{outline:2px solid #7ae9df}
  [hidden]{display:none!important}.scroll{overflow:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:10px 6px;border-bottom:1px solid #26415b}td small{display:block}th{font-size:12px;color:#a8bed3}td button{font-size:13px;margin:2px}progress{width:115px;display:block;accent-color:#42dfbd}.live{color:#72e6cd}.warn{color:#ffc773}#tabs{border-bottom:1px solid #315679;padding:0 0 12px}#msg{position:sticky;top:0;background:#081827;z-index:2}#launchBox{padding:10px 14px;border:1px solid #315679;border-radius:12px;margin:12px 0}#launchBox input{flex:1}#stats{margin:12px 0}#launchBox h3{margin:0}#board h3{margin-top:16px}@media(max-width:670px){thead{display:none}tr{display:grid;grid-template-columns:1fr 1fr;border:1px solid #315679;margin-bottom:10px;padding:6px;border-radius:12px}td{border:0;padding:5px}td:last-child{grid-column:span 2}td[data-l]:before{display:block;content:attr(data-l);color:#aac2da;font-size:12px}table,tbody{display:block}}
  </style><main><header><div><small>ADMINISTRACIÓN PRIVADA</small><h2>Agente editorial</h2></div><button id="close">Cerrar ×</button></header>
  <div class="row" id="tabs"><button class="on" id="processTab">Procesos</button><button id="reviewTab">Revisión de fichas</button><button id="refresh" style="margin-left:auto">Actualizar</button></div>
  <p id="msg" role="status"></p><div id="board"><p id="status"></p><div id="stats" class="grid"></div><div class="scroll"><table><thead><tr><th>Editorial</th><th>Estado</th><th>Consultas resueltas</th><th>Por revisar</th><th>Con portada</th><th>Acciones</th></tr></thead><tbody id="processes"></tbody></table></div><small>El total de consultas puede crecer cuando se descubren páginas nuevas. Las incidencias quedan en Enlaces. ¹ Repeticiones de fichas de ECC y Panini agrupadas por URL. Solo se publica lo que apruebes.</small><h3>Seleccionar otra editorial</h3></div>
  <section id="directory"><div class="row"><input id="filterPub" type="search" placeholder="Buscar editorial" aria-label="Buscar editorial"><select id="pub" style="flex:1;min-width:145px" aria-label="Editorial"></select><button id="newPub">+ Añadir editorial</button></div>
  <div id="dirInfo" class="sub"></div>
  <form id="pubForm" hidden><div class="row"><input required maxlength="120" id="pubName" placeholder="Nombre de la editorial"><input type="url" id="pubURL" placeholder="https://… (catálogo opcional)"><button class="primary">Guardar editorial</button></div><small>La editorial se guardará en tu agente privado. El enlace sirve para consultar la web. Podrás iniciar el análisis por ISBN con los datos del Maestro o de las fichas importadas.</small></form>
  <div id="launchBox"><h3 id="focusTitle"></h3><div class="row"><select id="method" aria-label="Fuente de búsqueda"></select><input id="link" aria-label="Dirección del catálogo"><button id="launch" class="primary">Iniciar análisis</button><button id="openReview">Revisar fichas</button></div><small id="hint"></small></div>
  <div id="bulkBox" hidden><div class="row"><button id="bulk">Validar coincidencias fiables</button><span id="reviewInfo"></span></div><div id="bulkList"></div></div>
  <div class="row"><button id="newBook">+ Añadir ficha</button><button id="mine">Cruzar con mi colección</button><button id="browse">Explorar Maestro</button></div>
  <form id="entry" hidden><div class="grid edit"><label>Cabecera<input name="series" required maxlength="260"></label><label>Número<input name="issueNr" required value="1" maxlength="30"></label><label>Título<input name="title" maxlength="350"></label><label>ISBN-13 (opcional)<input name="isbn" maxlength="25"></label><label>Fecha de publicación<input name="publicationDate" type="date"></label><label>Edición<input name="edition" maxlength="100"></label></div><div class="row"><button class="primary">Guardar para revisar</button></div></form></section>
  <details><summary>Importar fichas desde un archivo</summary>
  <p>Para otras editoriales, importa un JSON con una lista de fichas o un CSV con separador punto y coma. Campos obligatorios en la primera línea.</p>
  <p><code>publisher;series;issueNr;title</code><br><small>Opcionales · isbn, publicationDate, startYear, pages, authors, writer, artist, format, edition, volume, sourceUrl, coverUrl</small></p><input type="file" id="file" accept=".json,.csv"><button id="import">Importar para revisar</button><hr><p><small>El cruce con tu colección utiliza solo fichas sin coincidencia directa. Se excluyen imágenes privadas, precios, notas y ubicación.</small></p></details>
  <div id="controls"><div class="row"><button id="books">Fichas</button><button id="jobs">Enlaces</button><select id="stage" aria-label="Estado"></select><input id="search" type="search" placeholder="Título, serie o ISBN"><button id="find">Buscar</button></div><p id="legend" class="sub"></p></div>
  <section id="list"></section><div id="pager" class="row"><button id="prev">Anterior</button><span id="page"></span><button id="next">Siguiente</button></div></main>`;
  const $=id=>root.getElementById(id),msg=t=>$('msg').textContent=t;
  let board=true,runs=[],directory=[],selected='ECC',mode='items',offset=0,stats,rows=[],pending=false,cache=null,editing=false;
  d.showModal();$('close').onclick=()=>d.close();
  const run=async f=>{if(pending)return;pending=true;$('pub').disabled=true;$('filterPub').disabled=true;msg('Procesando…');try{await f();if($('msg').textContent==='Procesando…')msg('')}catch(e){msg(e.message||'Vuelve a intentarlo.')}finally{pending=false;$('pub').disabled=false;$('filterPub').disabled=false}};
  const canon=x=>String(x||'').trim().toLocaleLowerCase('es').replace(/\s+/g,' ');
  function options(){
    const filter=norm($('filterPub').value),visible=directory.filter(x=>norm(x.name).includes(filter));
    $('pub').innerHTML=visible.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name==='forum'?'Forum':x.name)+(x.manual?' · manual':'')+'</option>').join('');
    $('pub').value=selected;
    const cur=directory.find(x=>x.name===selected);
    $('dirInfo').innerHTML='<b>'+esc(selected)+'</b> · '+(filter?visible.length+' resultados de ':'')+directory.length+' editoriales '+source(cur?.site).replace('Ver fuente','Abrir catálogo');
  }
  const pressStats=name=>stats.publishers.filter(z=>canon(z.name)===canon(name)).reduce((a,z)=>({total:a.total+z.total,waiting:a.waiting+z.waiting,missing:a.missing+z.missing,done:a.done+z.done}),{total:0,waiting:0,missing:0,done:0});
  function display(process){
    board=process;$('board').hidden=!board;$('processTab').className=board?'on':'';$('reviewTab').className=board?'':'on';
    $('launchBox').hidden=!board;$('bulkBox').hidden=board;$('controls').hidden=board;$('pager').hidden=board;$('list').hidden=board;$('directory').hidden=false;
    $('bulkList').replaceChildren();$('entry').hidden=true;$('newBook').parentElement.hidden=board;
  }
  function methods(){
   const map={ECC:['ecc_details','Buscar ISBN en ECC'],Norma:['site','Catálogo de Norma'],Panini:['site','Catálogo de Panini']};
   const custom=Object.hasOwn(map,selected)?map[selected]:null;
   $('method').innerHTML=(custom?'<option value="'+custom[0]+'">'+custom[1]+'</option>':'')+(selected==='ECC'?'<option value="site">Añadir serie ECC</option>':'')+'<option value="isbn">Open Library por ISBN</option>';
   $('focusTitle').textContent=selected;
   $('link').value=selected==='Norma'?'https://www.normaeditorial.com/catalogo/comic-americano':selected==='Panini'?'https://www.panini.es/shp_esp_es/comics/novedades.html':'';
   $('link').placeholder='https://www.ecceditorial.com/comics/…';
   hint()
  }
  function hint(){
    const m=$('method').value;$('link').hidden=m!=='site';
    $('hint').textContent=m==='site'?'Introduce una página de catálogo de '+selected+'. Se seguirán las páginas y fichas compatibles.':m==='ecc_details'?'Consulta hasta 250 fichas pendientes de ISBN en la web de ECC por tanda.':'Busca por ISBN-13 en Open Library a partir del Maestro y la bandeja privada. Si faltan códigos, importa fichas o añádelas en Revisión. La web guardada es un enlace de consulta manual.';
    $('launch').textContent=runs.filter(r=>r.phase==='en curso').length>=3&&!runs.some(r=>r.press===selected&&r.phase==='en curso')?'Añadir a la cola':'Iniciar análisis'
  }
  function draw(){
   const active=runs.filter(r=>r.phase==='en curso').length,queued=runs.filter(r=>r.phase==='en espera').length;
   $('status').textContent=active+' de 3 editoriales activas · '+queued+' en espera. La cola avanza con el panel cerrado.';
   const repeated=runs.filter(r=>r.press==='ECC'||r.press==='Panini').reduce((n,r)=>n+Math.max(0,r.hits-(stats.publishers.find(z=>canon(z.name)===canon(r.press))?.collected||0)),0);
   const total=stats.publishers.reduce((a,x)=>a+x.total,0),waiting=stats.publishers.reduce((a,x)=>a+x.waiting,0),missing=stats.publishers.reduce((a,x)=>a+x.missing,0);
   $('stats').innerHTML=[['Fichas recogidas',total],['Con enlace de portada',total-missing],['Por revisar',waiting],['Coincidencias fiables',runs.reduce((a,r)=>a+r.good,0)],['Enlaces repetidos¹',repeated],['Enlaces a revisar',stats.issues]].map(([label,n])=>'<div class="stat"><small>'+label+'</small><b>'+n+'</b></div>').join('');
   $('processes').innerHTML=runs.map((r,i)=>{
     const p=pressStats(r.press),n=r.ok+r.errors,action=r.phase==='en curso'?'Pausar':r.phase==='en espera'?'Retirar de cola':r.phase==='pausada'?'Reanudar':'';
     return '<tr><td><strong>'+esc(r.press)+'</strong><small>'+p.total+' fichas</small></td><td class="'+(r.phase==='en curso'?'live':'')+'">'+esc(r.phase)+'<small class="warn">'+esc(r.notice||'')+'</small></td><td>'+n+' / '+r.total+'<progress max="'+r.total+'" value="'+n+'"></progress><small>'+r.errors+' incidencias'+(r.detail?' · ISBN '+r.details_ok+'/'+r.detail:'')+'</small></td><td data-l="Por revisar">'+p.waiting+'</td><td data-l="Con portada">'+(p.total-p.missing)+'</td><td>'+(action?'<button data-op="'+(r.phase==='pausada'?'launch':'pause')+'" data-n="'+i+'">'+action+'</button>':'')+'<button data-op="items" data-n="'+i+'">Revisar</button><button data-op="jobs" data-n="'+i+'">Enlaces</button></td></tr>'
   }).join('');
   const p=pressStats(selected),good=runs.find(x=>x.press===selected)?.good||0;
   $('reviewInfo').textContent=p.waiting+' pendientes · '+p.done+' publicadas · '+p.missing+' sin portada de origen';
   $('bulk').textContent='Validar coincidencias fiables ('+good+')';$('bulk').disabled=!good;hint()
  }
  async function counts(){
    [stats,{runs}]=await Promise.all([rpc('stats'),rpc('monitor')]);
    if(!directory.length){directory=await rpc('publishers');selected=directory.find(x=>canon(x.name)===canon(selected))?.name||'ECC';options();methods()}
    draw()
  }
  async function catalog(pub){
   if(cache?.pub===pub)return cache.list;
   const idx=await mcSEMasterIndex(),meta=idx.publishers.filter(x=>canon(x.publisher)===canon(pub)),all=await mcSEChunks(meta.flatMap(x=>x.chunks||[]));
   const extras=await Promise.all([mcManualAdditions(),mcNovedadesArchive()]);
   let cursor_key='',cloud=[];for(;;){const part=await rpc('',{pub,code:'',cursor_key},'mc_master_catalog');cloud.push(...part);if(part.length<500)break;const next=part.at(-1)?.id;if(!next||next===cursor_key)throw Error('Catálogo incompleto');cursor_key=next}
   const list=mcMergeCatalog([...all,...extras.flat().filter(x=>canon(x.publisher)===canon(pub))],cloud);
   cache={pub,list};return list
  }
  function matches(b){
   const code=norm(b.isbn),s=norm(b.series),t=norm(b.title),n=norm(b.issueNr).replace(/^0+(?=\d)/,'');
   return (cache?.list||[]).filter(x=>code&&code===norm(x.isbn)||x.sourceUrl&&x.sourceUrl===b.sourceUrl&&b.sourceUrl?.includes('/comic/')||t&&t===norm(x.title)||s===norm(x.catalogHeader||x.series)&&n===norm(x.issueNr||x.issue).replace(/^0+(?=\d)/,''))
  }
  function view(m){
   display(false);mode=m;offset=0;$('browse').className=m==='master'?'on':'';$('books').className=m==='items'?'on':'';$('jobs').className=m==='jobs'?'on':'';
   $('stage').innerHTML=(m==='master'?['Todas','Sin portada','Sin ISBN']:m==='items'?['revisar','publicada','omitida']:['revisar','pendiente','consultando','leída']).map(x=>'<option>'+x+'</option>').join('');$('search').value='';return refresh()
  }
  function source(u){return url(u)?'<a target="_blank" rel="noopener noreferrer" href="'+url(u)+'">Ver fuente ↗</a>':''}
  function preview(u){return url(u)&&/^https:\/\/(?:www\.ecceditorial\.com\/content\/productos|www\.normaeditorial\.com\/upload|www\.panini\.es\/media\/catalog\/product|covers\.openlibrary\.org\/b\/id)\//.test(u)?'<img loading="lazy" referrerpolicy="no-referrer" alt="Portada" src="'+url(u)+'">':''}
  async function refresh(){
   editing=false;display(false);$('directory').hidden=false;$('controls').hidden=false;$('pager').style.display='';$('list').replaceChildren();await counts();
   const pub=selected;
   if(mode==='master'){
    const list=await catalog(pub),q=norm($('search').value),st=$('stage').value;
    const filtered=list.filter(x=>(st!=='Sin portada'||!x.coverUrl)&&(st!=='Sin ISBN'||!x.isbn)&&(!q||norm([x.series,x.catalogHeader,x.title,x.isbn,x.issueNr].join(' ')).includes(q)));
    rows=filtered.slice(offset,offset+25).map(book=>({book,state:'base'}));
    $('legend').textContent=filtered.length+' fichas de '+pub+'. Puedes llevarlas a revisión privada para buscar datos y portada.';
   }else{
    rows=await rpc(mode,{state:$('stage').value,pub,offset,q:$('search').value.trim()});
    if(mode==='items'&&rows.length)await catalog(pub);
   $('legend').textContent=mode==='jobs'?'Enlaces de '+selected+'. Filtra por estado para ver qué páginas ha leído el agente.':'Las coincidencias se calculan por ISBN, título, enlace o serie y número. Comprueba año y edición antes de unir fichas.';}
   $('list').innerHTML=rows.map((r,i)=>{
    const b=r.book,hit=b&&mode!=='master'?matches(b):[],info=b?[b.series,'N.º '+b.issueNr,b.publicationDate,b.isbn,!b.coverUrl?'Sin portada':'',r.state==='revisar'?(hit.length?hit.length+' posibles coincidencias':'Sin coincidencia'):''].filter(Boolean).join(' · '):[r.kind,r.note||r.found+' fichas'].join(' · ');
    return '<article>'+preview(b?.coverUrl)+'<div><strong>'+esc(b?.title||b?.catalogHeader||b?.series||r.label)+'</strong><br><small>'+esc(info)+'</small></div>'+source(b?b.sourceUrl:r.url)+(b?'<button data-i="'+i+'">'+(r.state==='base'?'Añadir a revisión':r.state==='revisar'?'Revisar':r.state==='omitida'?'Recuperar':'Ver ficha')+'</button>':r.state==='revisar'&&r.note!=='Catálogo alternativo'?'<button data-i="'+i+'">Reintentar</button>':'')+'</article>'
   }).join('')||'<p>No hay resultados en esta página.</p>';
   $('prev').disabled=!offset;$('next').disabled=rows.length<25;$('page').textContent='Página '+(1+offset/25);
   root.querySelectorAll('img').forEach(el=>el.onerror=()=>el.remove())
  }
  function edit(r){
   editing=true;$('directory').hidden=true;$('controls').hidden=true;$('pager').style.display='none';
   const b=r.book,review=r.state==='revisar';
   const fields={title:'Título',series:'Cabecera',issueNr:'Número',volume:'Volumen',edition:'Edición',startYear:'Año de inicio',isbn:'ISBN-13',publicationDate:'Fecha de publicación',pages:'Páginas',format:'Formato',writer:'Guion',artist:'Dibujo',authors:'Autores',sourceUrl:'URL de la ficha',coverUrl:'URL de portada'};
   $('list').innerHTML='<div class="row"><button id="back">← Volver</button>'+source(b.sourceUrl)+preview(b.coverUrl)+(review&&!b.isbn&&r.url.startsWith('https://www.ecceditorial.com/comic/')?'<button id="detail">Consultar ISBN en ECC</button><small>'+esc(r.detail||'')+'</small>':'')+'</div><h3>'+esc(b.title)+'</h3><form id="form"><div class="grid edit">'+Object.entries(fields).map(([k,label])=>'<label>'+label+'<input '+(!review?'readonly ':'')+(['title','series','issueNr'].includes(k)?'required ':'')+'name="'+k+'" maxlength="600" type="'+(k==='publicationDate'?'date':'text')+'" value="'+esc(b[k]||'')+'"></label>').join('')+'</div>'+(review?`
   <div class="row"><button id="enrich" type="button">Buscar datos y portada</button><small>Con ISBN · Google Books y Open Library. Sin ISBN · GCD por serie y número.</small></div><div id="proposals"></div>
   <p><label><input id="rights" type="checkbox"> Publicar también la portada. He verificado la imagen y el permiso para compartirla.</label></p>
   <h3>Destino en el Maestro</h3><div id="options"></div><p class="sub">Al completar una ficha se conservan los datos que ya tiene. Ninguna acción modifica tu colección.</p>
   <div class="row"><button class="primary" type="submit">Publicar en el Maestro compartido</button><button type="button" id="discard">Omitir</button></div>`:'')+'</form>';
   $('back').onclick=()=>run(refresh);
   if(!review)return;
   const f=$('form'),read=()=>Object.fromEntries([...new FormData(f)].map(([k,v])=>[k,v.trim()]));
   function targets(){
    const data=read(),possible=matches(data),code=norm(data.isbn);
    const exact=possible.some(x=>code&&norm(x.isbn)===code||x.sourceUrl===data.sourceUrl&&data.sourceUrl.includes('/comic/'));
    $('options').innerHTML='<select required id="target" aria-label="Destino"><option value="">Selecciona el destino</option>'+possible.map(x=>'<option value="'+esc(x.id)+'" '+(!x.id||code&&x.isbn&&norm(x.isbn)!==code?'disabled':'')+'>Completar · '+esc([x.title||x.series,x.issueNr,x.volume,x.publicationDate||x.startYear,x.edition,x.isbn,x.id].filter(Boolean).join(' · '))+'</option>').join('')+(exact?'':'<option value="+">Crear edición nueva</option>')+'</select>';
   }
   targets();f.oninput=e=>{if(['title','series','issueNr','isbn','sourceUrl'].includes(e.target.name))targets()};
   $('enrich').onclick=()=>run(async()=>{
    const x={...read(),publisher:b.publisher},errors=[];x.isbn=norm(x.isbn);
    const found=x.isbn?await mcBookSources(x.isbn,errors):(await mcGcdByNumber(x,errors)).map(c=>({...c.data,source:'GCD'}));
    $('proposals').replaceChildren();
    for(const z of found){
     const el=document.createElement('article');
     el.innerHTML='<div>'+esc([z.source,z.title,z.publisher,z.isbn,z.publicationDate,z.pages&&z.pages+' págs.'].filter(Boolean).join(' · '))+'</div>'+source(z.coverUrl).replace('Ver fuente','Ver portada')+'<button type="button">Rellenar huecos</button>';
     el.querySelector('button').onclick=()=>{
      for(const k of ['isbn','writer','artist','authors','pages','coverUrl','publicationDate']){
       const value=z[k]||(k==='authors'?z.unspecified:null);
       if(value&&!f.elements[k].value&&(!['coverUrl'].includes(k)||url(value)))f.elements[k].value=String(value)
      }
      targets();$('rights').checked=false;msg('Revisa los datos antes de publicar.')
     };$('proposals').append(el)
    }
    if(!found.length)msg(errors.length?'No se pudo consultar alguna fuente.':'No se encontraron coincidencias fiables.')
   });
   $('discard').onclick=()=>run(async()=>{await rpc('discard',{url:r.url});await refresh()});
   if($('detail'))$('detail').onclick=()=>run(async()=>{await rpc('detail',{url:r.url});msg('Consulta en cola. Vuelve a abrir la ficha tras actualizar.');await counts()});
   f.onsubmit=e=>{e.preventDefault();run(async()=>{
    const book=read(),rights=$('rights').checked,target=$('target').value;
    if(!target)throw Error('Selecciona el destino');
    book.isbn=book.isbn.replace(/[-\s]/g,'');if(!rights)delete book.coverUrl;
    if(!book.authors)book.authors=[book.writer,book.artist].filter(Boolean).join('; ');
    if(!confirm((target==='+'?'Crear edición':'Completar ficha')+' en el Maestro para todos los usuarios: '+book.title+'?'))return;
    await rpc('publish',{url:r.url,original:b,book,rights,target:target==='+'?'':target});cache=null;
    if(typeof mcCatalogReads!=='undefined')mcCatalogReads.clear();if(window.MCMasterUI)window.MCMasterUI.catalogTime=0;
    await refresh();msg('Ficha publicada en el Maestro.')
   })};
  }
  $('list').onclick=e=>{const i=e.target.dataset.i;if(i==null)return;const r=rows[i];run(async()=>{
    if(r.state==='base'){
     const x=r.book,b={publisher:selected,series:x.catalogHeader||x.series,issueNr:String(x.issueNr||x.issue||'1'),title:x.title||x.catalogHeader||x.series};
     for(const k of ['isbn','publicationDate','volume','edition','format','authors','artist','writer','startYear','pages','sourceUrl','coverUrl'])if(x[k]&&x[k]!=='-1')b[k]=String(x[k]);
     if(!/^\d{4}-\d{2}-\d{2}$/.test(b.publicationDate||''))delete b.publicationDate;
     const n=await rpc('import',{books:[b]});await counts();msg(n?'Ficha añadida a la bandeja privada. Entra en Fichas para revisarla.':'La ficha ya estaba registrada.');return
    }
    if(!r.book||r.state==='omitida'){await rpc(r.book?'restore':'retry',{url:r.url});await refresh()}else edit(r)
  })};
  $('books').onclick=()=>run(()=>view('items'));$('jobs').onclick=()=>run(()=>view('jobs'));
  $('prev').onclick=()=>run(()=>{offset=Math.max(0,offset-25);return refresh()});$('next').onclick=()=>run(()=>{offset+=25;return refresh()});
  $('filterPub').oninput=options;
  $('filterPub').onkeydown=e=>{if(e.key==='Enter'&&$('pub').options.length){e.preventDefault();$('pub').selectedIndex=0;$('pub').onchange()}};
  async function choose(name){
   selected=name;cache=null;$('filterPub').value='';$('entry').reset();$('entry').hidden=true;$('pubForm').hidden=true;options();methods();if(board){draw();return}await view(mode==='master'?'master':'items')
  }
  $('pub').onchange=()=>run(()=>choose($('pub').value));
  $('browse').onclick=()=>run(()=>view('master'));
  $('newPub').onclick=()=>{$('pubForm').hidden=!$('pubForm').hidden;if(!$('pubForm').hidden)$('pubName').focus()};
  $('pubForm').onsubmit=e=>{e.preventDefault();run(async()=>{
   const name=$('pubName').value.trim(),url=$('pubURL').value.trim();
   const known=directory.find(x=>canon(x.name)===canon(name));
   if(known){await choose(known.name);msg('Ya existe. Se ha seleccionado '+known.name+'.');return}
   const saved=await rpc('publisher_add',{name,url});directory=await rpc('publishers');$('pubForm').reset();mode='items';await choose(saved);msg('Editorial guardada en tu agente privado.')
  })};
  $('newBook').onclick=()=>{$('entry').hidden=!$('entry').hidden;if(!$('entry').hidden)$('entry').elements.series.focus()};
  $('entry').onsubmit=e=>{e.preventDefault();run(async()=>{
   const b=Object.fromEntries([...new FormData($('entry'))].map(([k,v])=>[k,v.trim()]));
   b.publisher=selected;b.isbn=norm(b.isbn);if(!b.title)b.title=b.series+' · '+b.issueNr;
   if(!b.series||!b.issueNr||/[<>]/.test(b.series+b.title+b.issueNr))throw Error('Revisa la cabecera, el número y el título.');
   if(b.isbn&&(!/^97[89]\d{10}$/.test(b.isbn)||[...b.isbn].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)%10))throw Error('Comprueba el ISBN-13.');
   const n=await rpc('import',{books:[b]});$('entry').reset();$('entry').hidden=true;mode='items';offset=0;$('stage').innerHTML='<option>revisar</option><option>publicada</option><option>omitida</option>';$('search').value=b.title.slice(0,90);$('books').className='on';$('jobs').className=$('browse').className='';await refresh();msg(n?'Ficha guardada para revisión.':'La ficha ya estaba registrada.')
  })};
  $('find').onclick=$('stage').onchange=()=>run(()=>{offset=0;return refresh()});
  $('search').onkeydown=e=>{if(e.key==='Enter')$('find').click()};
  $('refresh').onclick=()=>run(editing||board?counts:refresh);
  $('method').onchange=hint;
  $('processTab').onclick=()=>run(async()=>{editing=false;display(true);await counts();methods();d.scrollTop=0});
  $('reviewTab').onclick=$('openReview').onclick=()=>run(async()=>{await view('items');d.scrollTop=0});
  $('processes').onclick=e=>{const el=e.target.closest('button');if(!el)return;run(async()=>{
    const r=runs[+el.dataset.n],op=el.dataset.op;
    if(op==='jobs'||op==='items'){selected=r.press;cache=null;$('filterPub').value='';options();methods();await view(op);d.scrollTop=0;return}
    await rpc(op,{pub:r.press});await counts()
  })};
  $('launch').onclick=()=>run(async()=>{
   const args={pub:selected,source:$('method').value};
   if(args.source==='site'){args.url=$('link').value.trim();if(!args.url)throw Error('Indica la URL del catálogo.')}
   if(args.source==='isbn'){
    const list=await catalog(selected),seen=new Set();let batch=[];
    for(const x of list){
     const isbn=norm(x.isbn),series=x.catalogHeader||x.series;
     if(!series||seen.has(isbn)||!/^97[89]\d{10}$/.test(isbn))continue;
     seen.add(isbn);batch.push({isbn,series,title:x.title||series,issueNr:String(x.issueNr||x.issue||'1')})
    }
    for(let i=0;i<batch.length;i+=400)await rpc('launch',{...args,books:batch.slice(i,i+400)});
    if(!batch.length)await rpc('launch',args)
   }else await rpc('launch',args);
   await counts();msg(selected+' · '+(runs.find(x=>x.press===selected)?.phase||'Registrada'));d.scrollTop=0
  });
  $('bulk').onclick=()=>run(async()=>{
   const pub=selected,set=await rpc('reliable',{pub});if(!set.length){await counts();msg('No hay coincidencias disponibles.');return}
   $('bulkList').innerHTML='<article style="display:block"><h3>'+esc(pub)+' · '+set.length+' coincidencias</h3><p>Coinciden editorial, título, número y fecha o ISBN. Solo se rellenan campos vacíos del Maestro compartido. Las portadas se revisan aparte.</p><div style="max-height:210px;overflow:auto">'+set.map(x=>'<p>'+esc([x.title,x.date,x.isbn].filter(Boolean).join(' · '))+'</p>').join('')+'</div><div class="row"><button id="applyAll" class="primary">Aceptar todas las coincidencias mostradas</button><button id="cancelAll">Cancelar</button></div></article>';
   $('cancelAll').onclick=()=>$('bulkList').replaceChildren();
   $('applyAll').onclick=()=>run(async()=>{
    if(pub!==selected||!confirm('¿Completar '+set.length+' fichas de '+pub+' en el Maestro compartido?'))return;
    let total=0;for(let i=0;i<set.length;i+=250)total+=await rpc('accept',{pub,urls:set.slice(i,i+250).map(x=>x.url)});
    cache=null;if(typeof mcCatalogReads!=='undefined')mcCatalogReads.clear();if(window.MCMasterUI)window.MCMasterUI.catalogTime=0;
    await view('items');msg(total+' fichas validadas. Las restantes se mantienen en revisión.')
   })
  });
  $('mine').onclick=()=>run(async()=>{
   const pub=selected;if(!pub)throw Error('Indica la editorial');
   const saved=cache;let books=[];
   try{
    await catalog(pub);
    for(const x of await allStore('comics')){
     if(!allowed())throw Error('Sesión cerrada');
     if(norm(x.publisher)!==norm(pub)||x.status&& !['owned','collection','coleccion','en colección'].includes(String(x.status).toLowerCase()))continue;
     const series=x.catalogHeader||x.series,issueNr=x.issueNr||x.issue;
     if(!series||!issueNr)continue;
     const b={publisher:pub,series,issueNr,title:x.title||series+' · '+issueNr};
     for(const k of ['isbn','authors','format','pages','volume','publicationDate','startYear','edition'])if(typeof x[k]==='string'&&x[k])b[k]=x[k];
     if(!matches(b).length)books.push(b);
    }
   }finally{cache=saved}
   if(!books.length){msg('No hay fichas nuevas para revisar en esa editorial.');return}
   if(!confirm('Añadir '+books.length+' referencias bibliográficas a la bandeja privada de '+pub+'?'))return;
   let n=0;for(let i=0;i<books.length;i+=50)n+=await rpc('import',{books:books.slice(i,i+50)});
   await view('items');msg(n+' fichas añadidas para revisión.');
  });
  $('import').onclick=()=>run(async()=>{
    const file=$('file').files[0];if(!file||file.size>3000000)throw Error('Selecciona un archivo de hasta 3 MB');
    const raw=(await file.text()).trim();let books;
    if(file.name.toLowerCase().endsWith('.json')){const obj=JSON.parse(raw);books=obj.items||obj}
    else{
     const lines=raw.split(/\r?\n/).filter(Boolean);
     const cells=line=>line.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(x=>x.trim().replace(/^"|"$/g,'').replace(/""/g,'"'));
     const keys=cells(lines.shift());books=lines.map(line=>{const values=cells(line);if(values.length!==keys.length)throw Error('Revisa las columnas del CSV');return Object.fromEntries(keys.map((k,i)=>[k,values[i]]))})
    }
    if(!Array.isArray(books)||!books.length||books.some(b=>!['publisher','title','series','issueNr'].every(k=>String(b?.[k]??'').trim())))throw Error('Faltan campos obligatorios.');
    let n=0;for(let i=0;i<books.length;i+=50)n+=await rpc('import',{books:books.slice(i,i+50)});
    directory=[];selected=books[0].publisher.trim();$('filterPub').value='';await view('items');msg(n+' fichas añadidas para revisión de '+books.length+'.')
  });
  const timer=setInterval(()=>{if(!d.open||!allowed()){clearInterval(timer);return}if(!pending&&board&&stats?.active)counts().catch(()=>msg('No se pudo actualizar. Pulsa Actualizar.'))},30000);
  d.addEventListener('close',()=>{clearInterval(timer);d.remove();if(dialog===d)dialog=null},{once:true});
  display(true);run(counts);
 }
 window.addEventListener('storage',init);setInterval(init,5000);init()
})();