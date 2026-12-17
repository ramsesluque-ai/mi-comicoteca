'use strict';
(()=>{
 const preview=new URLSearchParams(location.search).get('avance');
 const phase=preview==='fondos'?3:preview==='libro'?2:1;
 const clean=v=>String(v??'').trim();
 const field=v=>/^(sin (datos?|identificar|editorial|cabecera|título)|desconocid[oa]|s\/n|—|-|n\/a)$/i.test(clean(v))?'':clean(v);
 const title=x=>field(x.catalogHeader)||field(x.series);
 const number=x=>clean(x.issueNr)||clean(x.issue);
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
  if(!number(x)&&!field(x.title)&&!/tomo único|one.shot/i.test(x.format||''))missing.push('número o título');
  return missing;
 }
 const source=x=>x.coverUrl||x.imageUrl||x.cover||x.image;
 function group(rows){
  const map=new Map();
  for(const x of rows){
   if(x.status!=='In Collection')continue;
   const k=mcSeriesCollectionKey(x);
   if(!map.has(k))map.set(k,{name:title(x)||'Sin cabecera',meta:[field(x.publisher)||'Sin editorial',x.volume,x.stage,x.startYear].filter(Boolean).join(' · '),items:[]});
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
  const rows=(await allStore('comics')).filter(x=>x.status==='In Collection');
  const list=group(rows),a=stats(rows),selected=new Set();
  const d=document.createElement('dialog');d.id='mcEdition';d.setAttribute('aria-label','Mi colección');
  d.innerHTML=`<header><strong>MI COMICTECA</strong><button class="btn" data-close aria-label="Cerrar">×</button></header>
   <div class="edBody"><div class="edTabs"><button class="btn" data-val>Valoración</button>${phase>=2?'<button class="btn" data-book>Libro de colección</button>':''}</div>
   <section data-intro></section><input type="search" placeholder="Buscar por colección o editorial" aria-label="Buscar por colección o editorial">
   <label data-filter><input type="checkbox"> Solo pendientes de valorar</label><div data-list></div><button class="btn" data-more>Mostrar más</button></div>`;
  const q=s=>d.querySelector(s),box=q('[data-list]'),intro=q('[data-intro]');
  let limit=40,expanded=-1,shown=30;
  function paint(){
   const term=q('[type=search]').value.toLowerCase(),pending=!book&&q('[type=checkbox]').checked;
   const indices=list.map((g,i)=>i).filter(i=>(!pending||list[i].stats.missing)&&(list[i].name+' '+list[i].meta).toLowerCase().includes(term));
   q('[data-more]').hidden=indices.length<=limit;
   box.innerHTML=indices.slice(0,limit).map(i=>{
    const g=list[i],s=g.stats,missing=g.items.length-g.valid.length;
    return `<article>${book?'<input type="checkbox" aria-label="Incluir '+esc(g.name)+'" data-pick="'+i+'" '+(selected.has(i)?'checked ':'')+(!g.valid.length?'disabled':'')+'>':''}
     <button class="edRow" data-group="${i}" aria-expanded="${expanded===i}"><span><b>${esc(g.name)}</b><small>${esc(g.meta)}</small></span>
     <span>${book?g.valid.length+' de '+g.items.length+' aptas':value(s.total)}<small>${book?(missing?missing+' por completar · ':'')+g.art.length+' con portada registrada':s.count+' valoradas · '+s.missing+' pendientes'} ${expanded===i?'▴':'▾'}</small></span></button>
     ${expanded===i?detail(g,pending):''}</article>`;
   }).join('')||'<p>No hay ejemplares para esta selección.</p>';
   if(book)update();
  }
  function detail(g,pending){
   const items=pending?g.items.filter(x=>!cash(x.estimated)):g.items;
   return '<div class="edIssues">'+items.slice(0,shown).map(x=>{
    const info=book?(gaps(x).join(', ')||'Apta'):[value(cash(x.estimated)),cash(x.paid)?'Coste '+euros(cash(x.paid)):''].filter(Boolean).join(' · ');
    return '<button data-id="'+esc(x.id)+'"><span>'+esc(label(x))+'</span><span>'+esc(info)+' ›</span></button>';
   }).join('')+(items.length>shown?'<button data-next>Más ejemplares</button>':'')+'</div>';
  }
  function update(){
   const picks=[...selected].map(i=>list[i]),n=picks.reduce((t,g)=>t+g.valid.length,0);
   q('[data-build]').disabled=!n;
   q('[data-count]').textContent=picks.length+' colecciones · '+n+' fichas · '+picks.reduce((t,g)=>t+g.items.length-g.valid.length,0)+' omitidas';
  }
  function tab(next){
   book=!!next&&phase>=2;expanded=-1;limit=40;
   q('[data-filter]').hidden=book;
   q('[data-val]').classList.toggle('primary',!book);q('[data-book]')?.classList.toggle('primary',book);
   intro.innerHTML=book?`<h2>Tu biblioteca en un libro</h2><p>Elige las colecciones. Cada ficha necesita cabecera, editorial y número o título. Pulsa una colección para revisar las fichas. Se omiten las incompletas.</p>
    <p>Recomendamos portada, fecha, guion y dibujo. Sin imagen disponible se usa una ficha tipográfica. No se incluyen precios ni notas privadas.</p>
    <label>Título del libro<input data-name maxlength="64" value="Mi biblioteca de cómics"></label>
    <label>Nombre en cubierta (opcional)<input data-owner maxlength="54" placeholder="Colección de…"></label>
    <div class="edTabs"><button class="btn primary" data-build>Preparar libro</button><button class="btn" data-clear>Limpiar selección</button></div><small data-count></small>`:
    `<h2>Valor de tu colección</h2><h3>${value(a.total)}</h3><p>${a.count} de ${rows.length} ejemplares valorados · ${a.missing} pendientes</p>
    <progress max="${rows.length||1}" value="${a.count}"></progress>
    <p>${a.matched?'En '+a.matched+' ejemplares con ambos importes, pagaste '+euros(a.paid)+' y estimas '+euros(a.paid+a.delta)+'. Diferencia <b>'+euros(a.delta)+'</b>.':'Añade el precio pagado y el valor estimado para compararlos.'}</p>
    <p>Se suman tus estimaciones positivas. Los importes vacíos o a cero quedan pendientes. No se consultan precios de mercado. Abre una colección y pulsa un ejemplar para editarlo.</p>`;
   paint();
  }
  d.onclose=()=>d.remove();
  q('[type=search]').oninput=()=>{limit=40;paint()};q('[type=checkbox]').onchange=paint;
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
   if('clear'in z){selected.clear();paint()}
   if('build'in z)MCBook.prepare(list.filter((_,i)=>selected.has(i)),q('[data-name]').value.trim()||'Mi biblioteca de cómics',q('[data-owner]').value.trim());
  };
  document.body.append(d);tab(book);d.showModal();
 }
 window.MCEditions={phase,open,summary,stats,group,gaps,number,source};
})();
