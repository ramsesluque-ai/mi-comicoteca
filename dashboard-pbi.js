'use strict';
(function(){
  // Una campaña por entrada. El cierre anterior de la revista sigue vigente.
  const magazineKey=()=> 'mc:magazine:ucway:closed:'+(typeof MC_ACCOUNT_ID==='string'&&MC_ACCOUNT_ID||'guest');
  const revista='https://fliphtml5.com/home/ucway';
  const campaigns=[
    {theme:'revista',link:revista,label:'Revista amiga',title:'Universos <i>y</i> Multiversos',description:'N.º 13 · Especial Doomsday',action:'Leer revista ↗'},
    {theme:'escaner',route:'scanner',label:'Mi Comicteca',title:'¿Ya tienes ese cómic?',description:'Escanea el código de barras y consulta tu colección.',action:'Escanear'}
  ];
  let magazineClosed=false,position=0,paused=false;
  const interval=120000;
  // El Dashboard puede reconstruirse durante una sincronización.
  // El plazo pertenece a la campaña, no al nodo que la muestra.
  let nextChange=0;
  function campaignHtml(item){
    const tag=item.route?'button':'a';
    const target=item.route?'type="button" data-promo-route="'+item.route+'"':'href="'+item.link+'" target="_blank" rel="noopener noreferrer"';
    return `<${tag} class="mc-ad mc-ad-${item.theme}" ${target}>
      <span class="mc-ad-art" aria-hidden="true"></span>
      <span class="mc-ad-copy"><span>${item.label}</span><strong>${item.title}</strong><small>${item.description}</small><b class="mc-ad-mobile" aria-hidden="true">${item.action}</b></span>
      <span class="mc-ad-action">${item.action}</span>
    </${tag}>`;
  }
  function magazineBanner(){
    if(magazineClosed||!campaigns.length||typeof current==='undefined'||current!=='dashboard')return '';
    try{if(localStorage.getItem(magazineKey())==='1')return ''}catch{}
    return `<mc-spot class="mc-mag" role="region" aria-label="Destacados de Mi Comicteca">
      <div class="mc-ad-slot">${campaignHtml(campaigns[position])}</div>
      <div class="mc-ad-tools"><button type="button" aria-label="Cerrar todos los anuncios" title="Cerrar anuncios" data-close-magazine>×</button>
      ${campaigns.length>1?'<button type="button" data-pause-spot></button>':''}</div>
    </mc-spot>`;
  }
  if(window.customElements&&!customElements.get('mc-spot')){
    customElements.define('mc-spot',class extends HTMLElement{
      connectedCallback(){
        // El parser puede conectar el elemento antes de crear sus hijos.
        queueMicrotask(()=>{
          if(!this.isConnected||this.timer||campaigns.length<2)return;
          const control=this.querySelector('[data-pause-spot]');
          if(!control)return;
          const update=()=>{
            control.textContent=paused?'▶':'Ⅱ';
            control.title=paused?'Reanudar rotación':'Pausar rotación';
            control.setAttribute('aria-label',control.title);
          };
          const slot=this.querySelector('.mc-ad-slot');
          if(!slot)return;
          const schedule=()=>{
            clearTimeout(this.timer);
            this.timer=null;
            if(paused||!this.isConnected)return;
            if(!nextChange)nextChange=Date.now()+interval;
            this.timer=setTimeout(advance,Math.max(0,nextChange-Date.now()));
          };
          const advance=()=>{
            if(!this.isConnected||paused)return;
            if(current!=='dashboard'||document.hidden||slot.matches(':active')||slot.querySelector(':focus-visible')){
              // No retirar el enlace bajo el foco del teclado ni perder un ciclo entero.
              this.timer=setTimeout(advance,1000);
              return;
            }
            if(Date.now()>=nextChange){
              position=(position+1)%campaigns.length;
              nextChange=Date.now()+interval;
              slot.innerHTML=campaignHtml(campaigns[position]);
            }
            schedule();
          };
          control.onclick=()=>{
            paused=!paused;
            nextChange=0;
            update();
            schedule();
          };
          update();
          schedule();
        });
      }
      disconnectedCallback(){
        clearTimeout(this.timer);this.timer=null;
        if(current!=='dashboard'||magazineClosed)nextChange=0;
      }
    });
  }
  document.addEventListener('click',event=>{
    const banner=event.target.closest?.('[data-close-magazine]')?.closest('.mc-mag');
    if(!banner){
      const target=event.target.closest?.('.mc-mag [data-promo-route]');
      if(target)document.querySelector('.nav [data-v="'+target.dataset.promoRoute+'"]')?.click();
      return;
    }
    magazineClosed=true;
    try{localStorage.setItem(magazineKey(),'1')}catch{}
    banner.remove();
  });
  function friends(){
    return head('Amigos de Mi Comicteca','Revistas y proyectos que comparten nuestra pasión por el cómic.')+`
      <div class="mc-friends">
        <article class="panel"><div class="mc-friend-cover" role="img" aria-label="Universos y Multiversos, edición de diciembre"></div>
        <div><b class="mc-ad-label">Revista amiga</b><h2>Universos y Multiversos</h2>
        <p>Revista digital de cómics, cine, series y videojuegos.</p>
        <p><strong>N.º 13 · Diciembre</strong><br>Especial Doomsday</p>
        <a class="mc-ad-action" href="${revista}" target="_blank" rel="noopener noreferrer">Leer la revista ↗</a></div></article>
        <section class="panel"><h2>¿Quieres colaborar?</h2>
        <p>Si tienes una tienda de cómics, una revista, un canal o un pódcast, cuéntanos qué haces y cómo podemos colaborar.</p>
        <a class="btn" href="mailto:contacto@micomicteca.es?subject=Colaboraci%C3%B3n%20con%20Mi%20Comicteca">Quiero colaborar</a></section>
      </div>`;
  }
  let drill=null,statsScope='collection';
  const scopeOptions=[['collection','En colección'],['wishlist','Wishlist'],['all','Todos']];
  function scopeRows(rows,scope=statsScope){return scope==='all'?rows:rows.filter(x=>x.status===(scope==='wishlist'?'On Wish List':'In Collection'));}
  function setScope(scope){if(!scopeOptions.some(([id])=>id===scope))return;statsScope=scope;drill=null;if(typeof render==='function')return render();}
  const fmt=n=>(Number(n)||0).toLocaleString('es-ES');
  function countBy(rows,fn){const m={};rows.forEach(x=>{const k=String(fn(x)||'Sin dato').trim()||'Sin dato';m[k]=(m[k]||0)+1});return Object.entries(m).sort((a,b)=>b[1]-a[1]);}
  function splitPeople(v){return String(v||'').split(/[,;|\/]+/).map(x=>x.trim()).filter(Boolean);}
  function countMulti(rows,fields){const m={};rows.forEach(x=>{const people=new Set();fields.forEach(f=>{if(typeof x[f]==='string')splitPeople(x[f]).forEach(k=>people.add(k));});const roles=x.authors;if(roles&&typeof roles==='object'){(Array.isArray(roles)?roles:Object.values(roles)).forEach(v=>{if(typeof v==='string')splitPeople(v).forEach(k=>people.add(k));else if(Array.isArray(v))v.forEach(entry=>{const name=typeof entry==='string'?entry:(entry&&typeof entry==='object'?(entry.name||entry.fullName||entry.nombre||''):'');splitPeople(name).forEach(k=>people.add(k));});else if(v&&typeof v==='object')splitPeople(v.name||v.fullName||v.nombre||'').forEach(k=>people.add(k));});}people.forEach(k=>m[k]=(m[k]||0)+1);});return Object.entries(m).sort((a,b)=>b[1]-a[1]);}
  function yearBand(y){const n=parseInt(y,10);if(!Number.isFinite(n))return 'Sin año';const d=Math.floor(n/10)*10;return d+'–'+(d+9);}
  function monthKey(v){const s=String(v||'');return /^\d{4}-\d{2}/.test(s)?s.slice(0,7):'';}
  function safeParam(value){return encodeURIComponent(value).replace(/'/g,'%27');}
  function bars(items,kind,limit=9){const a=items.slice(0,limit),mx=Math.max(1,...a.map(x=>x[1]));return a.map(([k,v])=>`<button class="pbi-bar-row" onclick="PbiDashboard.filter('${kind}','${safeParam(k)}')"><span class="pbi-label" title="${esc(k)}">${esc(k)}</span><span class="pbi-track"><i style="width:${Math.max(4,100*v/mx)}%"></i></span><b>${fmt(v)}</b></button>`).join('')+(items.length>limit?`<details class="pbi-all-groups"><summary>Ver los ${fmt(items.length)} grupos</summary>${bars(items.slice(limit),kind,items.length)}</details>`:'');}
  function collectionProgress(items){return items.slice(0,10).map(x=>{const pct=x.total?Math.min(100,Math.round(100*(x.total-x.missing)/x.total)):0,s=x.sample||{};return `<button class="pbi-progress-row" onclick="PbiDashboard.openCollection('${safeParam(x.key)}')"><span><b>${esc(s.catalogHeader||s.series||'Colección')}</b><small>${esc([s.publisher,s.volume,s.startYear].filter(Boolean).join(' · '))}</small></span><span class="pbi-progress ${pct>=100?'pbi-complete':pct>=75?'pbi-high':pct>=50?'pbi-medium':pct>=25?'pbi-low':'pbi-critical'}"><i style="width:${pct}%"></i></span><strong>${fmt(x.missing)} por conseguir · ${pct}%</strong></button>`}).join('');}
  function qualityCard(label,value,total,action){const pct=total?Math.round(value*100/total):0;return `<button class="pbi-quality" onclick="${action}"><span>${label}</span><b>${fmt(value)}</b><small>${pct}% del catálogo</small><i><em style="width:${pct}%"></em></i></button>`;}
  function monthBars(purchases){const m={};purchases.forEach(x=>{const k=monthKey(x.date);if(k)m[k]=(m[k]||0)+num(x.price)+num(x.shipping)});const a=Object.entries(m).sort((a,b)=>a[0].localeCompare(b[0])).slice(-12),mx=Math.max(1,...a.map(x=>x[1]));return `<div class="pbi-months">${a.map(([k,v])=>`<div title="${k}: ${money(v)}"><i style="height:${Math.max(5,100*v/mx)}%"></i><small>${k.slice(5)}</small></div>`).join('')||'<span class="muted">Sin compras fechadas</span>'}</div>`;}
  // Universe and protagonist are independent classifications. Historical
  // group values remain untouched and are never counted in either category.
  function universeName(x){
    return String(x.universe||'').trim()||'Sin identificar';
  }
  const edition=x=>window.MCSubjects?.edition(x)??x;
  const seriesKey=x=>typeof mcSeriesCollectionKey==='function'?mcSeriesCollectionKey(x):ckey({...edition(x),stage:''});
  function characterName(x){
    if(window.MCSubjects)return window.MCSubjects.label(x.character)||'Sin identificar';
    return String(x.character||'').trim()||'Sin identificar';
  }
  function drillRows(rows){
    if(!drill)return rows;
    return rows.filter(x=>drill.kind==='publisher'?String(x.publisher||'Sin dato').trim()===drill.value:drill.kind==='universe'?universeName(x)===drill.value:drill.kind==='author'?countMulti([x],['writer','writers','script','author','authors','artist','artists','penciller']).some(([name])=>name===drill.value):drill.kind==='decade'?yearBand(x.startYear||x.year)===drill.value:characterName(x)===drill.value);
  }
  function drillPanel(rows){
    if(!drill)return '';
    const selected=drillRows(rows),owned=selected.filter(x=>x.status==='In Collection'),wish=selected.filter(x=>x.status==='On Wish List');
    const secondary=drill.kind==='character'?countBy(selected,universeName):countBy(selected,characterName);
    const seriesMap=new Map();
    selected.forEach(x=>{const key=seriesKey(x);
      if(!seriesMap.has(key))seriesMap.set(key,{key,sample:edition(x),count:0,owned:0,wish:0});
      const g=seriesMap.get(key);g.count++;
      if(x.status==='In Collection')g.owned++;
      if(x.status==='On Wish List')g.wish++;});
    const series=[...seriesMap.values()].sort((a,b)=>b.count-a.count);
    const heading=({publisher:'Editorial',universe:'Universo',character:'Personaje',author:'Autor',decade:'Década'})[drill.kind]||'Filtro';
    const details=selected.map(x=>`<tr><td>${esc(x.publisher||'Sin dato')}</td><td>${esc(x.catalogHeader||x.series||'Sin cabecera')}</td><td>${esc(edition(x).volume||'—')}</td><td>${esc(x.issueNr??x.issue??x.number??'—')}</td><td>${esc(x.title||'Sin título acreditado')}</td><td>${esc(x.status==='In Collection'?'En colección':x.status==='On Wish List'?'Wishlist':x.status||'Sin estado')}</td></tr>`).join('');
    return `<section class="pbi-drill" aria-label="Desglose interactivo"><div class="pbi-drill-head"><div><small>DESGLOSE · ${heading}</small><h2>${esc(drill.value)}</h2><p>Explora los datos sin salir del dashboard. Las cifras reflejan los registros actuales.</p></div><button class="btn sm" onclick="PbiDashboard.clearDrill()">✕ Cerrar desglose</button></div>
      <div class="pbi-drill-kpis"><div><small>En colección</small><b>${fmt(owned.length)}</b></div><div><small>Wishlist</small><b>${fmt(wish.length)}</b></div><div><small>Colecciones</small><b>${fmt(series.length)}</b></div><div><small>Editoriales</small><b>${fmt(countBy(selected,x=>x.publisher).length)}</b></div></div>
      <div class="pbi-drill-grid"><div><h3>${drill.kind==='character'?'Universos':'Personajes'}</h3>${bars(secondary,drill.kind==='character'?'universe':'character',12)||'<p class="muted">Sin datos</p>'}</div><div><h3>Colecciones</h3>${series.map(item=>`<button type="button" class="pbi-drill-series pbi-series-link" onclick="PbiDashboard.openCollection('${safeParam(item.key)}')" title="Abrir colección"><span>${esc([item.sample.publisher,item.sample.catalogHeader||item.sample.series||'Sin cabecera',item.sample.volume?'Vol. '+item.sample.volume:'',item.sample.startYear].filter(Boolean).join(' · '))}<small>${fmt(item.owned)} en colección · ${fmt(item.wish)} wishlist</small><small>Universo: ${esc(universeName(item.sample))} · Personaje: ${esc(characterName(item.sample))}</small></span><b>${fmt(item.count)} ↗</b></button>`).join('')||'<p class="muted">Sin datos</p>'}</div></div>
      <details class="pbi-drill-table"><summary>Ver todos los ejemplares (${fmt(selected.length)})</summary><div class="pbi-drill-scroll"><table><thead><tr><th>Editorial</th><th>Cabecera</th><th>Volumen</th><th>N.º</th><th>Título</th><th>Estado</th></tr></thead><tbody>${details}</tbody></table></div></details>
    </section>`;
  }
  function clearDrill(){drill=null;if(typeof render==='function')return render();}
  function estimateCard(rows,total){
    if(typeof window.MCEditions?.summary==='function'){
      try{const html=window.MCEditions.summary(rows);if(html)return html}catch{}
    }
    const label=Number.isFinite(total)&&total>0?money(total):'Sin valorar';
    return '<button type="button" disabled><span>Valor estimado</span><b>'+label+'</b><small>Detalle no disponible</small></button>';
  }
  async function view(){
    const rows=await allStore('comics'),purchases=await allStore('purchases');
    const inc=rows.filter(x=>x.status==='In Collection'),wish=rows.filter(x=>x.status==='On Wish List');
    // Count distinct issue identities, not duplicate personal records. A collection is
    // only "complete" when a documented Maestro total exists.
    const master=await allStore('master');
    // Merge bibliographic classification for display only; never rewrite personal
    // records. Use curated titles only for missing classifications.
    const masterByIssue=new Map(),masterByCollection=new Map();
    const issueNumber=x=>String(x.issueNr??x.issue??x.number??'').trim();
    const issueIdentity=x=>ckey(x)+'|'+issueNumber(x);
    const fields=['universe','character','group'];
    master.forEach(x=>{
      // An unnumbered bibliographic entry must not impersonate every other
      // unnumbered entry in the same collection.
      if(issueNumber(x))masterByIssue.set(issueIdentity(x),x);
      const key=ckey(x),entry=masterByCollection.get(key)||{values:{},conflicts:new Set()};
      fields.forEach(field=>{
        const value=String(x[field]||'').trim();
        if(!value)return;
        if(entry.values[field]&&entry.values[field]!==value)entry.conflicts.add(field);
        else if(!entry.values[field])entry.values[field]=value;
      });
      masterByCollection.set(key,entry);
    });
    // Only inherit a series-wide label when every documented nonempty label
    // agrees; conflicting classifications must remain unassigned.
    masterByCollection.forEach((entry,key)=>{
      const safe={};
      fields.forEach(field=>safe[field]=entry.conflicts.has(field)?'':(entry.values[field]||''));
      masterByCollection.set(key,safe);
    });
    const classifiedRows=rows.map(x=>{
      const exact=issueNumber(x)?(masterByIssue.get(issueIdentity(x))||{}):{};
      const series=masterByCollection.get(ckey(x))||{};
      const personal=window.MCSubjects?.enrich(x)??x;
      return {...x,
        universe:String(personal.universe||'').trim()||String(exact.universe||'').trim()||series.universe||'',
        character:String(personal.character||'').trim()||String(exact.character||'').trim()||series.character||'',
        group:String(x.group||'').trim()||String(exact.group||'').trim()||series.group||'',
        // Bibliographic author credits belong to the exact issue. Enrich the
        // dashboard view only; never persist them into the user's collection.
        ...Object.fromEntries(['writer','writers','script','author','authors','artist','artists','penciller'].map(field=>[field,x[field]??exact[field]??'']))
      };
    });
    const names=new Map();
    for(const row of classifiedRows){
      const name=characterName(row);
      if(name==='Sin identificar')continue;
      const key=name.toLocaleLowerCase('es');
      if(!names.has(key))names.set(key,name);
      row.character=names.get(key);
    }
    const scoped=scopeRows(classifiedRows);
    // Personal collection progress: only wishlist issues are missing.
    // The shared Maestro is NOT the user's purchase checklist.
    const collections=new Map();
    const issueKey=x=>String(x.issueNr??x.issue??x.number??'').trim();
    rows.forEach((x,index)=>{
      if(!['In Collection','On Wish List'].includes(x.status))return;
      const key=seriesKey(x);
      if(!collections.has(key))collections.set(key,{key,sample:edition(x),owned:new Set(),wishlist:new Set()});
      const item=collections.get(key);
      const number=issueKey(x);
      // Use a stable record identity when no issue number is present.
      const identity=number?'n:'+number:'id:'+String(x.id??index);
      if(x.status==='In Collection')item.owned.add(identity);
      else item.wishlist.add(identity);
    });
    const cs=[...collections.values()].map(x=>{
      const missing=[...x.wishlist].filter(id=>!x.owned.has(id)).length;
      return {...x,have:x.owned.size,missing,total:x.owned.size+missing};
    });
    const complete=cs.filter(x=>x.missing===0).length,incomplete=cs.length-complete;
    const pct=cs.length?Math.round(100*complete/cs.length):0;
    const estimated=inc.reduce((s,x)=>s+num(x.estimated),0),now=new Date(),mk=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0'),monthPurchases=purchases.filter(x=>monthKey(x.date)===mk),monthSpend=monthPurchases.reduce((s,x)=>s+num(x.price)+num(x.shipping),0);
    const pubs=countBy(scoped,x=>x.publisher),characters=countBy(scoped,characterName),universes=countBy(scoped,universeName),authors=countMulti(scoped,['writer','writers','script','author','authors','artist','artists','penciller']),decades=countBy(scoped,x=>yearBand(x.startYear||x.year));
    const recent=[...purchases].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,6),progress=cs.filter(x=>x.missing>0).sort((a,b)=>a.missing-b.missing||b.have-a.have||String(a.key).localeCompare(String(b.key)));
    const noCover=inc.filter(x=>!(x.coverKey||x.cover||x.coverUrl||x.image||x.imageUrl)).length,noIsbn=inc.filter(x=>!(x.isbn||x.ISBN)).length,lowQuality=inc.filter(x=>String(x.quality||'').toLowerCase().includes('baj')||String(x.condition||'').toLowerCase().includes('poor')).length;
    return head('Dashboard','Centro de control interactivo de tu comicoteca.',`${window.MCEditions?.phase>=2?'<button class="btn" onclick="MCEditions.open(true)">Libro de colección</button>':''}<button class="btn primary" onclick="editComic()">+ Añadir cómic</button>`)+`<div class="pbi-shell">
      <div class="pbi-kpis">
        <button onclick="PbiDashboard.goto('catalog','In Collection')"><span>En colección</span><b>${fmt(inc.length)}</b><small>Cómics registrados</small></button>
        <button onclick="PbiDashboard.goto('wishlist')"><span>Wishlist</span><b>${fmt(wish.length)}</b><small>Pendientes / deseados</small></button>
        <button onclick="PbiDashboard.goto('series')"><span>Colecciones</span><b>${fmt(cs.length)}</b><small>${fmt(complete)} completas · ${fmt(incomplete)} incompletas · ${fmt(incomplete)} con números en wishlist</small></button>
        <button onclick="PbiDashboard.goto('series')"><span>Completitud</span><b>${fmt(complete)} / ${fmt(cs.length)}</b><small>${pct}% de colecciones sin números pendientes en wishlist</small></button>
        ${estimateCard(inc,estimated)}
        <button onclick="PbiDashboard.goto('purchases')"><span>Compras del mes</span><b>${fmt(monthPurchases.length)}</b><small>${money(monthSpend)} este mes</small></button>
      </div>
      ${magazineBanner()}
      <div class="pbi-stats-scope"><div><b>Estadísticas del catálogo</b><small>${fmt(scoped.length)} fichas · ${scopeOptions.find(([id])=>id===statsScope)[1]}</small></div><div class="pbi-scope-buttons" role="group" aria-label="Ámbito de las estadísticas">${scopeOptions.map(([id,label])=>`<button type="button" class="btn sm ${statsScope===id?'primary':''}" aria-pressed="${statsScope===id}" onclick="PbiDashboard.setScope('${id}')">${label}</button>`).join('')}</div></div>
      ${drillPanel(scoped)}
      <div class="pbi-grid pbi-grid-3">
        <section class="pbi-panel"><div class="pbi-title"><b>Editoriales</b><span>Clic para filtrar</span></div>${bars(pubs,'publisher')||'<div class="muted">Sin datos</div>'}</section>
        <section class="pbi-panel"><div class="pbi-title"><b>Personajes</b><span>Según la ficha y la cabecera</span></div>${bars(characters,'character')||'<div class="muted">Sin datos</div>'}</section>
        <section class="pbi-panel"><div class="pbi-title"><b>Universos</b><span>Según la ficha y la cabecera</span></div>${bars(universes,'universe')||'<div class="muted">Sin datos</div>'}</section>
        <section class="pbi-panel"><div class="pbi-title"><b>Autores</b><span>Guionistas y artistas</span></div>${bars(authors,'author')||'<div class="muted">Sin datos de autores</div>'}</section>
        <section class="pbi-panel"><div class="pbi-title"><b>Décadas</b><span>Año de inicio</span></div>${bars(decades,'decade')||'<div class="muted">Sin datos</div>'}</section>
        <section class="pbi-panel"><div class="pbi-title"><b>Evolución de compras</b><span>Gasto · últimos 12 meses</span></div>${monthBars(purchases)}<button class="btn sm" onclick="PbiDashboard.goto('purchases')">Abrir compras</button></section>
        <section class="pbi-panel"><div class="pbi-title"><b>Calidad del catálogo</b><span>En colección · pendientes de completar</span></div><div class="pbi-quality-grid">${qualityCard('Sin portada',noCover,inc.length,"PbiDashboard.goto('covers')")}${qualityCard('Sin ISBN',noIsbn,inc.length,"PbiDashboard.goto('quality')")}${qualityCard('Calidad baja',lowQuality,inc.length,"PbiDashboard.goto('quality')")}</div></section>
        <section class="pbi-panel pbi-wide"><div class="pbi-title"><b>Colecciones más próximas a completar</b><span>Números pendientes según tu wishlist · 1, 2, 3…</span></div><div class="pbi-progress-list">${collectionProgress(progress)||'<div class="muted">No hay colecciones con números pendientes en wishlist</div>'}</div></section>
        <section class="pbi-panel"><div class="pbi-title"><b>Últimas compras</b><span>${fmt(purchases.length)} registradas</span></div><div class="pbi-purchases">${recent.map(x=>`<div><span>${esc([x.publisher,x.series,x.issue&&('#'+x.issue)].filter(Boolean).join(' · ')||'Compra')}</span><b>${money(num(x.price)+num(x.shipping))}</b><small>${esc(x.date||'Sin fecha')}</small></div>`).join('')||'<div class="muted">Sin compras registradas</div>'}</div></section>
      </div>
    </div>`;
  }
  async function goto(v,status){await route(v);if(status&&v==='catalog'){filters.status=status;await render();}}
  async function filter(kind,value){const raw=decodeURIComponent(value),v=kind==="character"?(window.MCSubjects?.label(raw)||raw):raw;if(['publisher','character','universe','author','decade'].includes(kind)){drill={kind,value:v};if(typeof render==='function')await render();return;}current='catalog';page=1;filters={status:'In Collection'};if(kind==='author')filters.q=v;else if(kind==='decade')filters.q=v.split('–')[0];setNav('catalog');await render();}
  async function openCollection(encoded){const key=decodeURIComponent(encoded);current='series';page=1;setNav('series');await render();if(typeof openSeries==='function')return openSeries(encodeURIComponent(key));if(typeof window.openCollection==='function' && window.openCollection!==window.PbiDashboard.openCollection)return window.openCollection(encodeURIComponent(key));}
  window.PbiDashboard={view,friends,goto,filter,openCollection,clearDrill,setScope};
  window.dashboard=view;

  // app1/app5 can start their initial asynchronous render before this module loads.
  // Re-render the active dashboard once the complete script chain has installed
  // the BI implementation. Never redirect a user who has already navigated away.
  function activateDashboard(){
    if(typeof current!=='undefined' && current==='dashboard' && typeof render==='function'){
      Promise.resolve().then(()=>render()).catch(err=>{
        console.error('No se pudo iniciar el dashboard BI',err);
        const target=document.getElementById('view');
        if(target && typeof current!=='undefined' && current==='dashboard'){
          const notice=document.createElement('div');
          notice.setAttribute('role','alert');
          notice.className='card';
          notice.style.cssText='margin:20px;padding:20px;border:1px solid #e9a23b';
          const heading=document.createElement('h2');
          heading.textContent='No se ha podido cargar el dashboard BI';
          const message=document.createElement('p');
          message.textContent='Tus datos no se han modificado. Recarga la página; si el problema continúa, consulta la consola del navegador.';
          notice.append(heading,message);
          target.replaceChildren(notice);
        }
      });
    }
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',activateDashboard,{once:true});
  }else{
    activateDashboard();
  }
})();