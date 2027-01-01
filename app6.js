'use strict';
let mcView=localStorage.getItem('mc_view')||'cards',mcWishView=localStorage.getItem('mc_wish_view')||'cards',mcSelected=new Set(),mcVisible=[],mcStream=null,mcRAF=null,mcScan=null;
function mcModeBar(mode,wish){return `<div class="view-switch"><button class="btn sm ${mode==='cards'?'primary':''}" onclick="mcSetView('cards',${wish})">▦ Fichas</button><button class="btn sm ${mode==='covers'?'primary':''}" onclick="mcSetView('covers',${wish})">▧ Portadas</button><button class="btn sm ${mode==='list'?'primary':''}" onclick="mcSetView('list',${wish})">☷ Lista</button></div>`}
function mcSetView(v,w){w?(mcWishView=v,localStorage.setItem('mc_wish_view',v)):(mcView=v,localStorage.setItem('mc_view',v));page=1;renderCat(w)}
function mcBulk(){return `<div class="bulkbar"><b><span id="mcSelCount">${mcSelected.size}</span> seleccionados</b><div class="bulk-actions"><button class="btn sm" onclick="mcSelectVisible()">Seleccionar visibles</button><button class="btn sm" onclick="mcStatus('In Collection')">→ Colección</button><button class="btn sm" onclick="mcStatus('On Wish List')">☆ Wishlist</button><button class="btn sm" onclick="mcStatus('')">Sin estado</button><button class="btn sm" onclick="mcMoveMaster()">◎ Mover a Maestro</button><button class="btn sm danger" onclick="mcDelete()">Eliminar</button><button class="btn sm" onclick="mcClear()">Limpiar</button></div></div>`}
function mcPick(id,e){e.checked?mcSelected.add(id):mcSelected.delete(id);e.closest('.selectable')?.classList.toggle('selected',e.checked);const n=$('#mcSelCount');if(n)n.textContent=mcSelected.size}
function mcSelectVisible(){const all=mcVisible.length&&mcVisible.every(x=>mcSelected.has(x));mcVisible.forEach(x=>all?mcSelected.delete(x):mcSelected.add(x));current==='covers'?renderCovers():renderCat(current==='wishlist')}
function mcClear(){mcSelected.clear();current==='covers'?renderCovers():renderCat(current==='wishlist')}
async function mcRows(){const a=[];for(const id of mcSelected){const x=await getStore('comics',id);if(x)a.push(x)}return a}
async function mcStatus(s){const a=await mcRows();if(!a.length)return toast('Selecciona alguna ficha');busy(true,'Actualizando…');try{for(const x of a)await putStore('comics',{...x,status:s});mcSelected.clear();await render();toast(a.length+' registros actualizados')}finally{busy(false)}}
function mcMasterRecord(x){const {marketSales,...bibliography}=x;return cleanComic({...bibliography,id:'m_'+x.id,status:'',tags:'',purchaseDate:'',paid:'',estimated:'',condition:'',location:'',read:'',priority:'',seller:'',review:'',notes:''})}
async function mcMoveMaster(){const a=await mcRows();if(!a.length)return toast('Selecciona alguna ficha');if(!confirm(`¿Mover ${a.length} registros al Maestro? Se quitarán del catálogo personal.`))return;busy(true,'Moviendo…');try{for(const x of a){await putStore('master',mcMasterRecord(x));await delStore('comics',x.id)}mcSelected.clear();await render();toast(a.length+' registros movidos')}finally{busy(false)}}
async function mcDelete(){const a=await mcRows();if(!a.length)return toast('Selecciona alguna ficha');if(!confirm(`¿Eliminar ${a.length} registros?`))return;for(const x of a)await delStore('comics',x.id);mcSelected.clear();await render();toast(a.length+' registros eliminados')}
function mcCard(x,w){const c=mcSelected.has(x.id);return `<article class="record-card big-card selectable ${c?'selected':''}"><label class="pick"><input type="checkbox" ${c?'checked':''} onchange="mcPick('${esc(x.id)}',this)"></label><div onclick="editComic('${esc(x.id)}')">${img(x,'cover cardcover')}</div><div class="record-info"><div class="record-kicker">${esc(x.publisher||'Sin editorial')} · ${esc([x.volume,x.stage,x.startYear].filter(Boolean).join(' · '))}</div><div class="record-title" onclick="editComic('${esc(x.id)}')">${esc(x.catalogHeader||x.series||'Sin cabecera')}</div><div class="record-sub">${x.issueNr!==''?'Nº '+esc(x.issueNr):''}${x.title?' · '+esc(x.title):''}</div><div class="record-foot">${statusPill(x.status)}<span>${esc(w?x.priority:x.tags)}</span></div></div></article>`}
function mcCover(x){const c=mcSelected.has(x.id);return `<article class="cover-tile selectable ${c?'selected':''}"><label class="pick"><input type="checkbox" ${c?'checked':''} onchange="mcPick('${esc(x.id)}',this)"></label><div onclick="editComic('${esc(x.id)}')">${img(x,'cover gallerycover')}</div><div class="cover-caption"><b>${esc(x.catalogHeader||x.series||'Sin cabecera')}</b><span>${esc(x.publisher)} ${x.issueNr!==''?'· #'+esc(x.issueNr):''}</span></div></article>`}
async function catalogView(wish=false){const rows=await allStore('comics'),mode=wish?mcWishView:mcView;return head(wish?'Wishlist':'Catálogo',wish?'Deseos y faltantes.':'Cambia entre fichas grandes, portadas y lista.',`<button class="btn primary" onclick="editComic()">+ Añadir cómic</button>`)+`<div class="panel"><div class="catalog-tools">${mcModeBar(mode,wish)}</div><div class="filters"><input id="q" value="${esc(filters.q||'')}" placeholder="Buscar…">${filtOpts(rows,'publisher','Todas las editoriales',filters.publisher)}${filtOpts(rows.filter(x=>!filters.publisher||x.publisher===filters.publisher),'catalogHeader','Todas las cabeceras',filters.catalogHeader)}${filtOpts(rows,'volume','Todos los volúmenes',filters.volume)}${filtOpts(rows,'stage','Todas las etapas',filters.stage)}${filtOpts(rows,'startYear','Todos los años',filters.startYear)}${wish?filtOpts(rows,'priority','Todas las prioridades',filters.priority):`<select data-f="status"><option value="">Todos los estados</option><option value="In Collection" ${filters.status==='In Collection'?'selected':''}>En colección</option><option value="On Wish List" ${filters.status==='On Wish List'?'selected':''}>Wishlist</option></select>`}</div>${mcBulk()}<div id="catbody"></div></div>`}
async function renderCat(wish=false){const rows=await allStore('comics'),data=filtered(rows,wish),mode=wish?mcWishView:mcView,size=mode==='cards'?24:mode==='covers'?60:50,pages=Math.max(1,Math.ceil(data.length/size));page=Math.min(page,pages);const s=data.slice((page-1)*size,page*size);mcVisible=s.map(x=>x.id);let b;if(mode==='cards')b=`<div class="record-grid big-grid">${s.map(x=>mcCard(x,wish)).join('')}</div>`;else if(mode==='covers')b=`<div class="cover-grid">${s.map(mcCover).join('')}</div>`;else b=`<div class="table-wrap"><table><thead><tr><th></th><th>Portada</th><th>Editorial</th><th>Cabecera</th><th>Edición</th><th>Nº</th><th>Título</th><th>Estado</th><th></th></tr></thead><tbody>${s.map(x=>`<tr class="selectable ${mcSelected.has(x.id)?'selected':''}"><td><input type="checkbox" ${mcSelected.has(x.id)?'checked':''} onchange="mcPick('${esc(x.id)}',this)"></td><td>${img(x)}</td><td>${esc(x.publisher)}</td><td>${esc(x.catalogHeader||x.series)}</td><td>${esc([x.volume,x.stage,x.startYear].filter(Boolean).join(' · '))}</td><td>${esc(x.issueNr||x.issue)}</td><td>${esc(x.title)}</td><td>${statusPill(x.status)}</td><td><button class="btn sm" onclick="editComic('${esc(x.id)}')">Editar</button></td></tr>`).join('')}</tbody></table></div>`;$('#catbody').innerHTML=b+`<div class="pager"><span>${data.length.toLocaleString('es-ES')} registros · Página ${page}/${pages}</span><span><button class="btn sm" ${page<=1?'disabled':''} onclick="page--;renderCat(${wish})">Anterior</button> <button class="btn sm" ${page>=pages?'disabled':''} onclick="page++;renderCat(${wish})">Siguiente</button></span></div>`;bindFilters(()=>renderCat(wish));const n=$('#mcSelCount');if(n)n.textContent=mcSelected.size}
async function coversView(){const r=await allStore('comics');return head('Portadas','Galería visual de tu comicoteca.')+`<div class="panel"><div class="filters covers-filters"><input id="cq" placeholder="Buscar…"><select id="cpub"><option value="">Todas las editoriales</option>${uniq(r,'publisher').map(x=>`<option>${esc(x)}</option>`).join('')}</select><select id="cstatus"><option value="">Todos los estados</option><option value="In Collection">En colección</option><option value="On Wish List">Wishlist</option></select><label class="checkline"><input id="conly" type="checkbox"> Solo con portada</label></div>${mcBulk()}<div id="coversbody"></div></div>`}
async function renderCovers(){const r=await allStore('comics'),q=norm($('#cq')?.value||''),p=$('#cpub')?.value||'',st=$('#cstatus')?.value||'',only=$('#conly')?.checked||false;let a=r.filter(x=>(!q||norm([x.publisher,x.catalogHeader,x.series,x.title,x.issueNr].join(' ')).includes(q))&&(!p||x.publisher===p)&&(!st||x.status===st)&&(!only||x.coverUrl));const size=84,pages=Math.max(1,Math.ceil(a.length/size));page=Math.min(page,pages);const s=a.slice((page-1)*size,page*size);mcVisible=s.map(x=>x.id);$('#coversbody').innerHTML=`<div class="cover-grid cover-grid-menu">${s.map(mcCover).join('')}</div><div class="pager"><span>${a.length.toLocaleString('es-ES')} registros · Página ${page}/${pages}</span><span><button class="btn sm" ${page<=1?'disabled':''} onclick="page--;renderCovers()">Anterior</button> <button class="btn sm" ${page>=pages?'disabled':''} onclick="page++;renderCovers()">Siguiente</button></span></div>`;['cq','cpub','cstatus','conly'].forEach(id=>{const e=$('#'+id);if(e)e.oninput=e.onchange=()=>{page=1;renderCovers()}});const n=$('#mcSelCount');if(n)n.textContent=mcSelected.size}
async function ensureMasterSeed(){let m=await allStore('master');if(m.length)return m;const c=await allStore('comics');if(!c.length)return [];busy(true,'Reconstruyendo Maestro…');try{m=c.map(mcMasterRecord);await bulkPut('master',m);toast('Maestro recuperado: '+m.length.toLocaleString('es-ES')+' referencias');return m}finally{busy(false)}}
async function masterView(){const m=await ensureMasterSeed();return head('Maestro','Catálogo maestro separado de tu colección.')+`<div class="panel"><div class="filters"><input id="mq" placeholder="Buscar cabecera, título, ISBN…">${filtOpts(m,'publisher','Todas las editoriales',filters.publisher)}${filtOpts(m,'catalogHeader','Todas las cabeceras',filters.catalogHeader)}${filtOpts(m,'volume','Todos los volúmenes',filters.volume)}${filtOpts(m,'stage','Todas las etapas',filters.stage)}${filtOpts(m,'startYear','Todos los años',filters.startYear)}<label class="checkline"><input id="hideOwned" type="checkbox"> Ocultar ya presentes</label></div><div class="notice oknotice"><b>Maestro activo:</b> ${m.length.toLocaleString('es-ES')} referencias recuperadas. Seguiremos ampliándolo con series externas que falten.</div><div id="masterbody"></div></div>`}
async function renderMaster(){const m=await ensureMasterSeed(),c=await allStore('comics'),owned=new Set(c.map(ckey)),q=norm($('#mq')?.value||'');let a=m.filter(x=>(!q||norm([x.publisher,x.catalogHeader,x.series,x.title,x.isbn].join(' ')).includes(q)));for(const k of ['publisher','catalogHeader','volume','stage','startYear'])if(filters[k])a=a.filter(x=>String(x[k]??'')===String(filters[k]));const g={};a.forEach(x=>{const k=ckey(x);g[k]??={sample:x,count:0,cover:''};g[k].count++;if(!g[k].cover&&x.coverUrl)g[k].cover=x.coverUrl});let arr=Object.entries(g).filter(([k])=>!$('#hideOwned')?.checked||!owned.has(k)).sort((a,b)=>clabel(a[1].sample).localeCompare(clabel(b[1].sample),'es',{numeric:true}));const size=24,pages=Math.max(1,Math.ceil(arr.length/size));page=Math.min(page,pages);arr=arr.slice((page-1)*size,page*size);$('#masterbody').innerHTML=`<div class="master-grid master-grid-large">${arr.map(([k,x])=>`<article class="master-card master-card-large" onclick="openMasterCollection('${encodeURIComponent(k)}')">${img({...x.sample,coverUrl:x.cover},'cover mastercover')}<div class="master-content"><div class="record-kicker">${esc(x.sample.publisher)} · ${esc([x.sample.volume,x.sample.stage,x.sample.startYear].filter(Boolean).join(' · '))}</div><div class="title">${esc(x.sample.catalogHeader||x.sample.series)}</div><div class="master-meta">${x.count} números ${owned.has(k)?'<span class="pill in">En tu catálogo</span>':''}</div></div></article>`).join('')}</div><div class="pager"><span>${Object.keys(g).length.toLocaleString('es-ES')} colecciones · Página ${page}/${pages}</span><span><button class="btn sm" ${page<=1?'disabled':''} onclick="page--;renderMaster()">Anterior</button> <button class="btn sm" ${page>=pages?'disabled':''} onclick="page++;renderMaster()">Siguiente</button></span></div>`;bindFilters(renderMaster);$('#mq').oninput=()=>{page=1;renderMaster()};$('#hideOwned').onchange=()=>{page=1;renderMaster()}}
function scannerView(){return head('Escanear','Escanea ISBN/EAN con la cámara o introdúcelo manualmente.')+`<div class="scan-layout"><div class="card"><video id="scanVideo" class="scan-video" playsinline muted></video><div class="toolbar"><button class="btn primary" onclick="startScanner()">Abrir cámara</button><button class="btn" onclick="stopScanner()">Cerrar</button></div><label class="btn">Fotografiar código<input type="file" accept="image/*" capture="environment" class="hidden" onchange="mcScanPhoto(this)"></label><label class="btn">Elegir foto<input type="file" accept="image/*" class="hidden" onchange="mcScanPhoto(this)"></label><p id="scanSupport" role="status" class="muted small"></p></div><div class="card"><div class="field"><label>ISBN / EAN</label><input id="scanISBN" inputmode="numeric" placeholder="ISBN, EAN o UPC"></div><button class="btn primary" style="margin-top:10px" onclick="stopScanner();lookupScanISBN()">Buscar datos</button><div id="scanResult" style="margin-top:16px"></div></div></div>`}
let mcCameraRun=0;
function mcResetScan(){
 ++mcScanEpoch;mcScanResults=[];mcScan=null;
 const result=$('#scanResult'),field=$('#scanISBN');
 if(result)result.textContent='';
 if(field)field.value='';
}
async function mcDetector(){
 try{
   if(typeof window.BarcodeDetector!=='function')return null;
   const supported=await window.BarcodeDetector.getSupportedFormats();
   const formats=['ean_13','ean_8','upc_a','upc_e','code_128'].filter(f=>supported.includes(f));
   return formats.includes('ean_13')?new window.BarcodeDetector({formats}):null;
 }catch{return null}
}
function mcReadCode(code,s){
 const field=$('#scanISBN');if(!s.isConnected||!field)return;
 stopScanner();field.value=code;
 if(mcScanCodes(code).length){s.textContent='Código leído. Buscando la edición…';lookupScanISBN().finally(()=>{if(field.value===code&&s.isConnected)s.textContent='Código leído: '+code+(mcScanISBN(mcScanCodes(code))?'':' · Si hay 2 o 5 cifras a la derecha, añádelas y vuelve a buscar.')})}
 else s.textContent='Comprueba los dígitos del código leído.';
}
function stopScanner(){
 ++mcCameraRun;
 if(mcRAF)cancelAnimationFrame(mcRAF);mcRAF=null;
 if(mcStream){mcStream.getTracks().forEach(t=>t.stop());mcStream=null}
 const v=$('#scanVideo');if(v)v.srcObject=null;
 const status=$('#scanSupport');if(status)status.textContent='';
}
async function mcDecodeFrame(source,detector,live,active,vertical=false){
 const width=source.videoWidth||source.naturalWidth||source.width,height=source.videoHeight||source.naturalHeight||source.height;
 if(!width||!height)return [];
 const valid=code=>!!mcScanCodes(code).length;
 if(detector){
   try{
     const native=[...new Set((await detector.detect(source)).map(r=>r.rawValue).filter(valid))];
     if(native.length||!active())return native;
   }catch{}
 }
 const {scanRows}=await import('./assets/scan-zxing-023.js');
 if(!active())return [];
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw Error('canvas');
 const codes=new Set();
 try{
   // Bound the canvas even for large phone photos. Scan horizontal and vertical bars.
   for(const angle of live?[vertical?90:0]:[0,90,-12,12,78,102]){
     if(!active())return [];
     const sideways=angle>45,w=sideways?height:width,h=sideways?width:height;
     const scale=Math.min(1,(live?960:1700)/Math.max(w,h));
     canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
     ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
     ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/180);
     ctx.drawImage(source,-width*scale/2,-height*scale/2,width*scale,height*scale);
     const data=ctx.getImageData(0,0,canvas.width,canvas.height);
     for(const code of scanRows(data,live?13:45,valid))codes.add(code);
     if(live||codes.size>1||(codes.size&&angle!==0))break;
     await new Promise(resolve=>setTimeout(resolve,0));
   }
   return [...codes];
 }finally{canvas.width=canvas.height=1}
}
async function startScanner(){
 stopScanner();mcResetScan();
 const v=$('#scanVideo'),s=$('#scanSupport'),run=mcCameraRun;
 const active=()=>run===mcCameraRun&&v?.isConnected&&s?.isConnected;
 if(!active())return;
 if(!navigator.mediaDevices?.getUserMedia){s.textContent='Usa «Fotografiar código» o «Elegir foto».';return}
 s.textContent='Abriendo cámara…';
 try{
   const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
   if(!active()){stream.getTracks().forEach(t=>t.stop());return}
   mcStream=stream;v.srcObject=stream;await v.play();
   const detector=await mcDetector();
   if(!active())return;
   s.textContent='Centra el código completo y mantén el móvil quieto.';
   let last=-1000,frames=0;
   const loop=async time=>{
     if(!active()){if(mcStream===stream)stopScanner();return}
     if(v.readyState>=2&&time-last>=320){
       last=time;
       try{
         const codes=await mcDecodeFrame(v,detector,true,active,++frames%3===0);
         if(!active())return;
         if(codes.length===1){mcReadCode(codes[0],s);return}
         if(codes.length>1)s.textContent='Enfoca solo un código de barras.';
       }catch{if(active()){stopScanner();s.textContent='No se pudo iniciar el lector. Prueba «Fotografiar código» o recarga la página.'}return}
     }
     if(active())mcRAF=requestAnimationFrame(loop);
   };
   mcRAF=requestAnimationFrame(loop);
 }catch{if(active()){stopScanner();s.textContent='Revisa el permiso de cámara o usa «Fotografiar código» o «Elegir foto».'}}
}
window.addEventListener('pagehide',stopScanner);
async function mcScanPhoto(input){
 const f=input.files?.[0],box=$('#scanSupport');if(!f||!box)return;
 input.value='';stopScanner();mcResetScan();
 const run=mcCameraRun,active=()=>run===mcCameraRun&&box.isConnected;
 box.textContent='Leyendo la fotografía…';
 const image=new Image(),url=URL.createObjectURL(f);
 try{
   await new Promise((ok,fail)=>{image.onload=ok;image.onerror=fail;image.src=url});
   if(!active())return;
   const codes=await mcDecodeFrame(image,await mcDetector(),false,active);
   if(!active())return;
   if(codes.length===1){mcReadCode(codes[0],box);return}
   box.textContent=codes.length?'Hay varios códigos. Fotografía uno solo.':'No se ha leído el código. Acércate, evita reflejos y deja un margen blanco a ambos lados de las barras.';
 }catch{if(active())box.textContent=image.naturalWidth?'No se pudo cargar el lector. Comprueba la conexión y vuelve a intentarlo.':'No se pudo abrir la imagen. Prueba con una foto JPEG o PNG.'}
 finally{URL.revokeObjectURL(url);image.removeAttribute('src')}
}
// Scanner: exact identifiers only; never infer issue number from a supplement.
let mcScanResults=[],mcScanEpoch=0,mcScanSaving=false;
function mcScanCodes(value){
 const raw=String(value??'').trim().toUpperCase();
 if(!/^[0-9X\s-]+$/.test(raw))return [];
 const s=raw.replace(/[\s-]/g,''),out=new Set();
 const gtin=x=>/^\d+$/.test(x)&&[8,12,13,14].includes(x.length)&&[...x].reverse().reduce((a,d,i)=>a+Number(d)*(i%2?3:1),0)%10===0;
 const isbn10=x=>/^\d{9}[\dX]$/.test(x)&&[...x].reduce((a,d,i)=>a+(d==='X'?10:Number(d))*(10-i),0)%11===0;
 if(isbn10(s)){out.add(s);const p='978'+s.slice(0,9);out.add(p+((10-[...p].reduce((a,d,i)=>a+Number(d)*(i%2?3:1),0)%10)%10));}
 if(gtin(s)){out.add(s);if(s.length===12)out.add('0'+s);if(s.length===13&&s[0]==='0')out.add(s.slice(1));if(s.length===13&&s.startsWith('978')){const p=s.slice(3,12),v=(11-[...p].reduce((a,d,i)=>a+Number(d)*(10-i),0)%11)%11;out.add(p+(v===10?'X':v));}}
 // Accept only a validated base plus an explicitly supplied 2/5-digit supplement.
 // Never collapse a periodical/UPC supplement to a base-only match.
 if(/^\d+$/.test(s)&&[14,15,16,17,18,19].includes(s.length))for(const n of [2,5]){const base=s.slice(0,-n),suffix=s.slice(-n);if(!gtin(base)||![12,13].includes(base.length))continue;out.add(s);if(base.length===12)out.add('0'+base+suffix);if(base.length===13&&base[0]==='0')out.add(base.slice(1)+suffix);}
 return [...out];
}
function mcScanFieldCodes(value){return String(value??'').split(/[;,/|\n]+/).flatMap(mcScanCodes)}
function mcScanExact(row,codes){return ['isbn','barcode','ean','upc'].some(k=>mcScanFieldCodes(row?.[k]).some(c=>codes.includes(c)))}
let mcScanIndexCache=null;
function mcScanIndexAliases(index){if(mcScanIndexCache?.source===index)return mcScanIndexCache;const exact=new Map(),supplements=new Map();
 for(const [key,refs] of Object.entries(index)){if(!Array.isArray(refs))continue;for(const code of mcScanFieldCodes(key)){if(!exact.has(code))exact.set(code,[]);exact.get(code).push(...refs);if(!/^\d+$/.test(code))continue;for(const n of [2,5]){const base=code.slice(0,-n);if(![12,13].includes(base.length)||!mcScanCodes(base).includes(base))continue;for(const alias of mcScanCodes(base).filter(x=>[12,13].includes(x.length))){if(!supplements.has(alias))supplements.set(alias,new Set());supplements.get(alias).add(code)}}}}
 return mcScanIndexCache={source:index,exact,supplements}
}
function mcScanUseCode(code){const input=$('#scanISBN');if(!input)return;input.value=code;lookupScanISBN()}
function mcScanISBN(codes){return codes.find(c=>/^97[89]\d{10}$/.test(c))||codes.find(c=>/^\d{9}[\dX]$/.test(c))||''}
async function mcScanJSON(url){
 const source=url.startsWith('https://openlibrary.org/')?'Open Library':url.startsWith('https://www.googleapis.com/books/')?'Google Books':'';
 const read=async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),source?11000:5500);
  try{
   const r=await fetch(url,{signal:controller.signal,credentials:'omit'});
   if(!r.ok)throw Object.assign(Error('HTTP '+r.status),{status:r.status,retryAfter:r.headers?.get('Retry-After')});
   return await r.json();
  }finally{clearTimeout(timer)}
 };
 return source&&typeof mcSourceRead==='function'?mcSourceRead(source,url,read):read();
}
function mcScanRows(j){return Array.isArray(j)?j:Array.isArray(j?.items)?j.items:[]}
function mcScanClean(r){const out={};for(const k of ['publisher','catalogHeader','series','volume','stage','startYear','issueNr','issue','title','subtitle','isbn','barcode','ean','upc','format','publicationDate','pages','color','edition','legalDeposit','source','sourceUrl','externalId','masterComicId','masterSourceId','coverUrl','universe','character','arc'])if(r[k]!=null&&!/^(?:-1|null|undefined|nan)$/i.test(String(r[k]).trim()))out[k]=r[k];out.catalogHeader=out.catalogHeader||out.series||out.title||'';out.series=out.series||out.catalogHeader;out.authors={...(r.authors&&!Array.isArray(r.authors)&&typeof r.authors==='object'?r.authors:{}),...mcCredits(r)};return out}
async function lookupScanISBN(){
 const input=$('#scanISBN'),box=$('#scanResult');if(!input||!box)return;
 const token=++mcScanEpoch,account=typeof DBN==='string'?DBN:'',codes=mcScanCodes(input.value);mcScanResults=[];mcScan=null;
 const live=()=>token===mcScanEpoch&&box.isConnected&&(typeof DBN==='string'?DBN:'')===account;
 if(!codes.length){box.innerHTML='<div class="notice">Código no válido o incompleto. Revisa los dígitos, incluido el dígito de control.</div>';return}
 box.innerHTML='<p role="status">Buscando en tu catálogo y en Maestro España…</p>';
 const errors=[],results=[],seen=new Set(),supplementOptions=new Set();
 const add=(row,source,personal=false)=>{if(!row||!mcScanExact(row,codes))return;const key=(personal?'personal:':source.startsWith('Agente privado')?'review:':'master:')+String(row.id||[row.publisher,row.catalogHeader||row.series,row.issueNr,row.title,row.isbn,row.barcode].join('|'));if(seen.has(key)){
   const old=results.find(v=>v.key===key);
   if(old&&!personal&&row.id&&old.row.id===row.id&&(!row.issueNr||!old.row.issueNr||mcSEIssueExact(row.issueNr,old.row.issueNr))){
    old.row={...old.row};
    for(const [k,v] of Object.entries(row))if(!old.row[k]&&v)old.row[k]=v;
   }
   return;
  }seen.add(key);results.push({row,source,personal,account,codes,key})};
 try{for(const r of await allStore('comics'))add(r,'Tu catálogo',true)}catch{errors.push('Catálogo personal')}
 try{for(const r of await allStore('master'))add(r,'Maestro local')}catch{errors.push('Maestro local')}
 try{
   const index=mcScanIndexAliases(await mcSEIsbnIndex()),refs=codes.flatMap(k=>index.exact.get(k)||[]);for(const code of codes)for(const option of index.supplements.get(code)||[])supplementOptions.add(option);const paths=[...new Set(refs.map(x=>x?.[0]).filter(p=>typeof p==='string'&&/^publishers\/[a-z0-9_-]+\.json$/i.test(p)))];
   for(const p of paths){try{for(const r of await mcSEChunk(p))add(r,'Maestro España · '+(r.source||'catálogo bibliográfico'))}catch{errors.push('Bloque del Maestro')}}
 }catch{errors.push('Índice del Maestro')}
 try{for(const r of mcScanRows(await mcSEFetchJSON('manual-additions.json')))add(r,'Maestro España · incorporaciones verificadas')}catch{errors.push('Ampliaciones del Maestro')}
 if(!live())return;
 box.innerHTML='<p role="status">Comprobando créditos y portada por identificador de edición…</p>';
 const query={isbn:mcScanISBN(codes),barcode:codes[0]};
 const agent=typeof mcRecoveryPrivate==='function'?mcRecoveryPrivate(query,errors):Promise.resolve([]);
 const groups=await Promise.allSettled([...codes.map(k=>mcCatalogBooks('',k)),mcRecoveryRows(query,codes)]);
 for(const g of groups)if(g.status==='fulfilled')for(const r of g.value)add(r,'Maestro España · catálogo y novedades');
 else errors.push('Catálogo y novedades');
 if(!live())return;
 try{
  mcRememberIssues(results.map(item=>item.row));
  const catalog=results.filter(item=>!item.personal&&!mcSharedIssueCodes.has(mcBookCode(item.row)));
  if(catalog.length&&typeof mcMasterEnrichRows==='function'){
   const rich=await mcMasterEnrichRows(catalog.map(v=>v.row));
   rich.forEach((r,i)=>{if(mcScanExact(r,codes))catalog[i].row=r});
  }
 }catch{errors.push('Portadas compartidas')}
 const extras=await mcEnrichEditions(query,results.map(item=>({data:item.row,source:item.source})),errors);
 if(!live())return;
 extras.forEach(({data,source},i)=>{
   if(results[i])results[i]={...results[i],row:data,source};
   else add(data,source);
 });
 // Additional series lookups require the same validated code, never just a matching title.
 if(query.isbn&&window.mcSpanishSeries?.lookup){
  const missing=results.filter(item=>!item.personal&&!item.row.coverKey&&!item.row.coverUrl&&
    item.row.publisher&&item.row.issueNr&&mcBookCode(item.row)===query.isbn).slice(0,2);
  await Promise.all(missing.map(async item=>{
   try{
    const hit=await window.mcSpanishSeries.lookup(item.row,{},errors),d=hit?.candidate?.data;
    if(!live()||!hit?.confirmed||!d?.coverUrl||mcBookCode(d)!==query.isbn||!mcSEIssueExact(d.issueNr,item.row.issueNr))return;
    item.row=mcJoinEdition(item.row,d);item.source+=' · '+hit.candidate.source;
   }catch{errors.push('Catálogo de series')}
  }));
 }
 for(const c of await agent)add(c.data,c.source);
 if(!live())return;
 mcScanResults=results;
 box.innerHTML=(results.length?'<div class="notice"><b>'+results.length+' coincidencia(s) por código.</b> Confirma portada, editorial y número antes de añadir. Algunos códigos se repiten entre números.</div>'+results.map((item,i)=>{
   const r=item.row,label=item.personal?(r.status==='In Collection'?'Ya lo tienes':r.status==='On Wish List'?'En Wishlist':'En tu catálogo'):'Candidato · confirmar edición';
   return '<div class="scan-found" style="margin:12px 0">'+img(r,'cover scancover')+'<div><div class="small muted">'+esc(item.source)+'</div><b>'+esc(r.catalogHeader||r.series||r.title||(r.coverUrl?'Solo portada · completa la ficha':'Sin título'))+'</b><div>'+esc([r.publisher,mcIssueLabel(r.issueNr),r.edition,r.title,r.publicationDate].filter(Boolean).join(' · '))+'</div>'+mcCreditHTML(r)+'<div class="pill '+(item.personal&&r.status==='In Collection'?'in':'')+'">'+esc(label)+'</div><div class="toolbar">'+(item.personal?'<button class="btn primary" onclick="mcScanOpen('+i+')">Abrir ficha</button>':'<button class="btn primary" onclick="saveScanned(\'In Collection\','+i+')">A colección</button><button class="btn" onclick="saveScanned(\'On Wish List\','+i+')">Wishlist</button>')+'</div></div></div>'
 }).join(''):'<div class="notice"><b>No se encontró una edición con este código.</b> Busca por cabecera, editorial y número en Maestro o introduce una ficha manualmente. No se creará una ficha vacía.</div>')+(errors.length?'<p class="muted small">Puede que falten resultados. Vuelve a intentarlo más tarde.</p>':'')+'<div class="toolbar"><button class="btn" onclick="route(\'master\')">Buscar en Maestro</button><button class="btn" onclick="editComic()">Ficha manual</button></div>';
 if(results.length>6){
   const filter=document.createElement('input');
   filter.type='search';filter.placeholder='Filtrar por número, serie o título';filter.setAttribute('aria-label',filter.placeholder);
   const cards=box.querySelectorAll('.scan-found');
   filter.oninput=()=>{const v=filter.value.trim();cards.forEach((card,i)=>{
     const r=results[i].row;
     card.style.display=!v||(/^\d+$/.test(v)?mcSEIssueExact(v,r.issueNr??r.issue):norm([r.series,r.catalogHeader,r.title,r.publisher].join(' ')).includes(norm(v)))?'':'none';
   })};
   box.prepend(filter);
 }
 if(supplementOptions.size){const panel=document.createElement('section');panel.className='card';const h=document.createElement('h3');h.textContent='Este código tiene números con suplemento';panel.append(h);const p=document.createElement('p');p.textContent='Comprueba las 2 o 5 cifras pequeñas de tu ejemplar. Selecciona solo el código completo que coincida con el impreso.';panel.append(p);const list=document.createElement('div');list.className='toolbar';for(const code of [...supplementOptions].sort().slice(0,60)){const button=document.createElement('button');button.type='button';button.className='btn sm';button.textContent=code;button.onclick=()=>mcScanUseCode(code);list.append(button)}panel.append(list);if(supplementOptions.size>60){const note=document.createElement('p');note.textContent='Hay más códigos; introduce el suplemento completo manualmente.';panel.append(note)}box.prepend(panel)}
 window.CoverVault?.hydrate?.();
}
async function mcScanOpen(i){const item=mcScanResults[i];if(item?.personal&&item.account===(typeof DBN==='string'?DBN:'')){
 const id=item.row.id;
 await editComic(id);
 if(item.account!==(typeof DBN==='string'?DBN:'')||mcEditingId!==id||item!==mcScanResults[i])return;
 for(const [role,name] of Object.entries(mcCredits(item.row)))mcSetBlank(role,name);
 toast('Revisa los créditos y pulsa Guardar para conservar los cambios.');
}}
// The draft belongs to this editor only. Closing it must not affect the next new comic.
const mcScanDrafts=new WeakMap();
function mcActiveScanDraft(){
 return mcScanDrafts.get(document.querySelector('#modal .mc-comic-editor'));
}
function mcScanRecord(item,status){
 const r=item.row,data=mcScanClean(r);
 const code=mcScanISBN(item.codes)||mcBookCode(r)||'';
 const issue=String(r.issueNr??r.issue??'').trim();
 const number=mcUnnumbered(issue)?'Único':/^(nan|undefined|null|-1)$/i.test(issue)?'':issue;
 const coverUrl=[r.coverUrl,r.cover_url,r.coverSourceUrl,...(Array.isArray(r.coverUrls)?r.coverUrls:[])].find(u=>typeof u==='string'&&/^https:\/\//i.test(u))||'';
 return cleanComic({...data,id:uuid('c'),status,issueNr:number,issue:number,coverUrl,
   masterSourceId:r.id?String(r.id):'',isbn:code,barcode:item.codes[0]});
}
function mcScanFormRecord(row,draft){
 if(!draft||draft.id!==row.id)return row;
 // A deliberate edit of the identifier must not leave the old barcode attached.
 const same=(!row.isbn&&!draft.isbn)||mcScanFieldCodes(row.isbn).some(c=>mcScanFieldCodes(draft.isbn).includes(c));
 const result={...draft,...row,barcode:same?draft.barcode:'',masterSourceId:same?draft.masterSourceId:''};
 if(same&&!row.coverUrl&&!row.coverKey&&draft.coverUrl)result.coverUrl=draft.coverUrl;
 if(!row.publicationDate&&/^\d{4}(-\d{2})?$/.test(draft.publicationDate))result.publicationDate=draft.publicationDate;
 return result;
}
async function mcStoreScan(row){
 const url=row.coverUrl;
 if(!url||row.coverKey){await putStore('comics',row);return row}
 // Keep the exact URL if this host allows display but blocks a private download.
 const linked={...row,coverSourceUrl:url,coverRemotePending:true};
 await putStore('comics',linked);
 const owner=DBN;
 try{
   return await CoverVault.attach(linked,url,{sync:false,beforeSave:async()=>{
     const latest=await getStore('comics',row.id);
     if(owner!==DBN||!latest||latest.coverKey||latest.coverUrl!==url||latest.isbn!==row.isbn)throw Error('Ficha modificada');
     const next={...latest};delete next.coverRemotePending;return next;
   }});
 }catch(e){console.warn('Copia de portada pendiente',e);return linked}
}
async function saveScanned(status,i){
 if(mcScanSaving)return;
 const item=mcScanResults[i];
 if(!item||item.personal||!['In Collection','On Wish List'].includes(status)||item.account!==DBN)return;
 mcScanSaving=true;
 try{
   const rows=await allStore('comics');
   if(item.account!==DBN||item!==mcScanResults[i])return;
   const record=mcScanRecord(item,status),issue=record.issueNr;
   const duplicate=rows.find(x=>(mcScanExact(x,item.codes)&&!mcDifferentIssue(x,record))||(record.masterSourceId&&x.masterSourceId===record.masterSourceId)||
     (issue&&ckey(x)===ckey(record)&&String(x.issueNr??x.issue??'').trim()===issue));
   if(duplicate){toast('Ya existe una ficha con este código o edición. Revisa su estado.');await editComic(duplicate.id);return}
   if(!issue||mcUnnumbered(issue)||!(record.title||record.series||record.catalogHeader)){
     await editComic(null,record);
     toast(issue?'Comprueba la edición y pulsa Guardar.':'Indica el número y pulsa Guardar.');
     return;
   }
   if(!window.confirm('¿Añadir esta edición a '+(status==='In Collection'?'tu colección':'Wishlist')+'?'))return;
   busy(true,'Guardando el cómic y su portada…');
   let saved;
   try{saved=await mcStoreScan(record)}finally{busy(false)}
   if(item.account!==DBN||item!==mcScanResults[i]||!$('#scanResult'))return;
   toast(saved.coverRemotePending?'Ficha guardada con portada enlazada.':'Ficha creada');
   await editComic(record.id);
 }catch(e){toast('No se pudo guardar. Vuelve a intentarlo.')}finally{mcScanSaving=false}
}
async function route(v){stopScanner();current=v;page=1;filters={};masterCollection=null;setNav(v);await render()}
async function render(){let h='';if(current==='dashboard')h=await dashboard();if(current==='catalog')h=await catalogView(false);if(current==='wishlist')h=await catalogView(true);if(current==='series')h=await seriesView();if(current==='master')h=await masterView();if(current==='covers')h=await coversView();if(current==='scanner')h=scannerView();if(current==='purchases')h=await purchasesView();if(current==='quality')h=await quality();if(current==='stats')h=await stats();if(current==='backup')h=await backupView();if(current==='contacto')h=typeof contactoView==='function'?contactoView():head('Contacta con nosotros','Escríbenos a contacto@micomicteca.es');$('#view').innerHTML=h;if(current==='catalog')await renderCat(false);if(current==='wishlist')await renderCat(true);if(current==='series')await renderSeries();if(current==='master')await renderMaster();if(current==='covers')await renderCovers()}
