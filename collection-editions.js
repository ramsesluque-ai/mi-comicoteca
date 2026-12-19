'use strict';
(()=>{
 const preview=new URLSearchParams(location.search).get('avance');
 const phase=preview==='fondos'?3:2;
 const clean=v=>String(v??'').trim();
 const field=v=>/^(sin (datos?|identificar|editorial|cabecera|título)|desconocid[oa]|s\/n|—|-|n\/a)$/i.test(clean(v))?'':clean(v);
 const title=x=>field(x.catalogHeader)||field(x.series);
 const number=x=>field(x.issueNr)||field(x.issue);
 function bibliography(x){
  const a=x.authors||{};
  const names=(...v)=>v.map(n=>field(Array.isArray(n)?n.join(', '):n)).find(n=>n&&!/^(?:sin (?:sinopsis|argumento|datos|autor|fecha|guion|dibujo|especificar|asignar)|pendiente|no disponible|unknown|\?+|\[object Object\])$/i.test(n))||'';
  const date=names(x.publicationDate,x.publication_date);
  const iso=date.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:T.*)?$/);
  let published='';
  if(iso&&+iso[1]>0){
   const year=+iso[1],month=+(iso[2]||1),day=+(iso[3]||1);
   const d=new Date(year,month-1,day);
   if(d.getFullYear()===year&&d.getMonth()===month-1&&d.getDate()===day)
    published=d.toLocaleDateString('es-ES',{year:'numeric',...(iso[2]?{month:'long'}:{}),...(iso[3]?{day:'numeric'}:{})});
  }else if(/^(?:\d{1,2}[./-])?(?:0?[1-9]|1[0-2])[./-]\d{4}$/.test(date)||/^(?:\d{1,2} (?:de )?)?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre) (?:de )?\d{4}$/i.test(date))published=date;
  return {published,colorist:names(a.colorist,a.colorista,x.colorist,x.colorista),inker:names(a.inker,a.entintador,x.inker,x.entintador),mono:/^(?:blanco y negro|b\s*[&/y]\s*n|byn|b&w|black and white)$/i.test(clean(x.color)),writer:names(a.writer,a.guionista,x.writer,x.guionista),artist:names(a.artist,a.dibujante,a.dibujantes,a.penciller,x.artist,x.dibujante),synopsis:names(x.synopsis??x.summary??x.sinopsis).replace(/\s+/g,' ')};
 }
 const cash=v=>{
  const s=clean(v).replace(/[€\s]/g,'');
  const n=Number(s.includes(',')?s.replace(/\./g,'').replace(',','.'):s);
  return Number.isFinite(n)&&n>0?Math.round(n*100):0;
 };
 function stats(rows){
  const a={total:0,count:0,matched:0,paid:0,delta:0,missing:0};
  for(const x of rows){
   const v=cash(x.estimated),p=cash(x.paid);
   if(!v){a.missing++;continue}
   a.total+=v;a.count++;
   if(p){a.matched++;a.paid+=p;a.delta+=v-p}
  }
  return a;
 }
 function gaps(x){
  const missing=[];
  if(!title(x))missing.push('cabecera');
  if(!field(x.publisher))missing.push('editorial');
  if(!number(x)&&!field(x.title))missing.push('número o título');
  const b=bibliography(x);
  if(!b.published)missing.push('fecha de publicación');
  const stories=Array.isArray(x.bookStories)&&x.bookStories.length?x.bookStories.map(t=>bibliography({...t,color:x.color,synopsis:t.plot||t.synopsis})):[b];
  for(const [key,name] of [['writer','guionista'],['artist','dibujante'],['colorist','colorista'],['synopsis','argumento']]){
   if(key==='colorist'&&b.mono)continue;
   if(stories.some(t=>!t[key]))missing.push(name);
  }
  return missing;
 }
 const source=x=>x.coverUrl||x.imageUrl||x.cover||x.image;
 function publisherKey(v){
  const k=clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  return ['forum','comicsforum','planetadeagostini','planetadeagostinicomics','forumplanetadeagostini'].includes(k)?'forum':k||clean(v);
 }
 function group(rows){
  const map=new Map();
  for(const x of rows){
   if(x.status!=='In Collection')continue;
   const k=mcSeriesCollectionKey(x);
   if(!map.has(k))map.set(k,{publisher:field(x.publisher),name:title(x)||'Sin cabecera',meta:[field(x.publisher)||'Sin editorial',x.volume,x.stage,x.startYear].filter(Boolean).join(' · '),items:[]});
   map.get(k).items.push(x);
  }
  return [...map.values()].map(g=>{
   g.items.sort((a,b)=>number(a).localeCompare(number(b),'es',{numeric:true}));
   g.valid=g.items.filter(x=>!gaps(x).length);
   g.art=g.valid.filter(x=>x.coverKey||source(x));
   g.stats=stats(g.items);return g;
  }).sort((a,b)=>a.name.localeCompare(b.name,'es')||a.meta.localeCompare(b.meta,'es'));
 }
 const euros=c=>money(c/100);
 const value=c=>c?euros(c):'Sin valorar';
 const label=x=>[number(x)&&'N.º '+number(x),x.title].filter(Boolean).join(' · ')||'Sin identificar';
 function summary(rows){
  const a=stats(rows);
  return '<button onclick="MCEditions.open()"><span>Valor estimado</span><b>'+value(a.total)+'</b><small>'+a.count+' de '+rows.length+' · Ver detalle</small></button>';
 }
 async function open(book=false){
  if(document.getElementById('mcEdition'))return;
  let rows;
  try{rows=(await allStore('comics')).filter(x=>x.status==='In Collection'&&!x.deleted)}
  catch{alert('No se pudo leer tu colección. Espera a que termine la sincronización e inténtalo de nuevo.');return}
  if(document.getElementById('mcEdition'))return;
  const list=group(rows),a=stats(rows),selected=new Set();
  const publishers=new Map();
  list.forEach((g,i)=>{
   const key=g.publisher.toLocaleLowerCase('es');if(!key)return;
   if(!publishers.has(key))publishers.set(key,{name:g.publisher,ids:[]});
   publishers.get(key).ids.push(i);
  });
  const choices=[...publishers.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'));
  let publisher=null;
  const editorial=()=>book&&q('[data-mode]').value==='publisher';
  const d=document.createElement('dialog');d.id='mcEdition';d.setAttribute('aria-label','Mi colección');
  d.innerHTML=`<header><strong>MI COMICTECA</strong><button class="btn" data-close aria-label="Cerrar">×</button></header>
   <div class="edBody"><div class="edTabs"><button class="btn" data-val>Valoración</button>${phase>=2?'<button class="btn" data-book>Catálogo PDF</button>':''}</div>
   <section data-intro></section><input type="search" placeholder="Buscar por colección o editorial" aria-label="Buscar por colección o editorial">
   <label data-filter><input type="checkbox"> Solo pendientes de valorar</label><div data-list></div><button class="btn" data-more>Mostrar más</button></div>`;
  const q=s=>d.querySelector(s),box=q('[data-list]'),intro=q('[data-intro]');
  let limit=40,expanded=-1,shown=30;
  function paint(){
   const term=q('[type=search]').value.toLowerCase(),pending=!book&&q('[data-filter] input').checked;
   const indices=(editorial()?(publisher?.ids||[]):list.map((g,i)=>i)).filter(i=>(!book||!q('[data-missing]').checked||list[i].items.length>list[i].valid.length)&&(!pending||list[i].stats.missing)&&(list[i].name+' '+list[i].meta).toLowerCase().includes(term));
   q('[data-more]').hidden=indices.length<=limit;
   box.innerHTML=indices.slice(0,limit).map(i=>{
    const g=list[i],s=g.stats,missing=g.items.length-g.valid.length;
    return `<article>${book&&!editorial()?'<input type="checkbox" aria-label="Incluir '+esc(g.name)+'" data-pick="'+i+'" '+(selected.has(i)?'checked ':'')+(publisher?'disabled':'')+'>':''}
     <button class="edRow" data-group="${i}" aria-expanded="${expanded===i}"><span><b>${esc(g.name)}</b><small>${esc(g.meta)}</small></span>
     <span>${book?g.valid.length+' de '+g.items.length+' completas':value(s.total)}<small>${book?(missing?missing+' por completar · ':'')+g.items.filter(x=>x.coverKey||source(x)).length+' con portada registrada':s.count+' valoradas · '+s.missing+' pendientes'} ${expanded===i?'▴':'▾'}</small></span></button>
     ${expanded===i?detail(g,pending):''}</article>`;
   }).join('')||'<p>No hay ejemplares para esta selección.</p>';
   if(book)update();
  }
  function detail(g,pending){
   const items=book&&q('[data-missing]').checked?g.items.filter(x=>gaps(x).length):pending?g.items.filter(x=>!cash(x.estimated)):g.items;
   return (book?'':'<p style="padding:8px 12px">Valoración por ventas · '+esc(MCGrades.overview(g.items))+'</p>')+'<div class="edIssues">'+items.slice(0,shown).map(x=>{
    const info=book?(gaps(x).join(', ')||'Apta · con argumento'):[x.condition||'Sin evaluar','Manual · '+value(cash(x.estimated)),MCGrades.report(x),cash(x.paid)?'Coste '+euros(cash(x.paid)):''].filter(Boolean).join(' · ');
    return '<button data-id="'+esc(x.id)+'"><span>'+esc(label(x))+'</span><span>'+esc(info)+' ›</span></button>';
   }).join('')+(items.length>shown?'<button data-next>Más ejemplares</button>':'')+'</div>';
  }
  function update(){
   const picks=[...selected].map(i=>list[i]),n=picks.reduce((t,g)=>t+g.valid.length,0);
   const missing=picks.reduce((t,g)=>t+g.items.length-g.valid.length,0);
   const total=n+(q('[data-strict]').checked?0:missing);
   q('[data-build]').disabled=!total;
   q('[data-count]').textContent=!rows.length?'Aún no tienes cómics en tu colección.':!picks.length?(editorial()?'Selecciona una editorial.':'Marca una o varias colecciones en la lista inferior.'):picks.length+(picks.length===1?' colección · ':' colecciones · ')+total+(total===1?' ficha para imprimir':' fichas para imprimir')+(missing?' · '+missing+(q('[data-strict]').checked?' excluidas por falta de datos':' con datos pendientes'):'');
  }
  function tab(next){
   publisher=null;selected.clear();q('[type=search]').value='';book=!!next&&phase>=2;expanded=-1;limit=40;
   q('[data-filter]').hidden=book;
   q('[data-val]').classList.toggle('primary',!book);q('[data-book]')?.classList.toggle('primary',book);
   intro.innerHTML=book?`<h2>Mi catálogo PDF</h2>
    <label>Crear catálogo por<select data-mode><option value="collection">Colección</option><option value="publisher">Editorial completa</option></select></label>
    <label data-house hidden>Editorial<select data-publisher><option value="">Selecciona una editorial</option>${choices.map((p,i)=>'<option value="'+i+'">'+esc(p.name)+' ('+p.ids.length+(p.ids.length===1?' colección':' colecciones')+')</option>').join('')}</select></label>
    <p>Incluye solo tus ejemplares. Los datos desconocidos se indican en la vista previa. Pulsa una colección para revisar las fichas.</p>
    <label><input type="checkbox" data-strict> Incluir solo fichas completas</label>
    <label><input type="checkbox" data-text> Sin imágenes para una vista previa rápida</label>
    <label><input type="checkbox" data-missing> Ver solo fichas incompletas</label>
    <label>Título del libro<input data-name maxlength="64" placeholder="Automático según tu selección"></label>
    <label>Nombre en cubierta (opcional)<input data-owner maxlength="54" placeholder="Colección de…"></label>
    <div class="edTabs"><button class="btn primary" data-build>Vista previa del PDF</button><button class="btn" data-clear>Limpiar selección</button></div><small data-count></small>`:
    `<h2>Estimaciones guardadas</h2><h3>${value(a.total)}</h3><p>${a.count} de ${rows.length} ejemplares valorados · ${a.missing} pendientes</p>
    <progress max="${rows.length||1}" value="${a.count}"></progress>
    <p>${a.matched?'En '+a.matched+' ejemplares con ambos importes, pagaste '+euros(a.paid)+' y estimas '+euros(a.paid+a.delta)+'. Diferencia <b>'+euros(a.delta)+'</b>.':'Añade el precio pagado y el valor estimado para compararlos.'}</p>
    <p>Valoración por ventas · ${esc(MCGrades.overview(rows))}</p><p>Se suman los valores guardados. Puedes calcular la mediana de ventas comparables en cada ficha. Los importes vacíos o a cero quedan pendientes. No se consultan precios de mercado. Abre una colección y pulsa un ejemplar para editarlo.</p>`;
   paint();
  }
  d.onclose=()=>d.remove();
  q('[type=search]').oninput=()=>{limit=40;paint()};q('[type=checkbox]').onchange=paint;
  function choose(value){
   publisher=value===''?null:choices[Number(value)];
   selected.clear();publisher?.ids.forEach(i=>selected.add(i));
   q('[type=search]').value='';q('[data-missing]').checked=false;
   expanded=-1;limit=40;paint();
  }
  d.onchange=e=>{
   if(e.target.matches('[data-mode]')){q('[data-house]').hidden=!editorial();q('[data-publisher]').value='';choose('')}
   if(e.target.matches('[data-strict]'))update();
   if(e.target.matches('[data-publisher]'))choose(e.target.value);
   if(e.target.matches('[data-missing]')){limit=40;paint()}
  };
  d.onclick=e=>{
   const b=e.target.closest('button,input');if(!b)return;
   const z=b.dataset;
   if('close'in z)d.close();
   if('book'in z||'val'in z)tab('book'in z);
   if('more'in z){limit+=40;paint()}
   if('group'in z){expanded=expanded===+z.group?-1:+z.group;shown=30;paint()}
   if('next'in z){shown+=30;paint()}
   if('id'in z){d.close();editComic(z.id)}
   if('pick'in z){if(b.checked)selected.add(+z.pick);else selected.delete(+z.pick);update()}
   if('clear'in z){q('[data-publisher]').value='';choose('')}
   if('build'in z){
    const groups=list.filter((_,i)=>selected.has(i)).map(g=>({...g,valid:q('[data-strict]').checked?g.valid:g.items})).filter(g=>g.valid.length);
    const name=q('[data-name]').value.trim();
    const fallback=publisher?.name||(groups.length===1?groups[0].name:'Mi biblioteca de cómics');
    MCBook.prepare(groups,name||fallback,q('[data-owner]').value.trim(),q('[data-text]').checked);
   }
  };
  document.body.append(d);tab(book);d.showModal();
 }
 function addBookLink(){
  const collections=document.querySelector('.nav button[data-v="series"]');
  if(!collections||document.getElementById('mcBookNav'))return;
  const link=document.createElement('button');
  link.id='mcBookNav';link.type='button';link.innerHTML='<svg aria-hidden="true" width="20" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 2h10l5 5v15H5zM14 2v6h6"/><path d="M8 12h9M8 16h7"/></svg>Mi catálogo PDF';
  link.setAttribute('aria-haspopup','dialog');
  link.addEventListener('click',e=>{e.stopImmediatePropagation();open(true)},true);
  collections.parentElement.append(link);
 }
 window.MCEditions={phase,open,summary,stats,group,gaps,publisherKey,number,source,bibliography};
 if(typeof document==='undefined')return;
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',addBookLink,{once:true});
 else addBookLink();
})();
