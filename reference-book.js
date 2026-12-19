'use strict';
(()=>{
 const join=a=>a.filter(v=>v!=null&&String(v).trim()).join(' · ');
 const chunks=(a,n)=>Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,i*n+n));
 const pad=i=>String(i).padStart(2,'0');
 const date=()=>new Date().toLocaleDateString('es-ES',{month:'long',year:'numeric'});
 async function art(x,signal){
  let src='';
  if(x.coverKey)try{src=await CoverVault.objectUrl(x.coverKey,x.coverUrl)}catch{}
  src=src||MCEditions.source(x);
  if(!/^(https?:|blob:|data:image\/|\/[^/])/.test(src))return '';
  const img=new Image();img.referrerPolicy='no-referrer';
  try{
   return await new Promise(resolve=>{
    const finish=ok=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);resolve(ok?src:'')};
    const cancel=()=>{img.src='';finish(false)};
    const timer=setTimeout(cancel,9000);signal.addEventListener('abort',cancel,{once:true});
    img.onload=()=>finish(true);img.onerror=()=>finish(false);img.src=src;
   });
  }catch{return ''}
 }
 function credits(x){
  const a={...x.authors,cover:x.authors?.cover_artist||x.authors?.cover||x.authors?.portadista};
  if(typeof a==='string'||Array.isArray(a))return String(a);
  return join([['cover','Portada'],['translator','Traducción'],['letterer','Rotulación'],['unspecified','Autores']].map(([k,l])=>a[k]&&String(a[k]).trim()?l+' — '+a[k]:''));
 }
 function build(groups,title,owner,images){
  const pages=[],toc=chunks(groups,18);
  let page=2+toc.length;
  const chapters=groups.map((g,i)=>{
   const parts=chunks(g.valid,1),start=page;page+=parts.length;
   return {g,i,parts,start};
  });
  const image=x=>images.get(x)?'<img referrerpolicy="no-referrer" src="'+esc(images.get(x))+'" alt="">':'<div class="type">'+esc(MCEditions.number(x)||'I')+'</div>';
  const total=groups.reduce((n,g)=>n+g.valid.length,0);
  const featured=groups.flatMap(g=>g.valid).filter(x=>images.get(x)).slice(0,3);
  const sheet=(body,cl='')=>pages.push('<section class="'+cl+'">'+body+'<footer><span>MI COMICTECA &nbsp; / &nbsp; '+esc(date())+'</span><b>'+pad(pages.length+1)+'</b></footer></section>');
  sheet('<div class="line">ARCHIVO PERSONAL &nbsp; / &nbsp; CATÁLOGO ILUSTRADO</div><h1>'+esc(title)+'</h1><p>'+esc(owner)+'</p><div class="gallery">'+(featured.length?featured.map(image).join(''):'<strong>Ex libris</strong>')+'</div><h3>'+groups.length+(groups.length===1?' colección':' colecciones')+' &nbsp; / &nbsp; '+total+(total===1?' ejemplar':' ejemplares')+'</h3>','cover');
  let offset=0;
  const guide=groups.length===1&&total<=20?'<h3 style="margin:10mm 0 4mm">Localizador de ejemplares</h3>'+chunks(groups[0].valid,1).map((part,i)=>'<div class="guide"><span>'+esc(join([MCEditions.number(part[0])&&'N.º '+MCEditions.number(part[0]),part[0].title]))+'</span><b>'+pad(i+3)+'</b></div>').join(''):'';
  toc.forEach(part=>{
   sheet('<div class="line">GUÍA DE CONSULTA &nbsp; / &nbsp; '+total+' EJEMPLARES</div><h2>Índice de colecciones</h2>'+part.map(g=>{
    const c=chapters[offset++];
    return '<div class="index"><i>'+pad(c.i+1)+'</i><div><b>'+esc(g.name)+'</b><small>'+esc(g.meta)+'</small></div><strong>'+pad(c.start)+'</strong></div>';
   }).join('')+guide);
  });
  for(const {g,i,parts} of chapters)parts.forEach((items,j)=>{
   const heading='<div class="line">COLECCIÓN '+pad(i+1)+' &nbsp; / &nbsp; '+g.valid.length+' EJEMPLARES &nbsp; / &nbsp; '+(j+1)+' DE '+parts.length+'</div><h2>'+esc(join([g.name,MCEditions.number(items[0])&&'N.º '+MCEditions.number(items[0])]))+'</h2><p class="meta">'+esc(g.meta)+'</p>';
   sheet(heading+items.map(x=>{
    const n=MCEditions.number(x),title=x.title||x.subtitle||g.name;
    const info=MCEditions.bibliography(x);
    const stories=Array.isArray(x.bookStories)&&x.bookStories.length?x.bookStories:[{...info,title,plot:info.synopsis}];
    const byline=stories.map((t,k)=>{
     const r=t===stories[0]&&!x.bookStories?.length?info:MCEditions.bibliography(t);
     const roles=[['Guion',r.writer],['Dibujo',r.artist],['Tinta',r.inker],['Colorista',info.mono?'Blanco y negro':r.colorist]];
     return '<div class="team"><small>'+pad(k+1)+' &nbsp; '+esc(t.source||'Equipo creativo')+'</small><h3>'+esc(t.title||title)+'</h3><dl>'+roles.filter(([k,v])=>v||k!=='Tinta').map(([role,person])=>'<dt>'+role+'</dt><dd>'+esc(person||'Pendiente')+'</dd>').join('')+'</dl></div>';
    }).join('');
    const plot=stories.map((t,k)=>{
     const description=String(t.plot||t.synopsis||'').trim();
     const limit=stories.length===1?850:375;
     const extract=description.length>limit?description.slice(0,limit-3).replace(/\s+\S*$/,'')+'…':description;
     return '<p>'+(stories.length>1?'<b>'+pad(k+1)+' &nbsp; '+esc(t.title)+'</b>':'')+esc(extract||'Argumento pendiente de documentar.')+'</p>';
    }).join('');
    const technical=join([x.edition,x.title&&x.subtitle,x.arc,x.format,x.pages&&x.pages+' págs.',x.color,x.isbn&&'ISBN '+x.isbn,x.legalDeposit&&'D. L. '+x.legalDeposit]);
    return '<article><div><div class="data"><aside>'+image(x)+'</aside><div>'+byline+'</div></div><div class="facts"><strong>Publicación &nbsp; '+esc(info.published||'Fecha pendiente')+'</strong> &nbsp; '+esc(technical)+'<div>'+esc(credits(x))+'</div></div><div class="plot"><small>ARGUMENTO</small>'+plot+'</div></div></article>';
   }).join(''));
  });
  return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(title)+'</title><style>'+style+'</style><body>'+pages.join('')+'</body></html>';
 }
 const style=`
 @page{size:A4;margin:0}
 *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 body{background:#273444;margin:0;color:#14253b;font:11pt Georgia,serif}
 section{margin:6mm auto;position:relative;background:#fbfdff;width:210mm;height:296.8mm;padding:16mm 17mm;overflow:hidden;break-after:page}
 section:last-child{break-after:auto}
 .line,footer,small,.meta{font: bold 9pt Arial,sans-serif;letter-spacing:1px;color:#075ba5}
 .line{border-top:1mm solid;padding-top:4mm}
 footer{position:absolute;bottom:10mm;left:17mm;right:17mm;border-top:0.3mm solid;padding-top:3mm;display:flex;justify-content:space-between}
 h1,h2,h3,p{margin:0;overflow-wrap:anywhere}
 h1{font-size:36pt;line-height:1.04;margin:16mm 0 5mm}
 h2{font-size:23pt;line-height:1.1;margin:6mm 0 3mm;max-height:18mm;overflow:hidden}
 .meta{height:10mm;overflow:hidden}
 .cover{background:linear-gradient(145deg,#041e44,#084586 62%,#062855);color:#f6fbff}
 .cover .line,.cover footer,.cover h3{color:#84ceff}
 .cover p{font-size:18pt;font-style:italic}
 .gallery{position:absolute;top:123mm;left:17mm;right:17mm;height:112mm;display:flex;gap:4mm;align-items:center;justify-content:center;border-block:1px solid #84ceff}
 .gallery img{min-width:0;height:100mm;object-fit:contain}
 .gallery strong{font:italic 48pt Georgia}
 .cover h3{position:absolute;bottom:34mm;font:14pt Georgia}
 .guide{display:flex;justify-content:space-between;font:11pt/9mm Georgia;border-bottom:1px dotted #87afd5;height:9mm;overflow:hidden}
 .index{height:12mm;display:flex;gap:5mm;align-items:center;border-bottom:1px solid #c9dded;font-size:12pt}
 .index div{flex:1;min-width:0}
 .index b,.index small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 .index i{color:#075ba5}
 .guide span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160mm}
 article{border-top:1px solid #b5d3eb;padding-top:4mm}
 article>div{max-height:210mm;overflow:hidden}
 .data{display:grid;grid-template-columns:66mm 1fr;gap:8mm;align-items:start}
 aside img,.type{width:66mm;height:102mm;object-fit:contain;object-position:top left;display:block}
 .type{background:#e0edfa;display:grid;place-items:center;font:italic 30pt Georgia;color:#075ba5;overflow:hidden}
 .team+.team{margin-top:4mm;border-top:1px solid #bcd6ee;padding-top:3mm}
 .team small{font-size:8.5pt;letter-spacing:.3px}
 article h3{font-size:14pt;margin:1.6mm 0 2mm}
 dl{margin:0;display:grid;grid-template-columns:23mm 1fr;font:10.5pt/1.38 Arial;overflow-wrap:anywhere}
 dt{font-weight:bold;color:#14588b}dd{margin:0}
 .facts{border-left:1mm solid #167bc3;background:#e2f1ff;padding:3mm;margin:4mm 0 5mm;font:9.5pt/1.4 Arial}
 .plot p{font:12pt/1.32 Georgia;margin:2.5mm 0;overflow-wrap:anywhere}
 .plot b{font: bold 11pt/1.3 Georgia;display:block;margin-bottom:1mm}
 @media print{body{background:white}section{margin:0;zoom:1!important}}
 `;
 async function prepare(groups,title,owner,textOnly=false){
  if(!groups.length||document.getElementById('mcProof'))return;
  const dlg=document.createElement('dialog'),controller=new AbortController();
  dlg.id='mcProof';dlg.setAttribute('aria-label','Vista previa del PDF');
  dlg.innerHTML='<header><b>Vista previa del PDF</b><button class="btn primary" disabled>Imprimir / Guardar PDF</button><button class="btn">Editar selección</button></header><p role="status"></p><iframe hidden title="Libro" sandbox="allow-same-origin allow-modals"></iframe>';
  const [print,close]=dlg.querySelectorAll('button'),frame=dlg.querySelector('iframe'),status=dlg.querySelector('p');
  const fit=()=>frame.contentDocument?.querySelectorAll('section').forEach(el=>el.style.zoom=Math.min(1,frame.clientWidth/810));
  close.onclick=()=>dlg.close();dlg.onclose=()=>{controller.abort();window.removeEventListener('resize',fit);dlg.remove()};
  document.body.append(dlg);dlg.showModal();
  const items=groups.flatMap(g=>g.valid),images=new Map();let cursor=0,done=0;
  status.textContent='Preparando '+items.length+' fichas…';
  async function load(){
   while(cursor<items.length&&!controller.signal.aborted){
    const x=items[cursor++];const src=await art(x,controller.signal);
    if(src)images.set(x,src);
    status.textContent='Preparando fichas · '+(++done)+' de '+items.length;
   }
  }
  try{
   if(!textOnly)await Promise.all(Array.from({length:6},load));
   if(controller.signal.aborted)return;
   frame.onload=()=>{
    if(!dlg.open||!frame.contentDocument?.querySelector('section'))return;
    frame.hidden=false;fit();window.addEventListener('resize',fit);
    const doc=frame.contentDocument;
    for(const el of doc.querySelectorAll('article>div,h2,.meta')){
     if(el.scrollHeight>el.clientHeight+1){
      const scale=(el.clientHeight-2)/el.scrollHeight;
      if(scale>=.65){el.style.zoom=scale;el.style.maxHeight='none';el.style.overflow='visible'}
     }
    }
    const clipped=[...doc.querySelectorAll('article>div,h2,.meta')].filter(el=>el.scrollHeight>el.clientHeight+1).length;
    status.textContent=doc.querySelectorAll('section').length+' páginas · '+images.size+' portadas de '+items.length+'. '+(clipped?clipped+' bloques de texto recortados. Acorta los textos antes de imprimir. ':'')+'Elige «Guardar como PDF» en A4, sin márgenes ni encabezados, con gráficos de fondo.';
    print.disabled=!!clipped;print.onclick=()=>{frame.contentWindow.focus();frame.contentWindow.print()};
   };
   frame.srcdoc=build(groups,title,owner,images);
  }catch{status.textContent='No se pudo preparar el libro. Prueba con una selección más pequeña.'}
 }
 window.MCBook={prepare,build};
})();
