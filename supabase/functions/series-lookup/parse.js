const um='https://fichas.universomarvel.com/esp/',tb='https://www.tebeosfera.com/numeros/',mv='https://marvex.es/public/comic/es/';
const norm=s=>String(s||'').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const text=el=>clean(el?.textContent);
const all=(el,sel)=>Array.from(el.querySelectorAll(sel));
function date(month,y){
 const names='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
 const i=Math.max(names.indexOf(month.toLowerCase()),'I II III IV V VI VII VIII IX X XI XII'.split(' ').indexOf(month));
 return i<0?'':y+'-'+String(i+1).padStart(2,'0');
}
function add(d,k,v){
 v=clean(v);
 if(!k||!v||v.length>180||/[<>?]|https?:|desconocid|sin acreditar|^varios|^anónimo|^sin datos/i.test(v))return;
 d[k]=Array.from(new Set([...(d[k]?d[k].split('; '):[]),v])).join('; ').slice(0,400);
}
const roles={guion:'writer',guionista:'writer',dibujo:'artist',dibujante:'artist',tinta:'inker',entintador:'inker',color:'colorist',colorista:'colorist',rotulacion:'letterer',rotulista:'letterer',traduccion:'translator',traductor:'translator',portada:'cover_artist',portadista:'cover_artist',autor:'unspecified'};
export function sourceURL(rule,n,extra=false){
 const [,,src,pattern,,vol,,slug]=rule;
 if(extra)return slug?mv+slug+'/'+vol+'/'+n.padStart(3,'0'):'';
 return ({um,tb,mv})[src]+pattern.replace(/\{(?::0(\d))?\}/,(_,w)=>n.padStart(Number(w)||1,'0'));
}
export function parse(doc,rule,n,extra=false){
 const [pub,,src,,title,vol,year,slug]=rule,heading=text(doc.querySelector('title'));
 const url=sourceURL(rule,n,extra),d={sourceUrl:url},titles=[];
 if(src==='mv'||extra){
  const m=heading.match(/^(.+) nº(\d+)(?: Dan Defensor| Two In One)? \(vol\.(\d+) Series (\d+)\) \((\w+) (\d{4})\) Fórum \(Planeta\), España$/i);
  if(!m||m[2]!==n||Number(m[3])!==vol||Number(m[4])!==year||norm(m[1].split(' / ')[0]).replace(/^(los|la|el)/,'')!==norm(title).replace(/^(los|la|el)/,''))return;
  d.publicationDate=date(m[5],m[6]);
  const base='https://d2pd4uvlyc8xm2.cloudfront.net/es/'+slug+'/';
  for(const img of all(doc,'img[src]')){
   const u=img.getAttribute('src');
   if([slug,...(slug==='vengadores'?['vengador']:[])].some(s=>u===base+s+'-'+vol+'-'+n.padStart(3,'0')+'.jpg'))d.coverUrl=u;
  }
  for(const section of all(doc,'section.mix.cd')){
   const kind=text(section.querySelector('.contenido-tipo'));
   if(!['Historia','Portada'].includes(kind))continue;
   if(kind==='Historia')titles.push(text(section.querySelector('h2')));
   for(const li of all(section,'li[class^="oficioes-"]')){
    const code=li.getAttribute('class').slice(9);
    const role=kind==='Portada'?(code==='dib'?'cover_artist':null):({gui:'writer',dib:'artist',lap:'artist',tin:'inker',col:'colorist',rot:'letterer',tra:'translator'})[code];
    for(const a of all(li,'a[href*="/autor/"]'))add(d,role,text(a));
   }
  }
  for(const dt of all(doc,'dt')){
   const v=text(dt.nextElementSibling);
   if(text(dt)==='Páginas'&&/^\d{1,3} pags\./.test(v))d.pages=v.split(' ')[0];
   if(text(dt)==='Formato'&&v==='Grapa Color')Object.assign(d,{format:'Grapa',color:'Color'});
  }
 }else if(src==='um'){
  const m=heading.match(/^(.+?)\s+vol\.?\s*(\d+)\s+n[º°o.]\s*0*(\d+)\s*[-–]\s*(Forum|Fórum|Panini)$/i);
  if(!m||norm(m[1])!==norm(title)||Number(m[2])!==vol||m[3]!==n||norm(m[4])!==norm(pub))return;
  const file='portadas/'+url.split('/').pop().replace('.html','.jpg');
  if(all(doc,'img[src]').some(el=>el.getAttribute('src')===file))d.coverUrl=um+file;
  for(const tr of all(doc,'tr')){
   const hs=Array.from(tr.children).filter(el=>el.tagName==='TH').map(text);
   if(!hs.length)continue;
   const cells=Array.from(tr.nextElementSibling?.children||[]).filter(el=>el.tagName==='TD');
   const label=hs[0],month=label.match(/^(\w+) (\d{4})$/);
   if(month)d.publicationDate ||= date(month[1],month[2]);
   if(/^\d+ páginas(?: \+ cubiertas)?$/i.test(label))d.pages ||= label.split(' ')[0];
   if(/^"[^"]+"$/.test(label))titles.push(label.slice(1,-1));
   if(!cells.length&&hs.includes('Color'))d.color='Color';
   if(label==='Grapa')d.format='Grapa';
   if(cells.length===hs.length&&hs.every(k=>Object.hasOwn(roles,norm(k))))hs.forEach((k,i)=>add(d,roles[norm(k)],text(cells[i])));
  }
 }else if(src==='tb'){
  const suffix=title==='Conan'?' -EL BARBARO NUEVA EDICION-':'';
  if(!heading.startsWith(title.toUpperCase()+' ('+year+', PLANETA-DEAGOSTINI)'+suffix+' '+n+' - Ficha de número'))return;
  const image=doc.querySelector('meta[property="og:image"]')?.getAttribute('content')||'';
  const stem=title==='Conan'?'conan_el_barbaro':norm(title);
  const name=image.split('/').pop().toLowerCase().replace(/-s\d+\.jpg$/,'.jpg');
  if(image.startsWith('https://www.tebeosfera.com/T3content/img/T3_numeros/')&&['planeta-deagostini_'+year,year+'_planeta-deagostini'].some(v=>name===stem+'_'+v+'_'+n+'.jpg'))d.coverUrl=image;
  const body=text(doc.querySelector('#cuerpo2_ficha')),m=body.match(/·\s*([IVX]+)-(\d{4})\s*·/);
  if(m)d.publicationDate=date(m[1],m[2]);
  const pages=body.match(/Paginación:\s*(\d+) págs/);
  if(pages)d.pages=pages[1];
  if(body.includes('CUADERNO · GRAPA'))d.format='Grapa';
  if(body.includes('COLOR (interior)'))d.color='Color';
  for(const span of all(doc,'span.tab_subtitulo')){
   const label=norm(text(span).replace(/\d+$/,''));
   const role=Object.keys(roles).find(k=>[k,k+'s',k+'es'].includes(label));
   for(const a of all(span.parentElement,'a[href*="/autores/"]'))add(d,roles[role],a.getAttribute('title')?.match(/ -(.+)-$/)?.[1]||text(a));
  }
 }else return;
 if(d.publicationDate&&Number(d.publicationDate.slice(0,4))<year)return;
 const t=[...new Set(titles.filter(t=>t&&!/sin título|^historia$|^s\/t|[<>]/i.test(t)))].join(' / ');
 if(t&&t.length<=350)d.title=t;
 if(Object.values(roles).some(k=>d[k]))d.creditSource=url;
 return d;
}
