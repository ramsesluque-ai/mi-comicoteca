'use strict';
/* MI COMICTECA: private cover contribution -> moderation queue.
 * Uploads are private. No public cover is published by a user's browser.
 */
(function(){
const SESSION='mc_supabase_session_v1', APPROVED='master_cover_approved', PROPOSALS='master_cover_proposals';
const cfg=()=>window.MI_COMICOTECA_CLOUD||{};
const session=()=>{try{return JSON.parse(sessionStorage.getItem(SESSION)||localStorage.getItem(SESSION)||'null')}catch{return null}};
function authHeaders(json=false){const s=session(),c=cfg();if(!s?.access_token)throw Error('Inicia sesión para proponer una portada.');return {apikey:c.publishableKey,Authorization:'Bearer '+s.access_token,...(json?{'Content-Type':'application/json'}:{})}}
async function checked(url,opt){const r=await fetch(url,opt),j=await r.json().catch(()=>({}));if(!r.ok){if((r.status===401||r.status===403)&&url.includes('/auth/v1/user'))throw Error('Tu sesión ha caducado. Cierra sesión y vuelve a entrar antes de añadir la portada; la imagen no se ha enviado.');throw Error(j.message||j.error||('HTTP '+r.status))}return j}
let approved={};let lastRead=0;
const clean=s=>String(s||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('es');
window.mcMasterCoverKey=function(r){
 const isbn=String(r?.isbn||'').replace(/[^0-9X]/gi,'').toUpperCase();
 if(isbn.length>=8&&isbn.length<=17)return 'isbn:'+isbn;
 const fields=[r?.publisher,r?.catalogHeader||r?.series,r?.volume,r?.stage,r?.startYear,r?.issueNr||r?.issue,r?.publicationDate];
 if(!clean(fields[0])||!clean(fields[1])||!clean(fields[5]))return r?.id?'record:'+String(r.id):'';
 return 'issue:'+fields.map(x=>encodeURIComponent(clean(x))).join('|');
};
// The main Batman 1954 series and its Aguila navigation group can contain
// the same dated issue. Use the other stage only when the exact publication
// date and volume agree; never cross into Avestruz, Colibri or another year.
window.mcMasterApprovedCover=function(row,index){
 const key=window.mcMasterCoverKey(row);
 if(index?.[key])return index[key];
 const date=String(row?.publicationDate||'').trim();
 const stage=clean(row?.stage).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 if(clean(row?.publisher)!=='novaro'||clean(row?.catalogHeader||row?.series)!=='batman'||String(row?.startYear)!=='1954'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!['','serie aguila'].includes(stage)||!key.startsWith('issue:'))return '';
 const other=stage?'':'Serie Águila';
 const alternate=window.mcMasterCoverKey({...row,stage:other});
 return index?.[alternate]||'';
};
// PostgREST caps rows per response; read all approved covers in stable pages.
// Do not replace a complete cache with a partial response if one page fails.
let approvedRead=null;
window.mcSharedCovers=async function(force=false){
 if(!force&&Date.now()-lastRead<60000)return approved;
 if(approvedRead)return approvedRead;
 const c=cfg();if(!c.url||!c.publishableKey)return approved;
 approvedRead=(async()=>{
  try{
   const next=Object.create(null),pageSize=500;
   let offset=0;
   for(;;){
    const rows=await checked(c.url+'/rest/v1/'+APPROVED+'?select=identity_key,cover_url&order=identity_key.asc&limit='+pageSize+'&offset='+offset,{headers:{apikey:c.publishableKey}});
    if(!Array.isArray(rows))throw Error('Respuesta de portadas no válida');
    for(const row of rows){if(row.identity_key&&row.cover_url)next[String(row.identity_key)]=row.cover_url}
    if(!rows.length)break;
    // Advance by actual rows, even if the server configures a lower cap.
    offset+=rows.length;
   }
   approved=next;lastRead=Date.now();
  }catch(e){console.warn('Aportaciones compartidas no disponibles',e)}
  return approved;
 })();
 try{return await approvedRead}finally{approvedRead=null}
};
window.mcProposeMasterCover=function(encoded){
 const x=((typeof MCMasterUI!=='undefined'?MCMasterUI.activeIssueRows:[])).find(y=>String(y.id)===decodeURIComponent(encoded));
 if(!x)return alert('No se ha encontrado la ficha del Maestro.');
 const isbn=String(x.isbn||'').replace(/[^0-9X]/gi,'').toUpperCase();
 const identity_key=window.mcMasterCoverKey(x);
 if(!identity_key)return alert('No se ha podido identificar esta ficha; revisa editorial, cabecera y número.');
 const modal=document.getElementById('modal');
 const title=String(x.title||x.catalogHeader||x.series||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 modal.innerHTML='<div class="modalbox"><div class="modalhead"><b>Elegir y confirmar portada</b><button class="btn" id="mcContribBack">Cerrar</button></div><div class="modalbody"><div class="mc-contrib-record"><span class="mc-contrib-kicker">Ficha del Maestro</span><strong>'+title+'</strong><span class="mc-contrib-muted">'+(isbn?'ISBN '+isbn:'Editorial, serie y número identificados (sin ISBN)')+'</span></div><div class="mc-contrib-search"><div><b>2. Buscar y elegir portada</b><p class="mc-contrib-muted">¿No tienes el archivo? Busca una portada para esta edición y verifica que coincida antes de seleccionarla.</p></div><button class="btn primary" type="button" id="mcContribLookup">Buscar datos y portada</button></div><div id="mcContribLookupResults" class="mc-contrib-results" aria-live="polite"></div><details class="mc-contrib-upload" open><summary>1. Adjuntar portada al Maestro</summary><p class="mc-contrib-notice">Para aportar una imagen debes identificar la base de derechos. La publicación compartida requiere verificación; las aportaciones de otros usuarios permanecen en revisión.</p><div class="mc-contrib-formgrid"><label>Imagen (JPG, PNG o WebP; máximo 5 MB)<input id="mcContribFile" type="file" accept="image/jpeg,image/png,image/webp"></label><label>Derechos de uso (obligatorio)<select id="mcContribRights"><option value="">Selecciona la autorización</option><option value="own_work">Soy autor o titular de los derechos</option><option value="licensed">Tengo permiso o licencia para compartirla públicamente</option><option value="public_domain">La imagen es de dominio público</option></select></label><label class="mc-wide">Justificación / licencia (obligatoria)<input id="mcContribNote" placeholder="Origen y permiso comprobable"></label></div><div class="mc-contrib-actions"><span id="mcContribStatus" role="status"></span><button class="btn primary" id="mcContribSend">Añadir portada</button></div></details></div></div>';
 // Individual remote image selection: user validates the edition before submitting.
 const searchExtra=document.createElement('div');
 searchExtra.className='mc-contrib-direct';
 searchExtra.innerHTML='<label>También puedes pegar una URL de portada<input id="mcContribRemoteUrl" type="url" placeholder="https://.../portada.jpg" autocomplete="off"></label><button class="btn" type="button" id="mcContribUseUrl">Previsualizar portada</button><p id="mcContribRemoteStatus" class="mc-contrib-muted" role="status"></p><img id="mcContribSelectedPreview" alt="Portada elegida" style="display:none;max-height:200px;max-width:150px;object-fit:contain;border-radius:10px">';
 document.getElementById('mcContribLookupResults').after(searchExtra);
 // Primary action first: make local file upload the visible default. Move the
 // lookup and optional URL into a second card without recreating their nodes:
 // existing event handlers, selected remote images and upload validations stay intact.
 const contribBody=modal.querySelector('.modalbody');
 const contribUpload=modal.querySelector('.mc-contrib-upload');
 const contribSearch=modal.querySelector('.mc-contrib-search');
 const contribResults=document.getElementById('mcContribLookupResults');
 const contribLookupSection=document.createElement('section');
 contribLookupSection.className='mc-contrib-lookup-section';
 contribUpload.open=true;
 contribBody.insertBefore(contribUpload,contribSearch);
 contribBody.appendChild(contribLookupSection);
 contribLookupSection.append(contribSearch,contribResults,searchExtra);
 const contribFile=document.getElementById('mcContribFile');
 const contribFileHint=document.createElement('small');
 contribFileHint.className='mc-contrib-filehint';
 contribFileHint.textContent='Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.';
 contribFile.after(contribFileHint);
 contribFile.addEventListener('change',()=>{
  const selected=contribFile.files?.[0];
  contribFileHint.textContent=selected?'Archivo preparado: '+selected.name+' · '+(selected.size/1024/1024).toFixed(2)+' MB':'Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.';
 });
 const owner=session()?.user?.id==='0bcbe06d-263d-4ac1-a516-355d27d417f1';
 const send=modal.querySelector('#mcContribSend'),actions=send.closest('.mc-contrib-actions');
 const message=modal.querySelector('#mcContribStatus'),noteField=modal.querySelector('#mcContribNote');
 const chosen=document.createElement('div'),caption=document.createElement('strong');
 const inline=document.createElement('section');
 inline.id='mcCoverInlineConfirmation';
 inline.style.cssText='grid-column:1/-1;min-width:0;padding:10px;border:2px solid #54d7bb;background:#0b2836;border-radius:12px;scroll-margin:20px;display:none';
 const home=document.createElement('div');
 actions.before(home);
 const swap=document.createElement('button');
 swap.type='button';swap.className='btn';swap.textContent='Cambiar portada';
 const restore=()=>{
  inline.style.display='none';home.after(actions);inline.remove();
  remoteChoice=null;chosen.style.display='none';image.removeAttribute('src');markChoice(null);
  if(noteField.value===lastSource)noteField.value='';
  lastSource='';message.textContent='';
  modal.querySelector('#mcContribRemoteUrl').value='';
  modal.querySelector('#mcContribRemoteStatus').textContent='';
 };
 swap.onclick=()=>{if(!busy&&!done){restore();contribSearch.scrollIntoView({block:'nearest'})}};
 chosen.style.cssText='display:none;align-items:center;gap:12px;padding:4px;line-height:1.55;overflow-wrap:anywhere;margin-bottom:8px';
 chosen.setAttribute('role','status');
 const image=modal.querySelector('#mcContribSelectedPreview');
 image.referrerPolicy='no-referrer';
 image.style.maxHeight='min(28vh,185px)';image.style.maxWidth='38%';image.style.width='116px';
 chosen.append(image,caption);
 inline.append(chosen,swap);
 const actionText=owner?'Publicar en el Maestro':'Enviar a revisión';
 send.textContent=actionText;
 let remoteChoice=null,lastSource='',busy=false,done=false;
 function markChoice(selected){
  for(const btn of contribResults.querySelectorAll('[data-cover-choice]')){
   const on=btn===selected;
   btn.setAttribute('aria-pressed',String(on));
   btn.textContent=on?'✓ Portada seleccionada':'Elegir esta portada';
   btn.style.background=on?'#08705d':'';
  }
 }
 function showActions(selected){
  contribUpload.open=true;
  const anchor=selected?.closest('.mc-contrib-result')||contribSearch;
  anchor.after(inline);
  inline.append(actions);
  actions.style.marginTop='10px';
  inline.style.display='block';
  send.focus({preventScroll:true});
  inline.scrollIntoView({block:'center',behavior:'instant'});
 }
 contribFile.addEventListener('change',()=>{
   if(!contribFile.files?.length||busy||done)return;
   restore();
 });
 async function chooseRemoteCover(url,source,selected,label){
  if(busy||done)return;
  const status=document.getElementById('mcContribRemoteStatus'),preview=image;
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'||!parsed.hostname||parsed.username||parsed.password)throw Error('Se requiere una URL HTTPS de imagen.');
  remoteChoice={url:parsed.href,source:source||'Fuente externa'};
  contribFile.value='';
  contribFileHint.textContent='Si eliges un archivo, sustituirá a la portada seleccionada.';

  message.textContent='';status.textContent='';
  caption.textContent='✓ Portada seleccionada · '+(label||remoteChoice.source);
  chosen.style.display='flex';
  preview.onerror=()=>{caption.textContent='No se pudo mostrar la imagen. Comprueba el enlace o elige otra portada.'};
  preview.src=remoteChoice.url;preview.style.display='block';
  document.getElementById('mcContribRemoteUrl').value=remoteChoice.url;
  const sourceNote='Fuente: '+remoteChoice.source+' · '+remoteChoice.url;
  if(owner||!noteField.value||noteField.value===lastSource)noteField.value=sourceNote;
  lastSource=sourceNote;
  message.textContent=owner?'Pendiente de confirmar. Comprueba la portada antes de publicar.':'Revisa los derechos y la justificación antes de enviar.';
  showActions(selected);
  markChoice(selected);
 }
 document.getElementById('mcContribUseUrl').onclick=async()=>{try{await chooseRemoteCover(document.getElementById('mcContribRemoteUrl').value.trim(),'URL aportada por el usuario')}catch(e){document.getElementById('mcContribRemoteStatus').textContent='No se pudo abrir la imagen. Prueba con otra portada.'}};
 document.getElementById('mcContribLookupResults').addEventListener('click',async ev=>{
  const btn=ev.target.closest('[data-cover-choice]')||ev.target.closest('.mc-contrib-result img')?.closest('.mc-contrib-result')?.querySelector('[data-cover-choice]');
  if(!btn)return;
  const i=Number(btn.dataset.coverChoice),item=window.mcCoverLookupResults?.[i];
  if(!item){btn.textContent='Vuelve a buscar esta portada';return}
  try{await chooseRemoteCover(item.url,item.source,btn,item.label)}catch(e){btn.textContent='No se pudo abrir. Pulsa para reintentar';btn.setAttribute('aria-pressed','false')}
 });
 if(session()?.user?.id==='0bcbe06d-263d-4ac1-a516-355d27d417f1'){
  const rightsField=document.getElementById('mcContribRights')?.closest('label');
  const noteField=document.getElementById('mcContribNote')?.closest('label');
  if(rightsField)rightsField.hidden=true;
  if(noteField)noteField.hidden=true;
  const notice=modal.querySelector('.mc-contrib-notice');
  if(notice)notice.textContent='Elige una portada de la búsqueda o adjunta un archivo. Comprueba la edición y la autorización antes de publicar.';
  modal.querySelector('.mc-contrib-upload').open=true;
 }
 // Shared platform stylesheet owns this dialog's presentation. Avoid inline
 // overrides that previously made the form inconsistent with the app.
 const panel=modal.querySelector('.modalbox');panel?.classList.add('mc-contrib-modal');
 modal.querySelector('.modalhead b')?.classList.add('mc-contrib-title');
 modal.querySelectorAll('.modalbody label').forEach(label=>label.classList.add('mc-contrib-field','mc-wide'));
 modal.querySelector('.modalbody .muted')?.classList.add('mc-contrib-notice');
 modal.querySelector('#mcContribStatus')?.classList.add('mc-contrib-status');
 modal.classList.remove('hidden');
 const collection=typeof MCMasterUI!=='undefined'?MCMasterUI.collectionKey:'';
 const back=document.getElementById('mcContribBack');
 back.onclick=()=>{
  if(done&&owner&&collection&&typeof openMasterCollection==='function')return openMasterCollection(encodeURIComponent(collection));
  window.closeModal?.()
 };
 document.getElementById('mcContribLookup').onclick=async()=>{
  const button=document.getElementById('mcContribLookup'),box=document.getElementById('mcContribLookupResults');
  if(busy||done)return;
  if(inline.isConnected&&contribResults.contains(inline))contribSearch.after(inline);
  button.disabled=true;box.textContent='Consultando fuentes bibliográficas…';
  const safe=s=>String(s||'').replace(/[&<>"']/g,z=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[z]));
  const results=[],seen=new Set();
  window.mcCoverLookupResults=results;
  const add=(url,label,source,link)=>{if(!url||seen.has(url))return;seen.add(url);results.push({url,label,source,link})};
  const active=()=>box===document.getElementById('mcContribLookupResults')&&
    button===document.getElementById('mcContribLookup')&&!modal.classList.contains('hidden');
  const q={...x,catalogHeader:x.catalogHeader||x.series||'',series:x.series||x.catalogHeader||'',
    issueNr:String(x.issueNr??'').trim()||String(x.issue??'').trim(),isbn};
  const errors=[];
  try{
    // Match the collection editor, without rendering into the personal editor.
    const found=await window.mcLookupEdition(q,{menu:true,active});
    if(!active())return;
    errors.push(...(found?.errors||[]));
    const candidates=[...(found?.enriched||[])];
    // The open master row may not yet be in the local search index.
    const id=mcGcdId(q);
    if(id&&!candidates.some(c=>mcGcdId(c.data)===id)){
      const direct=await mcEnrichEditions(q,[{source:'Maestro',data:{...q,gcdId:id}}],errors);
      if(!active())return;
      candidates.unshift(...direct);
    }
    for(const item of candidates){
      const d=item.data||{},label=[d.title||d.catalogHeader||q.title||q.catalogHeader,
        d.publisher,d.issueNr!=null&&d.issueNr!==''?'nº '+d.issueNr:'',d.publicationDate||d.startYear,d.isbn].filter(Boolean).join(' · ');
      const source=item.source||'Búsqueda de ficha';
      const link=/^https:\/\//i.test(d.sourceUrl||'')?d.sourceUrl:'';
      for(const url of [d.coverUrl,...(Array.isArray(d.coverUrls)?d.coverUrls:[])]){
        if(typeof url==='string'&&/^https:\/\//i.test(url)){
         if(typeof mcPublicImageIds!=='undefined'&&mcGcdId(d)&&/^https:\/\/files\d*\.comics\.org\//.test(url))mcPublicImageIds.set(url,mcGcdId(d));
         add(url,label,source,link);
       }
      }
    }
  }catch(e){errors.push('Búsqueda de edición');console.warn('Búsqueda de candidatas del Maestro:',e)}
  if(!active())return;
  const code=isbn.replace(/[^0-9X]/gi,'');
  try{
   if(code&&!results.length){
    const k='ISBN:'+code;
    try{const r=await fetch('https://openlibrary.org/api/books?bibkeys='+encodeURIComponent(k)+'&format=json&jscmd=data');if(r.ok){const b=(await r.json())[k];if(b?.cover?.medium||b?.cover?.large)add(b.cover.large||b.cover.medium,b.title||title,'Open Library · ISBN',b.url||'https://openlibrary.org/isbn/'+code)}}catch{}
    try{const r=await fetch('https://www.googleapis.com/books/v1/volumes?q='+encodeURIComponent('isbn:'+code)+'&maxResults=5');if(r.ok){const j=await r.json();for(const it of j.items||[]){const d=it.volumeInfo||{};if(!(d.industryIdentifiers||[]).some(i=>String(i.identifier||'').replace(/[^0-9X]/gi,'')===code))continue;const u=d.imageLinks?.thumbnail||d.imageLinks?.smallThumbnail;if(u)add(u.replace(/^http:/,'https:'),d.title||title,'Google Books · ISBN',d.infoLink||'')}}}catch{}
   }
   // Solo resultados por edición comprobada o ISBN exacto; nunca por personaje.
   // Historical issues often lack ISBN and are absent from book-cover APIs.
   // Offer edition-specific source lookups without claiming that an image exists.
   const edition=[x.publisher||'',x.catalogHeader||x.series||'',q.issueNr,x.startYear||''].map(s=>String(s||'').trim()).filter(Boolean).join(' ');
   const lookupLinks=[];
   const gcdId=String(x.sourceId||x.id||'').replace(/^gcd_/i,'');
   if(/^\\d+$/.test(gcdId))lookupLinks.push({label:'Consultar ficha original en Grand Comics Database',url:'https://www.comics.org/issue/'+gcdId+'/'});
   if(edition){
     lookupLinks.push({label:'Buscar esta edición en Tebeosfera',url:'https://www.google.com/search?q='+encodeURIComponent('site:tebeosfera.com '+edition)});
     lookupLinks.push({label:'Buscar portada de esta edición',url:'https://www.google.com/search?tbm=isch&q='+encodeURIComponent(edition+' portada')});
   }
   const alternatives=lookupLinks.length?'<div class="mc-contrib-alternatives"><b>Fuentes para cómics sin ISBN</b><p class="mc-contrib-muted">Estas opciones abren una búsqueda de la edición identificada. No implican que exista una portada disponible ni autorizan copiarla.</p>'+lookupLinks.map(a=>'<a href="'+safe(a.url)+'" target="_blank" rel="noopener noreferrer">'+safe(a.label)+' ↗</a>').join('')+'</div>':'';
   if(!active())return;
   box.innerHTML=results.length?'<div class="mc-contrib-resultgrid">'+results.slice(0,12).map((a,i)=>'<div class="mc-contrib-result"><img src="'+safe(a.url)+'" loading="lazy" referrerpolicy="no-referrer" alt="Portada candidata" onerror="this.style.display=\'none\'"><span><b>'+safe(a.label)+'</b><small>'+safe(a.source)+'</small><button type="button" class="btn primary" data-cover-choice="'+i+'">Elegir esta portada</button><a href="'+safe(a.link||a.url)+'" target="_blank" rel="noopener noreferrer">Ver fuente ↗</a></span></div>').join('')+'</div><p class="mc-contrib-muted">Selecciona la imagen y revisa que coincida con la editorial, la serie y el número. Para confirmar, pulsa «'+actionText+'».</p>':'<p class="mc-contrib-muted">No hay portada automática para esta ficha. Puedes pegar una URL directa de imagen o consultar las fuentes siguientes.</p>';
   if(errors.length)box.innerHTML+='<p class="mc-contrib-muted">Puede que falten resultados. Vuelve a intentarlo más tarde.</p>';
   box.innerHTML+=alternatives;
  }catch(e){box.textContent='No se pudo completar la búsqueda. Vuelve a intentarlo.'}
  finally{button.disabled=false}

 };

 send.onclick=async()=>{
 if(busy||done)return;
 busy=true;send.disabled=true;contribFile.disabled=true;
 try{
 const status=document.getElementById('mcContribStatus'),button=document.getElementById('mcContribSend');
 let file=document.getElementById('mcContribFile').files[0];
 const rights=document.getElementById('mcContribRights').value,note=document.getElementById('mcContribNote').value.trim();
 const ownerSession=session()?.user?.id==='0bcbe06d-263d-4ac1-a516-355d27d417f1';
 if(!file&&remoteChoice){
   status.textContent='Capturando portada seleccionada…';
   try{
     const chosenUrl=remoteChoice.url;
     let blob=null;
     if(/^https:\/\/files\d*\.comics\.org\/img\/gcd\/covers_by_id\//i.test(chosenUrl)&&typeof mcPublicCoverBlob==='function'){
       blob=await mcPublicCoverBlob(chosenUrl);
     }
     if(!blob){
       const response=await fetch(chosenUrl,{mode:'cors',signal:AbortSignal.timeout(12000),credentials:'omit',referrerPolicy:'no-referrer'});
       if(!response.ok)throw Error('Imagen no disponible');
       blob=await response.blob();
     }
     if(!['image/jpeg','image/png','image/webp'].includes(blob.type)||blob.size>5242880||!blob.size)throw Error('La portada no es JPEG, PNG o WebP válido (máximo 5 MB).');
     const ext=blob.type==='image/png'?'png':blob.type==='image/webp'?'webp':'jpg';
     file=new File([blob],'portada-validada.'+ext,{type:blob.type});
   }catch(e){status.textContent='La fuente bloquea la captura desde el navegador. Abre la fuente y utiliza la subida manual.';return}
 }

 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5242880||!file.size){status.textContent='Selecciona una imagen válida de hasta 5 MB.';return}
 if(!ownerSession&&(!rights||note.length<20)){contribUpload.open=true;document.getElementById(!rights?'mcContribRights':'mcContribNote').focus();status.textContent='Indica los derechos de uso y una justificación verificable (mínimo 20 caracteres).';return}
 // No inventar permisos ni atribuir licencias no declaradas.
 button.disabled=true;status.textContent='Guardando portada…';
 try{
 const c=cfg(),user=await checked(c.url+'/auth/v1/user',{headers:authHeaders()}),ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
 const path=user.id+'/'+crypto.randomUUID()+'.'+ext;
 const directPublish=user.id==='0bcbe06d-263d-4ac1-a516-355d27d417f1';
 const upload=await fetch(c.url+'/storage/v1/object/master-contributions/'+path,{method:'POST',headers:{...authHeaders(),'Content-Type':file.type,'x-upsert':'false'},body:file});
 if(!upload.ok){const e=await upload.json().catch(()=>({}));throw Error('Almacenamiento privado (HTTP '+upload.status+'): '+[e.code,e.error,e.message].filter(Boolean).join(' · ')+'; vuelve a iniciar sesión si indica falta de autorización.')}
 if(directPublish){
   status.textContent='Publicando portada en el Maestro compartido…';
   const response=await fetch(c.url+'/functions/v1/publish-master-cover',{method:'POST',headers:{...authHeaders(true)},body:JSON.stringify({private_path:path,identity_key,isbn:isbn||null})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw Error([result.error||'No se pudo publicar la portada',result.code,result.detail].filter(Boolean).join(' · '));
   approved[identity_key]=result.cover_url;lastRead=Date.now();
   const row=(typeof MCMasterUI!=='undefined'?MCMasterUI.activeIssueRows||[]:[]).find(y=>String(y.id)===String(x.id));
   if(row)row.coverUrl=result.cover_url;
   x.coverUrl=result.cover_url;
   if(typeof MCMasterUI!=='undefined')for(const entry of MCMasterUI.rows||[])if(x.id&&String(entry.id)===String(x.id))entry.coverUrl=result.cover_url;
   status.textContent='Portada publicada. Ya está disponible en el Maestro compartido.';
   if(typeof MCMasterUI!=='undefined'){
     const group=MCMasterUI.visibleGroups?.get(collection);
     for(const entry of [...(group?.rows||[]),...(MCMasterUI.activeDisplayedRows||[])])if(x.id&&String(entry.id)===String(x.id))entry.coverUrl=result.cover_url;
     if(collection)back.textContent='Volver a la colección';
   }
   done=true;button.textContent='Publicada';return;
 }
 try{await checked(c.url+'/rest/v1/'+PROPOSALS,{method:'POST',headers:{...authHeaders(true),Prefer:'return=representation'},body:JSON.stringify({user_id:user.id,isbn:isbn||null,identity_key,bibliographic_identity:{publisher:x.publisher||'',series:x.catalogHeader||x.series||'',volume:x.volume||'',stage:x.stage||'',startYear:x.startYear||'',issueNr:x.issueNr||x.issue||'',publicationDate:x.publicationDate||'',master_id:x.id||''},title:x.title||x.catalogHeader||x.series||'',original_filename:file.name,private_path:path,rights_basis:rights,rights_note:note})})}
 catch(e){await fetch(c.url+'/storage/v1/object/master-contributions/'+path,{method:'DELETE',headers:authHeaders()}).catch(()=>{});throw e}
 status.textContent='Portada recibida para revisión. La publicación directa está reservada al administrador.';done=true;button.textContent='Enviada';
 }catch(e){status.textContent='No se pudo enviar la portada. Comprueba tu conexión e inténtalo de nuevo.';button.disabled=false}
 }finally{
  busy=false;send.disabled=done;contribFile.disabled=done;
  if(done){swap.hidden=true;contribFile.disabled=true;contribLookupSection.querySelectorAll('button').forEach(el=>el.disabled=true);if(inline.isConnected)caption.textContent=owner?'✓ Portada publicada en el Maestro':'✓ Portada enviada para revisión'}
  if(send.isConnected&&(owner||done))message.scrollIntoView({block:'nearest'});
 }
 };
};
})();