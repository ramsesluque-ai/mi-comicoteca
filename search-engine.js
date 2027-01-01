'use strict';
/* MI COMICOTECA v31-master
   Motor único: búsqueda inmediata contra Maestro España estático + overlay local.
   La consulta individual completa créditos por identificadores exactos. */

const MC_SEARCH_BUILD='v32-title';
const MCSearch={ficha:[],quick:[],selectedFicha:0,selectedQuick:0,quickId:'',quickEncoded:'',quickScroll:0,lastDataOnly:0};
const MCMasterData={base:'./master-data/',index:null,overrides:null,isbnIndex:null,chunks:new Map()};

function mcSENorm(v){return norm(String(v??''));}
function mcSECode(v){return String(v??'').replace(/[^0-9Xx]/g,'').toUpperCase();}
function mcSEIssue(v){
 const raw=String(v??'').trim().toLowerCase();
 const match=raw.match(/^(?:#|n(?:[.º°o]|úm(?:ero)?\.?|um(?:ero)?\.?)*)?\s*0*(\d+[a-z]?)(?:\s+de\s+\d+)?$/i);
 if(match)return match[1];
 return raw.replace(/[º°]/g,'').replace(/\s+/g,'').replace(/^0+(?=\d)/,'');
}
function mcSEIssueExact(a,b){return !!mcSEIssue(a)&&mcSEIssue(a)===mcSEIssue(b)}
function mcSETokens(v){
 const stop=new Set(['de','del','la','el','los','las','y','e','vol','volumen','serie','etapa','ediciones']);
 // Match punctuation, bracketed subtitles, accents and repeated words without altering stored titles.
 return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/[^a-z0-9]+/g,' ').split(/\s+/).filter(x=>x&&x.length>1&&!stop.has(x));
}
function mcSESeriesScore(a,b){
 const key=mcTitleKey(a);if(key&&key===mcTitleKey(b))return 1;
 const A=[...new Set(mcSETokens(a))],B=[...new Set(mcSETokens(b))];
 if(!A.length||!B.length)return 0;
 const inter=A.filter(x=>B.includes(x)).length;
 // Require coverage of both titles: a generic 'Batman' must not match every Batman subtitle.
 return inter/Math.max(A.length,B.length);
}
function mcSECanonPub(v){const n=mcSENorm(v);const rules=[['ECC',/\becc\b/],['Panini',/panini/],['Planeta \/ DeAgostini',/planeta|deagostini|^(?:comics? )?forum$/],['Zinco',/zinco/],['Vértice',/vertice/],['Bruguera',/bruguera/],['Novaro',/novaro/],['Norma',/norma/],['Glénat',/glenat/],['Salvat',/salvat/],['Astiberri',/astiberri/],['Toutain',/toutain/],['La Cúpula',/cupula/],['Dolmen',/dolmen/],['Milky Way',/milky way/],['Ivrea',/ivrea/],['Distrito Manga',/distrito manga/],['Yermo',/yermo/],['Aleta',/aleta/],['Ediciones B',/ediciones b|grupo zeta/],['Montena',/montena/]];for(const [k,r] of rules)if(r.test(n))return k;return String(v||'').trim()}
function mcSEPubCompatible(a,b){const A=mcSENorm(mcSECanonPub(a)),B=mcSENorm(mcSECanonPub(b));if(!A||!B)return true;return A===B||A.includes(B)||B.includes(A)}
function mcSEMergeCovers(...lists){const out=[];for(const l of lists.flat()){const u=String(l||'').trim().replace(/^http:/,'https:');if(/^https?:\/\//i.test(u)&&!out.includes(u))out.push(u)}return out}
function mcSECandidate(source,data,score=0,covers=[]){const all=mcSEMergeCovers(covers,data?.coverUrls||[],data?.coverUrl||'');return{source,data:{...data,coverUrls:all,coverUrl:all[0]||''},score}}
function mcSECandidateKey(c){const d=c.data||{};return[mcSECode(d.isbn),mcSENorm(d.publisher),mcSENorm(d.series),mcSEIssue(d.issueNr),mcSENorm(d.title)].join('|')}
// A new reviewed ECC catalog revision must not be hidden by a force-cached JSON chunk.
const MC_ECC_CATALOG_REV='20261112-ecc-refresh1';
async function mcSEFetchJSON(rel){const eccChunk=/^publishers\/ecc-\d+\.json$/.test(rel);const url=MCMasterData.base+rel+(eccChunk?'?v='+MC_ECC_CATALOG_REV:'');const r=await fetch(url,{cache:eccChunk?'no-cache':'force-cache'});if(!r.ok)throw Error('No se pudo leer Maestro España: '+rel+' ('+r.status+')');return r.json()}
async function mcSEMasterIndex(){return MCMasterData.index||(MCMasterData.index=await mcSEFetchJSON('index.json'))}
async function mcSEOverrides(){return MCMasterData.overrides||(MCMasterData.overrides=await mcSEFetchJSON('cover-overrides.json').catch(()=>({})))}
async function mcSEIsbnIndex(){return MCMasterData.isbnIndex||(MCMasterData.isbnIndex=await mcSEFetchJSON('isbn-index.json'))}
async function mcSEChunk(rel){if(MCMasterData.chunks.has(rel))return MCMasterData.chunks.get(rel);const rows=await mcSEFetchJSON(rel);MCMasterData.chunks.set(rel,rows);return rows}
async function mcSEChunks(paths){const out=[];for(const p of [...new Set(paths)])out.push(...await mcSEChunk(p));return out}
function mcSEPublisherMeta(idx,pub){const cp=mcSECanonPub(pub),n=mcSENorm(cp);let list=(idx.publishers||[]).filter(p=>mcSENorm(p.publisher)===n);if(!list.length)list=(idx.publishers||[]).filter(p=>mcSEPubCompatible(cp,p.publisher));return list}
function mcSERowMatch(x,r){const code=mcSECode(x.isbn||''),rowCode=mcSECode(r.isbn||r.barcode||''),wanted=mcSEIssue(x.issueNr??x.issue??''),actual=mcSEIssue(r.issueNr??r.issue??'');const isbnExact=!!code&&(code===rowCode||mcSameBook(x,r));if(code&&rowCode&&!isbnExact)return false;if(wanted&&actual&&!/^(único|unico)$/i.test(wanted)&&!mcSEIssueExact(wanted,actual))return false;if(x.publisher&&r.publisher&&!mcSEPubCompatible(x.publisher,r.publisher))return false;const qs=x.catalogHeader||x.series||'',rs=r.catalogHeader||r.series||'';if(qs&&rs&&mcSESeriesScore(qs,rs)<0.55&&!isbnExact)return false;return isbnExact||!!actual||(/^(único|unico)$/i.test(wanted)&&mcSESeriesScore(qs,rs)>=0.8)}
function mcSEBibliographic(v){const x=String(v??'').trim();return /^(?:-1|0|null|none|undefined|nan)$/i.test(x)?'':x}
function mcExtraBibliography(r){
 const extra={};
 for(const k of ['subtitle','edition','legalDeposit','arc','universe','character','color','creditSource','synopsis']){
   const v=k==='synopsis'?r.synopsis||r.summary||r.sinopsis:r[k];
   if(typeof v==='string'&&mcSEBibliographic(v))extra[k]=v.trim();
 }
 if(Array.isArray(r.bookStories)){
   const stories=r.bookStories.map(t=>{
     const story={...mcCredits(t)};
     for(const k of ['source','title','plot'])if(typeof t?.[k]==='string')story[k]=t[k];
     return story;
   }).filter(t=>t.title||t.plot);
   if(stories.length)extra.bookStories=stories;
 }
 return extra;
}
function mcFillBibliography(row,d){
 const next={...row},known=mcCredits(row),extra=mcExtraBibliography(d);
 let changed=false;
 const blank=v=>!String(v??'').trim();
 const previous=row.synopsis||row.summary||row.sinopsis;
 for(const k of ['publisher','catalogHeader','series','title','volume','stage','startYear','pages','format','publicationDate','isbn',...Object.keys(extra)]){
   if(k==='bookStories'||(k==='synopsis'&&!blank(previous)))continue;
   let v=k==='catalogHeader'?d.series:extra[k]??d[k];
   if(k==='publicationDate')v=String(v||'').replace(/-00(-00)?$/,'');
   if((blank(row[k])||(k==='publicationDate'&&String(row[k])==='-1'))&&typeof v!=='object'&&mcSEBibliographic(v)&&v!=='was ongoing series'){
     next[k]=v;changed=true;
   }
 }
 if(!row.editionEvidence&&d.sourceUrl?.startsWith?.('https://proyectodc.com/serie.php?item=')){
   const hit=window.mcSpanishSeries?.dcLookup?.(row);
   if(hit?.confirmed&&hit.candidate.data.sourceUrl===d.sourceUrl&&String(next.publicationDate||'').slice(0,4)===hit.candidate.data.publicationDate.slice(0,4)){
     next.editionEvidence={series:[row.publisher,row.catalogHeader||row.series,row.volume,row.stage,row.startYear],number:String(row.issueNr||row.issue),year:String(next.publicationDate).slice(0,4),source:d.sourceUrl};changed=true;
   }
 }
 if(!row.bookStories?.length&&extra.bookStories&&(blank(previous)||previous===extra.synopsis)){
   next.bookStories=extra.bookStories;changed=true;
 }
 if((Array.isArray(row.authors)||typeof row.authors==='string')&&mcNames(row.authors)&&Object.keys(mcCredits(d)).some(k=>!known[k])){
   next.authors={...known,unspecified:mcNames(row.authors)};changed=true;
 }
 if(!next.authors||typeof next.authors==='object'&&!Array.isArray(next.authors)){
   for(const [role,name] of Object.entries(mcCredits(d)))if(!known[role]&&blank(next.authors?.[role])){
     next.authors={...next.authors,[role]:name};changed=true;
   }
 }
 return {next,changed};
}
function mcJoinEdition(a,b){
 const covers=mcSEMergeCovers(a.coverUrl,a.coverUrls||[],b.coverUrl,b.coverUrls||[]);
 const out={...a,...mcCredits(a,b),coverUrl:covers[0]||'',coverUrls:covers};
 for(const k of ['documentedMaster','gcdId','issueNr','publisher','series','title','volume','stage','startYear','pages','format','publicationDate','isbn',...Object.keys(mcExtraBibliography(b))]){
   if(!out[k]&&b[k])out[k]=b[k];
 }
 return out;
}
function mcSEFromRow(x,r,overrides){const code=mcSECode(r.isbn||r.barcode||''),o=overrides[code]||{},covers=mcSEMergeCovers(o.coverUrl,r.coverUrl);let score=3000;if(code&&code===mcSECode(x.isbn||''))score+=9000;if(mcSEIssueExact(x.issueNr??x.issue??'',r.issueNr??r.issue??''))score+=3000;if(mcSESeriesScore(x.catalogHeader||x.series||'',r.catalogHeader||r.series||'')>.9)score+=1500;if(x.startYear&&String(x.startYear)===String(r.startYear||''))score+=600;if(x.volume&&String(x.volume)===String(r.volume||''))score+=300;if(covers.length)score+=2000;return mcSECandidate(o.source?('Maestro España · '+o.source):'Maestro España',{...mcExtraBibliography(r),...mcExtraBibliography(o),...mcCredits(r,o),gcdId:mcGcdId(r),title:o.title||r.title||'',publisher:o.publisher||r.publisher||x.publisher||'',publicationDate:mcSEBibliographic(o.publicationDate||r.publicationDate),pages:mcSEBibliographic(o.pages||r.pages),isbn:mcSEBibliographic(o.isbn||r.isbn),series:o.series||r.catalogHeader||r.series||x.catalogHeader||x.series||'',issueNr:o.issueNr??r.issueNr??r.issue??'',volume:r.volume||'',stage:r.stage||'',startYear:r.startYear||'',format:r.format||'',color:r.color||'',coverUrl:covers[0]||'',coverUrls:covers,sourceUrl:o.sourceUrl||r.sourceUrl||'',barcode:r.barcode||r.ean||r.upc||'',edition:o.edition||r.edition||''},score,covers)}
function mcSEValid(x,c,needCover=true){const d=c?.data||{},wanted=mcSEIssue(x.issueNr??x.issue??''),code=mcSECode(x.isbn||'');if(wanted&&!/^(único|unico)$/i.test(wanted)&&d.issueNr&&!mcSEIssueExact(wanted,d.issueNr))return false;if(code&&d.isbn&&mcSECode(d.isbn)!==code&&!mcSameBook(x,d))return false;const q=x.catalogHeader||x.series||'',s=d.series||q;if(q&&s&&mcSESeriesScore(q,s)<0.55&&!(code&&mcSECode(d.isbn)===code))return false;if(x.publisher&&d.publisher&&!mcSEPubCompatible(x.publisher,d.publisher))return false;if(needCover&&!d.coverUrl)return false;return!!(d.title||d.series||d.isbn||d.publisher)}
function mcSESort(x,a,b){return Number(b.score||0)-Number(a.score||0)}

// Bibliographic overlay only. An unavailable network never hides the static Maestro.
const mcCatalogReads=new Map(),mcPublicImageIds=new Map(),mcPublicImages=new Map();
async function mcCatalogBooks(pub='',code=''){
 const cfg=window.MI_COMICOTECA_CLOUD;
 if(!cfg?.url||typeof MC_ACCOUNT_ID!=='string'||!MC_ACCOUNT_ID)return [];
 const key=JSON.stringify([MC_ACCOUNT_ID,pub,code]),old=mcCatalogReads.get(key);
 if(old?.until>Date.now())return old.promise;
 const promise=(async()=>{
  for(const storage of [localStorage,sessionStorage]){
   const auth=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   if(!auth?.access_token||auth.user?.id!==MC_ACCOUNT_ID)continue;
   const rows=[];
   let cursor_key='';
   for(;;){
    const res=await fetch(cfg.url+'/rest/v1/rpc/mc_master_catalog',{method:'POST',
     headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
     body:JSON.stringify({pub,code,cursor_key}),signal:AbortSignal.timeout(6000)});
    if(!res.ok)throw Error('Maestro HTTP '+res.status);
    const page=await res.json();
    if(!Array.isArray(page))throw Error('Catálogo no disponible');
    rows.push(...page);
    if((!pub&&!code)||page.length<500||!page.at(-1)?.id||page.at(-1).id===cursor_key)break;
    cursor_key=page.at(-1).id;
   }
   for(const row of rows)if(row.coverUrl&&row.gcdId)mcPublicImageIds.set(row.coverUrl,row.gcdId);
   return rows;
  }
  return [];
 })().catch(()=>[]);
 if(mcCatalogReads.size>32)mcCatalogReads.delete(mcCatalogReads.keys().next().value);
 mcCatalogReads.set(key,{promise,until:Date.now()+60000});
 return promise;
}
function mcMergeCatalog(rows,books){
 const out=rows.slice(),ids=new Map(),codes=new Map(),keys=new Map();
 const key=r=>[r.publisher,r.catalogHeader||r.series,r.issueNr??r.issue,r.volume,r.stage,r.startYear,r.edition].map(v=>mcSENorm(v??'')).join('|');
 function remember(r,i){
  if(r.id)ids.set(String(r.id),i);
  if(r.isbn)codes.set(mcSECode(r.isbn),i);
  const k=key(r);keys.set(k,keys.has(k)?-1:i);
 }
 out.forEach(remember);
 for(const b of books){
  let i=ids.get(b.id);
  if(i==null&&b.isbn){
   const byCode=codes.get(mcSECode(b.isbn));
   if(byCode!=null&&!mcDifferentIssue(out[byCode],b)&&!mcSharedIssueCodes.has(mcBookCode(b)))i=byCode;
  }
  if(i==null)i=keys.get(key(b));
  if(i==null){remember(b,out.length);out.push(b);continue}
  if(i<0)continue;
  const r=out[i];
  if((mcGcdId(r)&&b.gcdId&&mcGcdId(r)!==b.gcdId)||(r.isbn&&b.isbn&&mcSECode(r.isbn)!==mcSECode(b.isbn)))continue;
  const next={...r};
  for(const [k,v] of Object.entries(b))if(v&&(!next[k]||next[k]==='-1'||(k==='format'&&next[k]==='was ongoing series'))&&k!=='id')next[k]=v;
  out[i]=next;
 }
 return out;
}
if(typeof document!=='undefined')document.addEventListener('error',async e=>{
 const img=e.target,url=img?.src;
 if(img?.tagName!=='IMG'||!mcPublicImageIds.has(url)||!img.closest?.('.unified-result,.mc-contrib-result,.scan-found'))return;
 const blob=await mcPublicCoverBlob(url);
 if(!blob||!img.isConnected||img.src!==url)return;
 const tmp=URL.createObjectURL(blob);
 const free=()=>URL.revokeObjectURL(tmp);
 img.addEventListener('load',free,{once:true});img.addEventListener('error',free,{once:true});
 img.style.display='';img.src=tmp;
},true);
async function mcPublicCoverBlob(url){
 const id=mcPublicImageIds.get(url);
 if(!id)return null;
 if(mcPublicImages.has(url))return mcPublicImages.get(url);
 try{
  const data=await mcGcdRequest({id,image:'1'});
  if(data.url!==url||!data.jpeg||data.jpeg.length>320000)return null;
  const blob=new Blob([Uint8Array.from(atob(data.jpeg),c=>c.charCodeAt(0))],{type:'image/jpeg'});
  if(mcPublicImages.size>=32)mcPublicImages.delete(mcPublicImages.keys().next().value);
  mcPublicImages.set(url,blob);return blob;
 }catch{return null}
}
function mcSourceNotice(errors){
 const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const html=[...new Set(errors)].map(msg=>{
  const name=msg.split(' (')[0],end=mcProviderPause.get(name);
  if(!end||end<=Date.now())return escape(msg);
  return escape(name)+' · <span data-mc-until="'+end+'">En pausa</span>';
 }).join(', ');
 if(html.includes('data-mc-until')&&!mcSourceNotice.timer){
  const tick=()=>{
   let active=false;
   for(const el of document.querySelectorAll?.('[data-mc-until]')||[]){
    const s=Math.max(0,Math.ceil((Number(el.dataset.mcUntil)-Date.now())/1000));
    el.textContent=s?'Reintentar en '+Math.floor(s/60)+':'+String(s%60).padStart(2,'0'):'Ya puedes reintentar';
    if(s)active=true;else el.removeAttribute('data-mc-until');
   }
   mcSourceNotice.timer=active?setTimeout(tick,1000):null;
  };
  mcSourceNotice.timer=setTimeout(tick,20);
 }
 return html;
}
// One authenticated read for the selected edition IDs, independent of upstream quota.
// If preflight fails the ordinary per-edition path still works.
async function mcBatchCache(rows){
 const cfg=window.MI_COMICOTECA_CLOUD;
 if(!cfg?.url||typeof MC_ACCOUNT_ID!=='string'||!MC_ACCOUNT_ID)return null;
 const uid=MC_ACCOUNT_ID,ids=[...new Set(rows.map(mcGcdId).filter(Boolean))].slice(0,250);
 try{
  for(const storage of [localStorage,sessionStorage]){
   const auth=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   if(!auth?.access_token||auth.user?.id!==uid)continue;
   const res=await fetch(cfg.url+'/rest/v1/rpc/mc_master_batch_cache',{
    method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({issue_ids:ids}),signal:AbortSignal.timeout(8000)
   });
   if(!res.ok)return null;
   const data=await res.json();
   if(!data?.hits||uid!==MC_ACCOUNT_ID)return null;
   const until=Date.now()+Math.max(0,Math.min(86400000,Number(data.wait_ms)||0));
   mcProviderPause.set('GCD',until);
   const hits=new Map();
   for(const id of ids){
    const value=data.hits[id];
    if(value&&String(value.id)===id)hits.set(id,value);
   }
   return {uid,hits,checked:new Set(ids)};
  }
 }catch{}
 return null;
}

// Shared recovery for the editor, cover searches, selections and scanner.

// Edition-level references checked against the individual records, including nonstandard filenames.
const mcTebeoEditions=(()=>{
 const magos=[
 "_/1/magos_del_humor_bruguera_1971_1.jpg",
 "_/2/magos_del_humor_bruguera_1971_2.jpg",
 "_/3/magos_del_humor_bruguera_1971_3.jpg",
 "_/4/magos_del_humor_bruguera_1971_4.jpg",
 "_/5/magos_del_humor_bruguera_1971_5.jpg",
 "_/6/magos_del_humor_bruguera_1971_6.jpg",
 "_/7/magos_del_humor_bruguera_1971_7.jpg",
 "_/8/magos_del_humor_bruguera_1971_8.jpg",
 "_/9/magos_del_humor_bruguera_1971_9.jpg",
 "1/0/magos_del_humor_bruguera_1971_10.jpg",
 "1/1/magos_del_humor_bruguera_1971_11.jpg",
 "1/2/magos_del_humor_bruguera_1971_12.jpg",
 "1/3/magos_del_humor_bruguera_1971_13.jpg",
 "1/4/magos_del_humor_bruguera_1971_14.jpg",
 "1/5/magos_del_humor_bruguera_1971_15.jpg",
 "2/6/magos_del_humor_1971_bruguera_16-S4826.jpg",
 "1/7/magos_del_humor_bruguera_1971_17.jpg",
 "1/8/magos_del_humor_bruguera_1971_18.jpg",
 "1/9/magos_del_humor_bruguera_1971_19.jpg",
 "2/0/magos_del_humor_bruguera_1971_20.jpg",
 "2/1/mh21.jpg"
].map((file,i)=>({
  publisher:'Bruguera',series:'Magos del Humor',startYear:'1971',issueNr:String(i+1),format:'Cartoné',
  coverUrl:'https://www.tebeosfera.com/T3content/img/T3_numeros/'+file,
  sourceUrl:'https://www.tebeosfera.com/numeros/magos_del_humor_1971_bruguera_'+(i+1)+'.html'
 }));
 const joker=[['9788419866134','2023-09-13'],['9788419866950','2023-10-10'],['9788419920478','2023-11-14'],['9788419972057','2023-12-14'],['9788419972729','2024-01-17'],['9788410108226','2024-02-14']].map(([isbn,publicationDate],i)=>({
  publisher:'ECC',series:'Batman: Caballero Blanco presenta Generación Joker',issueNr:String(i+1),startYear:'2023',
  title:'Generación Joker '+(i+1)+' de 6',isbn,publicationDate,pages:'36',format:'Grapa',gcdId:String(2730412+i),
  sourceUrl:'https://www.tebeosfera.com/numeros/generacion_joker_2023_ecc_-batman_caballero_blanco_presenta-_'+(i+1)+'.html',
  coverUrl:mcSpanishImage(isbn)
 }));
 return [...magos,...joker];
})();
function mcTebeoMatch(x){
 const num=mcSEIssue(x.issueNr||x.issue||''),code=mcBookCode(x),id=mcGcdId(x);
 if(x.variant||x.variantOf||x.edition||x.volume&&!/^(?:vol(?:umen)?\.?\s*)?(?:1|i)$/i.test(x.volume))return;
 if((x.isbn||x.barcode||x.ean||x.upc)&&!code)return;
 const name=v=>mcRecoveryKey(String(v||'').replace(/\s*(?:n[úu]m(?:ero)?\.?|#|n[º°])\s*\d+(?:\s+de\s+\d+)?\s*$/i,''));
 const head=name(x.catalogHeader||x.series||x.title),pub=mcSECanonPub(x.publisher||'');
 const hit=mcTebeoEditions.find(d=>{
   if((pub&&pub!==d.publisher)||(num&&num!==d.issueNr)||(code&&code!==d.isbn)||(id&&d.gcdId&&id!==d.gcdId))return false;
   if(x.startYear&&String(x.startYear)!==d.startYear)return false;
   if(d.publicationDate&&x.publicationDate&&/^\d{4}-\d\d-\d\d$/.test(x.publicationDate)&&!x.publicationDate.endsWith('-00')&&d.publicationDate!==x.publicationDate)return false;
   if(code||id&&id===d.gcdId)return true;
   if(!num||!pub)return false;
   if(d.publisher==='Bruguera')return head==='magosdelhumor'&&String(x.startYear)==='1971'&&!x.stage;
   const aliases=['generacionjoker','caballeroblancopresentageneracionjoker','batmangeneracionjoker','batmancaballeroblancogeneracionjoker',name(d.series)];
   return aliases.includes(head)||aliases.includes(head+name(x.series))||aliases.includes(head+name(x.title))||
     (['batman','batmancaballeroblanco','batmancaballeroblancopresenta'].includes(head)&&[x.series,x.title,x.stage].some(v=>name(v)==='generacionjoker'));
 });
 return hit?{...hit}:null;
}
function mcTebeoCandidate(x){
 const d=mcTebeoMatch(x);
 if(!d)return;
 const c=mcSECandidate(d.isbn?'Tebeosfera · Casa del Libro · ISBN':'Tebeosfera · Bruguera 1971',d,18000);
 return {...c,reviewed:true,seriesExact:true};
}

let mcRecoveryShelf;
// Publisher identifiers reused across issues. Also detect new collisions at read time.
const mcSharedIssueCodes=new Set(['8485604172','8439502834','8485475011','848560427X','8485604261','9788416475193','9788416711291'].map(id=>mcBookCode({isbn:id})));
function mcRememberIssues(rows){
 const seen=new Map();
 for(const r of rows){
   if(!r.isbn)continue;
   const code=mcBookCode(r),n=mcSEIssue(r.issueNr??r.issue);
   if(!code||!n)continue;
   if(seen.has(code)&&seen.get(code)!==n)mcSharedIssueCodes.add(code);
   seen.set(code,n);
 }
}
function mcDifferentIssue(a,b){
 const n=mcSEIssue(a.issueNr??a.issue),m=mcSEIssue(b.issueNr??b.issue);
 return !!(n&&m&&n!==m);
}
function mcRecoveryKey(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')}
async function mcRecoveryRows(x,codes=[]){
 if(!mcRecoveryShelf||mcRecoveryShelf.until<Date.now()){
  const build=async()=>{
   const groups=await Promise.allSettled([
    mcTebeoEditions.filter(r=>r.isbn),
    Promise.resolve().then(()=>mcManualAdditions()),Promise.resolve().then(()=>mcNovedadesArchive()),
    fetch('novedades-editoriales.json',{signal:AbortSignal.timeout(4500)}).then(r=>r.json()).then(j=>j.items)
   ]);
   const map=new Map();
   for(const g of groups)for(const r of Array.isArray(g.value)?g.value:[]){
    if(!r?.publisher||!(r.series||r.catalogHeader||r.title))continue;
    const keys=['isbn','barcode','ean','upc'].flatMap(k=>mcScanFieldCodes(r[k])).map(c=>'c'+c);
    for(const n of [r.catalogHeader,r.series,r.title])if(n)keys.push('s'+mcRecoveryKey(n));
    for(const k of new Set(keys)){if(!map.has(k))map.set(k,[]);map.get(k).push(r)}
   }
   return map;
  };
  mcRecoveryShelf={until:Date.now()+60000,promise:build()};
 }
 const map=await mcRecoveryShelf.promise;
 const keys=codes.length?codes.map(c=>'c'+c):[x.catalogHeader,x.series,x.title].filter(Boolean).map(n=>'s'+mcRecoveryKey(n));
 return [...new Set(keys.flatMap(k=>map.get(k)||[]))].filter(r=>{
   if(codes.length)return mcScanExact(r,codes);
   const num=mcSEIssue(x.issueNr??x.issue);
   return !!x.publisher&&mcSEPubCompatible(x.publisher,r.publisher)&&
     (num?mcSEIssueExact(num,r.issueNr??r.issue):!mcSEIssue(r.issueNr??r.issue));
 });
}
async function mcRecoveryPrivate(x,errors){
 if(typeof MC_ACCOUNT_ID!=='string'||MC_ACCOUNT_ID!=='0bcbe06d-263d-4ac1-a516-355d27d417f1')return [];
 const cfg=window.MI_COMICOTECA_CLOUD,code=mcBookCode(x),q=x.catalogHeader||x.series||x.title||'',number=mcSEIssue(x.issueNr??x.issue);
 if(!cfg?.url||(!code&&(!x.publisher||!q||x.barcode||x.isbn)))return [];
 try{
  for(const storage of [localStorage,sessionStorage]){
   const auth=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   if(!auth?.access_token||auth.user?.id!==MC_ACCOUNT_ID)continue;
   const res=await fetch(cfg.url+'/rest/v1/rpc/mc_editorial_agent',{method:'POST',
    headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({op:'recovery',args:{code,q,number}}),signal:AbortSignal.timeout(4200)});
   if(!res.ok)throw Error();
   const rows=await res.json();
   if(MC_ACCOUNT_ID!==auth.user.id)return [];
   return rows.filter(r=>(code?mcBookCode(r)===code:mcRecoveryKey(q)===mcRecoveryKey(r.series)&&
     (number?mcSEIssueExact(number,r.issueNr):!r.issueNr))&&mcSEPubCompatible(x.publisher,r.publisher)&&
     (!number||!r.issueNr||mcSEIssueExact(number,r.issueNr))&&
     ['volume','stage','startYear','edition'].every(k=>!x[k]||!r[k]||mcSENorm(x[k])===mcSENorm(r[k])))
     .map(r=>mcSECandidate('Agente privado · verificar edición',mcScanClean(r)));
  }
 }catch{errors.push('Agente editorial')}
 return [];
}
const mcRecoveryImages=new Map();
async function mcRecoveryCover(code,skipSpain=false){
 const key=code+':'+skipSpain;
 if(mcRecoveryImages.get(key)?.until>Date.now())return mcRecoveryImages.get(key).task;
 const urls=[['Open Library','https://covers.openlibrary.org/b/isbn/'+code+'-L.jpg?default=false']];
 if(!skipSpain)urls.push(['Casa del Libro',mcSpanishImage(code)],['Ifara Libros','https://ifaralibros.es/wp-content/uploads/'+code+'.jpg']);
 const task=Promise.any(urls.map(async ([name,url])=>{
   const cover=await mcLoadCover(url);
   if(!cover)throw Error();
   return [cover,name];
 })).catch(()=>[]);
 if(mcRecoveryImages.size>=200)mcRecoveryImages.delete(mcRecoveryImages.keys().next().value);
 mcRecoveryImages.set(key,{task,until:Date.now()+180000});
 return task;
}

async function mcSEStaticMaster(x,context={}){
  const idx=await mcSEMasterIndex().catch(()=>({})),over=await mcSEOverrides().catch(()=>({})),codes=mcScanCodes(x.isbn||x.barcode||x.ean||x.upc),code=mcScanISBN(codes)||codes[0]||mcSECode(x.isbn||''),paths=[];
  if(code){const index=await mcSEIsbnIndex().catch(()=>({})),refs=[...new Set([code,...codes])].flatMap(k=>index[k]||[]);for(const ref of refs)if(ref?.[0])paths.push(ref[0])}
  if(!paths.length&&x.publisher){for(const p of mcSEPublisherMeta(idx,x.publisher))paths.push(...(p.chunks||[]))}
  const groupKey=JSON.stringify([paths,x.publisher||'',code]);
  const prior=context.publisherBatch?.key===groupKey?context.publisherBatch:null;
  const pub=mcSECanonPub(x.publisher)==='Planeta / DeAgostini'?'Planeta / DeAgostini':x.publisher||'';
  const rows=prior?.rows||await (async()=>{
    const [staticRows,online]=await Promise.all([
      paths.length?mcSEChunks([...new Set(paths)]).catch(()=>[]):[],
      code?Promise.all([...new Set([code,...codes])].map(k=>mcCatalogBooks('',k))).then(a=>a.flat()):pub?mcCatalogBooks(pub):[]
    ]);
    if(codes.length)mcRememberIssues([...staticRows,...online]);
    return mcMergeCatalog(staticRows,online);
  })();
  // Shared Maestro covers live outside the static publisher JSON. Resolve them
  // against the exact issue key, never against a series-level cover.
  let shared={};
  if(typeof window.mcSharedCovers==='function'){
    try{shared=await (context.shared ||= window.mcSharedCovers(true))||{}}catch(err){console.warn('[Ficha] No se pudo consultar las portadas compartidas',err)}
  }
  // Use the same issue-level enrichment as the visible Maestro issue viewer.
  // The previous search ignored verified records and shared covers keyed after enrichment.
  let enriched=prior?.enriched||rows;
  if(!prior&&typeof mcMasterEnrichRows==='function'){
    try{enriched=await mcMasterEnrichRows(rows)||rows}catch(err){console.warn('[Ficha] Enriquecimiento Maestro no disponible',err)}
  }
  if(context.batchRows&&!prior){
    context.publisherBatch={key:groupKey,rows,enriched};
    // Imported records may lack a GCD id. Resolve public IDs locally in
    // series groups and fetch those in bulk, never one blocked request per row.
    const cache=context.gcdCache;
    if(cache&&cache.uid===MC_ACCOUNT_ID){
      const title=mcTitleKey(x.catalogHeader||x.series||'');
      const wanted=new Set(context.batchRows.filter(r=>mcTitleKey(r.catalogHeader||r.series||'')===title)
        .map(r=>mcSEIssue(r.issueNr??r.issue)));
      const more=enriched.filter(r=>!cache.checked.has(mcGcdId(r))&&mcGcdId(r)&&
        wanted.has(mcSEIssue(r.issueNr??r.issue))&&mcTitleKey(r.catalogHeader||r.series||'')===title);
      if(more.length){
        const extra=await mcBatchCache(more);
        if(extra&&extra.uid===cache.uid){
          for(const id of extra.checked)cache.checked.add(id);
          for(const [id,d] of extra.hits)cache.hits.set(id,d);
        }
      }
    }
  }
  const out=[];
  const extra=await mcRecoveryRows(x,codes).catch(()=>[]);
  let upgraded=extra;
  if(extra.length&&typeof mcMasterEnrichRows==='function')try{upgraded=await mcMasterEnrichRows(extra)}catch{}
  for(let i=0;i<rows.length+extra.length;i++){
    const r=rows[i]||extra[i-rows.length],full=enriched[i]||upgraded[i-rows.length]||r;
    if(codes.length&&(!mcScanExact(r,codes)||mcDifferentIssue(x,r)))continue;
    if(!mcSERowMatch(x,r)&&!(codes.length&&mcScanExact(r,codes)&&mcSEPubCompatible(x.publisher,r.publisher)))continue;
    if(mcSharedIssueCodes.has(mcScanISBN(codes))&&x.publisher&&r.publisher&&!mcSEPubCompatible(x.publisher,r.publisher))continue;
    // Never attach a cover from a different volume or starting year.
    if(x.volume&&r.volume&&mcSENorm(x.volume)!==mcSENorm(r.volume))continue;
    if(x.startYear&&r.startYear&&String(x.startYear)!==String(r.startYear))continue;
    const sharedCode=mcSharedIssueCodes.has(mcBookCode(r));
    const candidate=mcSEFromRow(x,sharedCode?r:full,sharedCode?{}:over);
    if(r.creditSource&&r.bookStories?.length&&r.id==='gcd_'+mcGcdId(r))candidate.data.documentedMaster=true;
    const key=typeof window.mcMasterCoverKey==='function'?window.mcMasterCoverKey(r):'';
    const fullKey=typeof window.mcMasterCoverKey==='function'?window.mcMasterCoverKey(full):'';
    const sharedUrl=String(shared[fullKey]||shared[key]||'').trim();
    const urls=mcSEMergeCovers(sharedUrl,sharedCode?r.coverUrl:full.coverUrl,candidate.data.coverUrls);
    if(urls.length){
      candidate.data.coverUrls=urls;
      candidate.data.coverUrl=urls[0];
      candidate.score+=2000;
      candidate.source='Maestro España · portada disponible';
    }
    out.push(candidate);
  }
  /* Un override por ISBN es un registro verificado aunque el índice base todavía no lo localice. */
  if(code&&!mcSharedIssueCodes.has(mcBookCode(x))&&over[code]&&!out.some(c=>mcSECode(c.data?.isbn)===code)){const o=over[code];out.push(mcSECandidate('Maestro España · '+(o.source||'Enriquecido'),{...o,series:o.series||x.catalogHeader||x.series||'',issueNr:o.issueNr||x.issueNr||x.issue||'',coverUrls:[o.coverUrl].filter(Boolean)},15000,[o.coverUrl]))}
  return out;
}
async function mcSELocalOverlay(x,context={}){const rows=await (context.local ||= allStore('master').catch(()=>[])),out=[];for(const r of rows){if(!mcSERowMatch(x,r))continue;const covers=mcSEMergeCovers(r.coverUrl);let score=4500;if(String(r.source||'').toLowerCase().includes('tebeosfera'))score+=6000;if(covers.length)score+=1500;out.push(mcSECandidate(r.source||'Maestro local',{title:r.title||'',publisher:r.publisher||'',publicationDate:r.publicationDate||'',pages:r.pages||'',isbn:r.isbn||'',series:r.catalogHeader||r.series||'',issueNr:r.issueNr??r.issue??'',volume:r.volume||'',stage:r.stage||'',startYear:r.startYear||'',format:r.format||'',...mcExtraBibliography(r),...mcCredits(r),gcdId:mcGcdId(r)},score,covers))}return out}
async function mcSESearch(x,includeWithoutCover=false,context={}){
  const verified=mcTebeoCandidate(x);
  if(verified)return [verified];
  const wanted=mcSEIssue(x.issueNr??x.issue??''),code=mcSECode(x.isbn||'');if(!wanted&&!code&&!x.barcode&&!x.ean&&!x.upc&&!String(x.title||x.catalogHeader||x.series||'').trim())return[];
  const [local,master]=await Promise.all([mcSELocalOverlay(x,context).catch(()=>[]),mcSEStaticMaster(x,context).catch(()=>[])]),all=[...local,...master],complete=[],dataOnly=[];
  for(const c of all.sort((a,b)=>mcSESort(x,a,b))){
    if(!mcSEValid(x,c,false))continue;
    const d=c.data,prior=dataOnly.find(({data:p})=>{
      if(['gcdId','volume','stage','startYear','edition'].some(k=>p[k]&&d[k]&&mcSENorm(p[k])!==mcSENorm(d[k])))return false;
      if(p.isbn&&d.isbn&&mcSECode(p.isbn)!==mcSECode(d.isbn)&&!mcSameBook(p,d))return false;
      return (p.gcdId&&p.gcdId===d.gcdId)||mcSameBook(p,d)||
        (mcSECandidateKey({data:p})===mcSECandidateKey(c)&&['volume','stage','startYear','edition'].every(k=>(p[k]||'')===(d[k]||'')));
    });
    if(prior)prior.data=mcJoinEdition(prior.data,d);
    else dataOnly.push(c);
  }
  complete.push(...dataOnly.filter(c=>mcSEValid(x,c,true)));
  // No buscar por personaje/título genérico: Open Library agrupa ediciones
  // de distintas editoriales y años. Sin ISBN o edición exacta no hay portada válida.

MCSearch.lastDataOnly=dataOnly.length;return (complete.length&&!includeWithoutCover?complete:dataOnly).slice(0,10)
}

function mcSERenderCards(list,selected,selectFn){return`<div class="ficha-result-grid unified-results">${list.map((c,i)=>{const d=c.data||{};return`<article class="ficha-result unified-result ${i===selected?'selected':''}" onclick="${selectFn}(${i})" style="cursor:pointer"><div class="result-pick"><input type="radio" ${i===selected?'checked':''} onclick="event.stopPropagation();${selectFn}(${i})"></div>${d.coverUrl?`<img src="${esc(d.coverUrl)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display=\'none\'">`:`<div class="muted">Sin portada</div>`}<div><span class="source-pill">${esc(c.source)}</span><b>${esc(d.title||d.series||'Resultado')}</b><div class="small muted">${esc([d.publisher,d.series,mcIssueLabel(d.issueNr),d.edition,mcSEBibliographic(d.publicationDate),mcSEBibliographic(d.isbn)?('ISBN '+mcSEBibliographic(d.isbn)) : ''].filter(Boolean).join(' · '))}</div>${mcCreditHTML(d)}</div></article>`}).join('')}</div>`}
function mcSEEmpty(x){const extra=MCSearch.lastDataOnly?`<br><span class="muted">El Maestro ha localizado ${MCSearch.lastDataOnly} ficha(s) bibliográfica(s) exacta(s), pero su portada todavía no está incorporada al Maestro.</span>`:'';return`<div class="notice"><b>No hay coincidencias bibliográficas verificadas para ${esc(x.catalogHeader||x.series||'esta ficha')} nº ${esc(x.issueNr||x.issue||'')}.</b>${extra}</div>`}
function mcSESelectFicha(i){
 MCSearch.selectedFicha=i;
 document.querySelectorAll('#mcFichaSearchBox .unified-result').forEach((e,n)=>{
   e.classList.toggle('selected',n===i);
   const radio=e.querySelector('input[type=radio]');if(radio)radio.checked=n===i;
 });
}
function mcSESelectQuick(i){MCSearch.selectedQuick=i;document.querySelectorAll('#mcSeriesQuickPanel .unified-result').forEach((e,n)=>e.classList.toggle('selected',n===i))}

mcSearchFichaAll=async function(){const x=mcFormComic();if(!mcSEIssue(x.issueNr??x.issue??'')&&!mcSECode(x.isbn||'')&&!String(x.title||x.catalogHeader||x.series||'').trim())return toast('Indica título, cabecera o ISBN');MCSearch.ficha=[];MCSearch.selectedFicha=0;MCSearch.lastDataOnly=0;mcShowSearch('Buscar datos y portada',`<div class="muted">Buscando datos y portada en los catálogos para ${esc(x.catalogHeader||x.series||'')} · nº ${esc(x.issueNr||x.issue||'')}…</div>`);try{const list=await mcSESearch(x);MCSearch.ficha=list;if(!list.length)return mcShowSearch('Resultados: datos y portada',mcSEEmpty(x)+`<div class="result-actions"><button class="btn" onclick="mcCancelUnified()">Cancelar</button></div>`);mcShowSearch('Resultados: datos y portada',mcSERenderCards(list,0,'mcSESelectFicha')+`<div class="result-actions"><button class="btn" onclick="mcCancelUnified()">Cancelar</button><button class="btn primary" onclick="mcAcceptUnified()">Aceptar</button></div>`)}catch(e){console.error(e);mcShowSearch('Resultados',`<div class="notice"><b>No se pudo completar la búsqueda.</b></div><div class="result-actions"><button class="btn" onclick="mcCancelUnified()">Cancelar</button></div>`)}};
mcSearchFichaData=mcSearchFichaAll;mcSearchFichaCover=mcSearchFichaAll;mcCompleteByCode=async function(){await mcSearchFichaAll()};
function mcCancelUnified(){MCSearch.ficha=[];MCSearch.selectedFicha=0;const b=document.getElementById('mcFichaSearchBox');if(b)b.classList.add('hidden')}
async function mcSEApplyFields(d){mcSetBlank('publisher',d.publisher);mcSetBlank('catalogHeader',d.series);mcSetBlank('series',d.series);mcSetBlank('volume',d.volume);mcSetBlank('stage',d.stage);mcSetBlank('startYear',d.startYear);mcSetBlank('title',d.title);if(/^\d{4}-\d{2}-\d{2}$/.test(d.publicationDate))mcSetBlank('publicationDate',d.publicationDate);mcSetBlank('pages',d.pages);mcSetBlank('isbn',d.isbn);mcSetBlank('format',d.format);mcSetBlank('color',d.color);mcSetBlank('subtitle',d.subtitle);mcSetBlank('issueNr',mcUnnumbered(d.issueNr)?'Único':d.issueNr);for(const k of ['edition','arc','legalDeposit','universe','character','synopsis'])mcSetBlank(k,d[k]);for(const [k,v] of Object.entries(mcCredits(d)))mcSetBlank(k,v)}
async function mcSEAttachCover(record,candidate){const urls=candidate.data?.coverUrls||[candidate.data?.coverUrl].filter(Boolean),errors=[];for(const u of urls){try{return await CoverVault.attach(record,u)}catch(e){errors.push(e?.message||String(e))}}throw Error(errors[0]||'No se pudo guardar la portada')}
async function mcAcceptUnified(){const c=MCSearch.ficha[MCSearch.selectedFicha];if(!c)return toast('Selecciona un resultado');busy(true,'Guardando datos y portada…');try{await mcSEApplyFields(c.data||{});const r=await mcPersistFormForCover();if(c.data?.coverUrl)await mcSEAttachCover(r,c);toast(c.data?.coverUrl?'Datos y portada guardados':'Datos bibliográficos guardados');await editComic(r.id)}catch(e){toast('No se pudo completar la ficha. Vuelve a intentarlo.')}finally{busy(false)}}

mcQuickSearchSeriesIssue=async function(id,encoded,ev){ev?.stopPropagation?.();mcRememberSeriesScroll();mcSeriesReturnEncoded=encoded;MCSearch.quickId=id;MCSearch.quickEncoded=encoded;MCSearch.quickScroll=$('#modal .modalbody')?.scrollTop||0;MCSearch.quick=[];MCSearch.selectedQuick=0;const x=await getStore('comics',id);if(!x)return toast('No se encontró la ficha');mcSeriesQuickPanel(`<div class="muted">Buscando datos y portada en los catálogos para ${esc(x.catalogHeader||x.series||'')} · nº ${esc(x.issueNr||x.issue||'')}…</div>`);try{const active=()=>MCSearch.quickId===id;
 const result=await mcLookupEdition(x,{active});
 if(!active()||!result)return;
 const list=result.enriched;
 MCSearch.quick=list;
 MCSearch.selectedQuick=list.length===1?0:-1;
 const warning=result.errors.length?'<div class="notice">Fuentes no disponibles: '+esc([...new Set(result.errors)].join(', '))+'</div>':'';
 if(!list.length)return mcSeriesQuickPanel(warning+mcSEEmpty(x)+`<div class="result-actions"><button class="btn" onclick="mcCancelSeriesQuick()">Cancelar</button></div>`,'Resultados');mcSeriesQuickPanel(warning+mcSERenderCards(list,MCSearch.selectedQuick,'mcSESelectQuick')+`<div class="result-actions"><button class="btn" onclick="mcCancelSeriesQuick()">Cancelar</button><button class="btn primary" onclick="mcAcceptSeriesQuick()">Aceptar</button></div>`,'Resultados: datos y portada')}catch(e){console.error(e);mcSeriesQuickPanel(`<div class="notice">No se pudo completar la búsqueda.</div>`,'Resultados')}};
async function mcAcceptSeriesQuick(){const c=MCSearch.quick[MCSearch.selectedQuick],id=MCSearch.quickId;if(!c||!id)return toast('Selecciona un resultado');const x=await getStore('comics',id);if(!x)return toast('No se encontró la ficha');const d=c.data||{},a=x.authors||{};const y=cleanComic({...x,publisher:x.publisher||d.publisher,catalogHeader:x.catalogHeader||x.series||d.series,series:x.series||x.catalogHeader||d.series,volume:x.volume||d.volume,stage:x.stage||d.stage,startYear:x.startYear||d.startYear,title:x.title||d.title,publicationDate:x.publicationDate||d.publicationDate,pages:x.pages||d.pages,isbn:x.isbn||d.isbn,format:x.format||d.format,color:x.color||d.color,authors:{...a,writer:a.writer||d.writer||'',artist:a.artist||d.artist||'',inker:a.inker||d.inker||'',colorist:a.colorist||d.colorist||''}});busy(true,'Guardando datos y portada…');try{await putStore('comics',y);if(!x.coverKey&&!x.coverUrl&&d.coverUrl)await mcSEAttachCover(y,c);const enc=MCSearch.quickEncoded,scroll=MCSearch.quickScroll;mcCancelSeriesQuick();toast('Datos y portada guardados');await openSeries(enc);const b=$('#modal .modalbody');if(b)b.scrollTop=scroll}catch(e){toast('No se pudo completar la ficha. Vuelve a intentarlo.')}finally{busy(false)}}

(function(){const s=document.createElement('style');s.id='mc-search-engine-style';s.textContent=`#mcFichaSearchBox .result-actions,#mcSeriesQuickPanel .result-actions{position:sticky;bottom:0;z-index:30;display:flex;gap:10px;justify-content:flex-end;padding:12px;background:#071829;border-top:1px solid #294764}.unified-result.selected{outline:2px solid #5c7cff}`;document.head.appendChild(s);const put=()=>{let e=document.getElementById('mc-build-badge');if(!e){e=document.createElement('div');e.id='mc-build-badge';e.style.cssText='position:fixed;right:8px;bottom:8px;z-index:9999;font:11px system-ui;padding:4px 7px;border-radius:8px;background:#071829cc;color:#8fb7dc;border:1px solid #294764;pointer-events:none';document.body.appendChild(e)}e.textContent='MI COMICOTECA '+MC_SEARCH_BUILD};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',put);else put()})();

// A bibliographic author does not necessarily write the script.
const mcRoles={
 unspecified:['Autoría sin función indicada','autor','autores','author'],
 writer:['Guion','guionista','guionistas','script','guion'],
 artist:['Dibujo','dibujante','dibujantes','pencils','penciller'],
 cover_artist:['Portada','portadista','coverArtist'],
 inker:['Tinta','entintador','inks'],colorist:['Color','colorista','colors'],
 translator:['Traducción','traductor','translation'],letterer:['Rotulación','rotulista','letters']
};
function mcNames(v){
 const names=[v].flat(2).map(p=>typeof p==='string'?p:p?.name).filter(p=>typeof p==='string').map(p=>p.trim()).filter(p=>p&&!/^(?:\?|[-–]|-1|null|none|undefined|nan|n\/a)$/i.test(p));
 return [...new Set(names)].join('; ');
}
function mcCredits(...rows){
 const out={};
 for(const r of rows.filter(Boolean)){
   const a=r.authors;
   for(const [role,[label,...aliases]] of Object.entries(mcRoles)){
     for(const k of [role,...aliases]){
       const value=mcNames(a?.[k])||mcNames(r[k]);
       if(value){out[role] ||= value;break}
     }
   }
   if((Array.isArray(a)||typeof a==='string')&&mcNames(a))out.unspecified ||= mcNames(a);
 }
 return out;
}
function mcCreditHTML(r){
 const pairs=Object.entries(mcCredits(r)).filter(([,v])=>v).map(([k,v])=>esc(mcRoles[k][0])+': '+esc(v));
 const story=typeof r.synopsis==='string'&&r.synopsis.trim();
 return '<div class="small">'+(pairs.join('<br>')||'Sin créditos identificados')+'</div>'+
   (story?'<div class="small"><b>Argumento</b> '+esc(story.slice(0,170))+(story.length>170?'…':'')+'</div>':'');
}
function mcGcdId(r){
 return (/^\d+$/.test(r.gcdId)?String(r.gcdId):'')||String(r.masterReconciledId||r.masterSourceId||r.id||'').match(/^gcd_(\d+)$/)?.[1]||
 (/^GCD\b/i.test(r.source)&&/^\d+$/.test(r.sourceId)?String(r.sourceId):'');
}
function mcBookCode(r){return mcScanISBN(mcScanCodes(r.isbn||r.barcode))}
// Bibliographic reads only. Never cache session tokens, personal records or failures.
const mcPendingReads=new Map(),mcBookCache=new Map(),mcProviderPause=new Map();
function mcSourceFailure(name,e,errors){
 const status=Number(e?.status)||Number(String(e?.message||'').match(/(?:HTTP |GCD )(\d{3})/)?.[1]);
 if(status===429&&errors){
  errors.limited ||= new Set();
  errors.limited.add(name);
 }
 const why=status===429?'límite de consultas, pausa temporal':
  status===401?'sesión no válida':status===403?'acceso denegado':
  ['TimeoutError','AbortError'].includes(e?.name)?'tiempo de espera agotado':
  status?'HTTP '+status:e?.message==='Sesión necesaria'?'inicia sesión':'conexión no disponible';
 return name+' ('+why+')';
}
async function mcSourceRead(source,key,read,persistent=false,checked=false){
 const now=Date.now(),pauseKey='mc-source-pause:'+source;
 const cacheKey='mc-edition-v1:'+source+':'+key;
 let hit=mcBookCache.get(cacheKey),until=mcProviderPause.get(source)||0;
 try{
  if(!hit&&persistent)hit=JSON.parse(localStorage.getItem(cacheKey)||'null');
  if(!checked)until=Math.max(until,Number(localStorage.getItem(pauseKey))||0);
 }catch{}
 if(hit?.expires>now&&hit.value)return hit.value;
 if(mcPendingReads.has(cacheKey))return mcPendingReads.get(cacheKey);
 // A throttled upstream must not block successful reads of the shared Maestro.
 if((checked||source==='GCD imagen')&&until>now&&until-now<=3100){
   await new Promise(resolve=>setTimeout(resolve,until-now+50));
   if(mcPendingReads.has(cacheKey))return mcPendingReads.get(cacheKey);
 }
 if(until>Date.now()&&(checked||!(source.startsWith('GCD')&&localStorage.getItem('mc-central-cache-v1')==='yes'))){mcProviderPause.set(source,until);throw Object.assign(Error('HTTP 429'),{status:429})}
 const job=(async()=>{
  try{
   const value=await read();
   if(value&&typeof value==='object'){
    const entry={value,expires:Date.now()+(persistent?86400000:600000)};
    if(mcBookCache.size>=80)mcBookCache.delete(mcBookCache.keys().next().value);
    mcBookCache.set(cacheKey,entry);
    if(persistent)try{
     const raw=JSON.stringify(entry);
     if(raw.length<16000){
      const ids=JSON.parse(localStorage.getItem('mc-edition-cache-keys')||'[]').filter(k=>typeof k==='string'&&k.startsWith('mc-edition-v1:GCD:')&&k!==cacheKey);
      while(ids.length>=80)localStorage.removeItem(ids.shift());
      localStorage.setItem('mc-edition-cache-keys',JSON.stringify([...ids,cacheKey]));
      localStorage.setItem(cacheKey,raw);
     }
    }catch{}
   }
   return value;
  }catch(e){
   if(e?.status===429){
    const delay=Math.max(1000,Math.min(86400000,Number(e.retryAfter)*1000||Date.parse(e.retryAfter)-Date.now()||300000));
    const retry=Date.now()+delay;
    mcProviderPause.set(source,retry);
    try{localStorage.setItem(pauseKey,String(retry))}catch{}
   }
   throw e;
  }
 })();
 mcPendingReads.set(cacheKey,job);
 try{return await job}finally{mcPendingReads.delete(cacheKey)}
}
async function mcBookSources(isbn,errors){
 const key='ISBN:'+isbn,books=[];
 const urls={
 'Open Library':'https://openlibrary.org/api/books?bibkeys='+encodeURIComponent(key)+'&format=json&jscmd=data',
 'Google Books':'https://www.googleapis.com/books/v1/volumes?q=isbn%3A'+isbn+'&maxResults=5'
 };
 await Promise.all(Object.entries(urls).map(async([source,url])=>{
   try{
     const j=await mcScanJSON(url),ol=source==='Open Library';
     for(const b of ol?[j[key]]:(j.items||[]).map(i=>i.volumeInfo)){
       if(!b?.title)continue;
       const ids=ol?[...(b.identifiers?.isbn_10||[]),...(b.identifiers?.isbn_13||[])]:
         (b.industryIdentifiers||[]).filter(i=>/^ISBN_(10|13)$/.test(i.type)).map(i=>i.identifier);
       if(!ids.some(id=>mcBookCode({isbn:id})===isbn))continue;
       const im=b.cover||b.imageLinks||{};
       const roles={};
       for(const person of Array.isArray(b.contributors)?b.contributors:[]){
         const role=({writer:'writer',script:'writer',guionista:'writer',illustrator:'artist',penciller:'artist',dibujante:'artist',inker:'inker',entintador:'inker',colorist:'colorist',colorista:'colorist',letterer:'letterer',rotulista:'letterer',translator:'translator',traductor:'translator','cover artist':'cover_artist',portadista:'cover_artist'})[mcSENorm(person?.role)];
         if(typeof role==='string')(roles[role] ||= []).push(person.name);
       }
       books.push({source,isbn,title:b.title,subtitle:b.subtitle,publisher:b.publishers?.[0]?.name||b.publisher,
         pages:b.number_of_pages||b.pageCount,publicationDate:b.publish_date||b.publishedDate,
         coverUrl:mcSEMergeCovers(im.extraLarge,im.large,im.medium,im.thumbnail,im.small)[0],unspecified:mcNames(b.authors),
         ...mcCredits(roles)});
       break;
     }
   }catch(e){errors.push(mcSourceFailure(source,e,errors))}
 }));
 if(!books.length&&/^97[89]\d{10}$/.test(isbn)){
   try{
    const b=await mcScanJSON('https://openlibrary.org/isbn/'+isbn+'.json');
    if(b.title&&[...(b.isbn_13||[]),...(b.isbn_10||[])].some(id=>mcBookCode({isbn:id})===isbn)){
      const cover=(b.covers||[]).find(id=>Number.isSafeInteger(id)&&id>0);
      books.push({source:'Open Library · edición',isbn,title:b.title,subtitle:b.subtitle,publisher:b.publishers?.[0],
       pages:b.number_of_pages,publicationDate:b.publish_date,coverUrl:cover?'https://covers.openlibrary.org/b/id/'+cover+'-L.jpg?default=false':''});
    }
   }catch(e){if(e.status!==404)errors.push('Open Library')}
 }
 return books.sort((a,b)=>a.source==='Open Library'?-1:1);
}
function mcSpanishImage(isbn){
 return 'https://imagessl1.casadellibro.com/a/l/s7/'+isbn.slice(-2)+'/'+isbn+'.webp';
}
// Keep verified editions distinct, including reprints with identical cover art.
const mcAstroBooks=[
 {title:'Astro City: Puertas abiertas',isbn:'9788416070220',publicationDate:'2014-02-28',pages:'160',
  translator:'Francisco San Rafael Simó',format:'Cartoné',
  sourceUrl:'https://latam.casadellibro.com/libro-astro-city-puertas-abiertas/9788416070220/2254411'},
 {title:'Astro City: Puertas abiertas',isbn:'9788416194216',publicationDate:'2014',edition:'2ª edición',pages:'160',format:'Cartoné',
  sourceUrl:'https://www.generacionx.es/astro-city-puertas-abiertas-2a-edicion-id-010007533'},
 {title:'Astro City: Victoria',isbn:'9788416194582',publicationDate:'2014-09',
  sourceUrl:'https://librotea.eldiario.es/libros/astro-city-victoria'},
 {title:'Astro City: Vidas privadas',isbn:'9788416374106',publicationDate:'2015-02-25',pages:'160',
  translator:'Francisco San Rafael Simó',artist:'Brent Anderson; Alex Ross',
  sourceUrl:'https://www.casadellibro.com/libro-astro-city-vidas-privadas/9788416374106/2495955'},
 {title:'Astro City: Confesión',isbn:'9788416374595',publicationDate:'2015',pages:'208',format:'Cartoné',color:'Color',
  translator:'Francisco San Rafael',sourceUrl:'https://www.ecccomics.com/ComunicadosNovedades/201504Novedades.pdf#page=41'}
].map(d=>({publisher:'ECC',writer:'Kurt Busiek',artist:'Brent Anderson',issueNr:'[nn]',
 series:d.title,startYear:d.publicationDate.slice(0,4),coverUrl:mcSpanishImage(d.isbn),...d}));
// ECC miniseries, issues 1–7 only. Each ISBN has its own image and credits.
const mcArchiveBooks=[
 ['9788418862991','2021-10-05','Ivan Reis'],
 ['9788418931710','2021-11-09','Ivan Reis'],
 ['9788418974540','2021-12-14','Ivan Reis'],
 ['9788419021281','2022-01-18','Steve Lieber; Kyle Hotz; Emanuela Lupacchino; Darick Robertson'],
 ['9788418862816','2022-02-08','Ivan Reis'],
 ['9788419186843','2022-03-08','Francesco Francavilla; Ivan Reis; Paul Pelletier'],
 ['9788419210609','2022-04-12','Paul Pelletier']
].map(([isbn,publicationDate,artist],i)=>{
 const title='Batman/Superman: El archivo de mundos',issueNr=String(i+1);
 const slug='batman-superman-el-archivo-de-mundos-num-'+issueNr+'-de-7';
 const coverUrl=i===0?'https://ifaralibros.es/wp-content/uploads/9788418862991.jpg':
   'https://images.librotea.com/uploads/media/'+publicationDate.replaceAll('-','/')+'/'+slug+(i===4?'.jpg':'.jpeg');
 return {title,series:title,issueNr,publisher:'ECC',startYear:'2021',publicationDate,isbn,
   writer:'Gene Luen Yang',artist,format:'Grapa',pages:i===5?'64':'24',color:'Color',
   ...(i>=3?{translator:'Francisco San Rafael Simó',cover_artist:i===5?'Rodolfo Migliari':'Danny Miki; Ivan Reis; Sabine Rich'}:{}),
   sourceUrl:'https://librotea.eldiario.es/libros/'+slug,coverUrl};
});
const mcEditionIndex=new Map([...mcAstroBooks,...mcArchiveBooks].map(d=>[d.isbn,d]));
function mcEditionOptions(q,isbn){
 if(isbn)return mcEditionIndex.has(isbn)?[mcEditionIndex.get(isbn)]:[];
 if(!q)return [];
 return [...mcEditionIndex.values()].filter(d=>mcSECanonPub(q.publisher)===d.publisher&&
   mcTitleKey(q.title)===mcTitleKey(d.series)&&
   (mcUnnumbered(d.issueNr)?(!q.issue||q.issue==='0'||mcUnnumbered(q.issue)):
     mcSEIssueExact(q.issue,d.issueNr)&&(!q.year||q.year===d.startYear||q.year===d.publicationDate.slice(0,4))));
}
// Search keys only. Never change record identity, stored values or ISBN validation.
function mcTitleKey(s){
 return String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
   .replace(/[’'‘\u00ad]/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function mcTextFilter(input){
 const key=mcTitleKey(input),literal=mcSENorm(input);
 const compact=key.replaceAll(' ','');
 return value=>{
   if(!key)return mcSENorm(value).includes(literal);
   const text=mcTitleKey(value);
   return text.includes(key)||(compact.length>=4&&text.replaceAll(' ','').includes(compact));
 };
}
function mcEditionQuery(x){
 const title=String(x.catalogHeader||x.series||x.title||'').trim(),publisher=String(x.publisher||'').trim();
 const issue=mcSEIssue(x.issueNr??x.issue),year=String(x.publicationDate||x.startYear||'').match(/\b\d{4}\b/)?.[0];
 if(!title||!publisher||title.length>160||publisher.length>80||!mcTitleKey(title))return;
 return {title,publisher,issue,year};
}
// Title searches yield separate suggestions only. Never transfer work-level
// ISBNs or covers between editions, even when publisher and year agree.
// Generate search terms only. Keep the original display title and issue intact.
function mcPlainSeries(value){
 return String(value).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function mcBookTitleMatches(value,title,issue){
 const key=mcTitleKey(value),base=mcTitleKey(title);
 if(!issue)return key===base;
 if(!key.startsWith(base+' '))return false;
 const suffix=key.slice(base.length+1);
 const part=suffix.match(/^(?:(?:n|no|num|numero|issue) )?(\d+[a-z]?)(?: de \d+)?$/);
 return part?mcSEIssueExact(part[1],issue):suffix===mcTitleKey(issue);
}
async function mcTitleBooks(q,errors){
 const {title,publisher,issue,year}=q;
 const numbered=issue&&issue!=='0'&&!mcUnnumbered(issue);
 const name=numbered?title+' '+issue:title;
 const pub=mcSECanonPub(publisher);
 const terms=[...new Set([name,mcPlainSeries(title),mcTitleKey(title)])].filter(Boolean);
 const groups=await Promise.all(['Google Books','Open Library'].map(async source=>{
   const ol=source==='Open Library',out=[];
   try{
    for(const term of terms){
     const url=ol?'https://openlibrary.org/search.json?'+new URLSearchParams({title:term,publisher:pub,fields:'editions,editions.*',limit:10}):
       'https://www.googleapis.com/books/v1/volumes?'+new URLSearchParams({q:'intitle:"'+term.replace(/"/g,' ')+'" inpublisher:"'+pub+'"',maxResults:10});
     const j=await mcScanJSON(url);
     const rows=ol?(j.docs||[]).flatMap(w=>w.editions?.docs||[]):(j.items||[]).map(i=>i.volumeInfo);
     for(const b of rows){
       if(!b?.title)continue;
       const t=b.subtitle?b.title+' '+b.subtitle:b.title;
       if(![t,b.title].some(v=>mcBookTitleMatches(v,title,numbered?issue:'')))continue;
     const p=[b.publisher].flat().find(v=>v&&mcTitleKey(mcSECanonPub(v))===mcTitleKey(pub));
       const y=String(b.publish_date||b.publishedDate||'').match(/\b\d{4}\b/)?.[0];
       if(!p||!y||year&&y!==year)continue;
       const codes=ol?[b.isbn,b.isbn_13,b.isbn_10].flat().filter(Boolean):(b.industryIdentifiers||[]).map(v=>v.identifier);
       const ids=[...new Set(codes.map(isbn=>mcBookCode({isbn})).filter(Boolean))];
       if(ids.length!==1)continue;
       const cover=ol&&Number(b.cover_i)>0?'https://covers.openlibrary.org/b/id/'+Number(b.cover_i)+'-L.jpg?default=false':b.imageLinks?.thumbnail;
       out.push(mcSECandidate(source+' · verificar edición',{title:b.title,subtitle:b.subtitle,series:title,
         publisher:p,publicationDate:y,isbn:ids[0],issueNr:numbered?issue:mcUnnumbered(issue)?'[nn]':'',
         pages:b.number_of_pages||b.pageCount,unspecified:mcNames(b.authors||b.author_name),coverUrl:cover}));
     }
     if(out.length)break;
    }
    return out;
   }catch(e){errors.push(mcSourceFailure(source,e,errors));return []}
 }));
 return groups.flat();
}
async function mcGcdCover(url){
 if(!/^https:\/\/files\d*\.comics\.org\/img\/gcd\/covers_by_id\/\d+\/w\d+\/\d+\.jpe?g$/i.test(url))return '';
 const loaded=await mcLoadCover(url);
 if(loaded)return loaded;
 return await mcPublicCoverBlob(url)?url:'';
}
async function mcLoadCover(url){
 if(typeof Image==='undefined')return '';
 return new Promise(resolve=>{
   const img=new Image(),timer=setTimeout(()=>resolve(''),4800);
   img.referrerPolicy='no-referrer';
   img.onload=()=>{clearTimeout(timer);resolve(img.naturalWidth>80&&img.naturalHeight>100?url:'')};
   img.onerror=()=>{clearTimeout(timer);resolve('')};
   img.src=url;
 });
}
async function mcIssueCredits(id,errors,cache){
 try{
   const d=await mcGcdRequest({id},cache);
   if(d.id&&String(d.id)!==id)return {};
   if(d.cover)mcPublicImageIds.set(d.cover,String(id));
   const stories=Array.isArray(d.story_set)?d.story_set:[],cover=s=>/^(cover|portada)$/i.test(s.type?.name||s.type||s.story_type||'');
   const field=k=>mcNames(stories.filter(s=>!s.type||/^(comic story|story|historieta|text story)$/i.test(s.type?.name||s.type)).map(s=>s[k]));
   return {cover:d.cover,roles:mcCredits({writer:field('script'),artist:field('pencils'),inker:field('inks'),colorist:field('colors'),translator:field('translator'),letterer:field('letters'),cover_artist:mcNames(stories.filter(cover).map(s=>s.pencils))},d)};
 }catch(e){
   errors.push(mcSourceFailure('GCD',e,errors));
   // Public cover URL verified against /api/issue/578185/ on 2026-12-13.
   // Keep the normal image check and never guess a URL from a neighbouring issue.
   return String(id)==='578185'?{cover:'https://files1.comics.org/img/gcd/covers_by_id/562/w400/562167.jpg'}:{};
 }
}
// Only pass public edition identifiers to remote catalogues. Never mutate stored rows.
async function mcEnrichEditions(x,list,errors,{batch=false,cache=null}={}){
 mcRememberIssues(list.map(c=>c.data));
 const isbn=mcSharedIssueCodes.has(mcBookCode(x))?'':mcBookCode(x);
 list=list.map(c=>{
   if(c.reviewed)return c;
   const verified=mcTebeoCandidate(c.data);
   if(!verified)return mcReviewedEdition(c);
   const data=mcJoinEdition(c.data,verified.data);
   if(!data.sourceUrl)data.sourceUrl=verified.data.sourceUrl;
   return {...c,data,reviewed:true,source:c.source+' · '+verified.source};
 });
 const pending=list.filter(c=>!c.reviewed);
 const ids=[...new Set(pending.map(c=>mcGcdId(c.data)).filter(Boolean))].slice(0,4);
 const codes=isbn?(mcEditionIndex.has(isbn)||list.some(c=>c.reviewed&&mcBookCode(c.data)===isbn)?[]:[isbn]):[...new Set(pending.map(c=>mcBookCode(c.data)).filter(Boolean))].slice(0,2);
 const issues={},books={},q=mcEditionQuery(x);
 const discover=!batch&&!isbn&&!String(x.isbn||x.barcode||'').trim()&&q&&
   (!list.length||pending.some(c=>!mcBookCode(c.data)&&(!c.data.coverUrl||!c.data.writer||!c.data.artist)));
 const suggestions=discover?mcTitleBooks(q,errors):Promise.resolve([]);
 await Promise.all([...ids.map(async id=>issues[id]=await mcIssueCredits(id,errors,cache)),
   ...codes.filter(k=>!mcSharedIssueCodes.has(k)).map(async code=>books[code]=await mcBookSources(code,errors))]);
 const out=await Promise.all(list.map(async c=>{
   const d={...c.data},issue=issues[mcGcdId(d)],roles=issue?.roles,sources=[c.source];
   if(roles&&Object.keys(roles).length)sources.push('GCD');
   Object.assign(d,mcCredits(d,roles));
   for(const b of books[mcBookCode(d)]||[]){
     if(b.publisher&&d.publisher&&!mcSEPubCompatible(d.publisher,b.publisher))continue;
     sources.push(b.source);
     for(const k of ['title','subtitle','publisher','pages','publicationDate','coverUrl',...Object.keys(mcRoles)])if(!d[k]&&b[k])d[k]=b[k];
   }
   if(d.coverUrl&&mcGcdId(d))mcPublicImageIds.set(d.coverUrl,mcGcdId(d));
   if(!d.coverUrl&&!d.coverKey&&issue?.cover){
     d.coverUrl=await mcGcdCover(issue.cover);
     if(!d.coverUrl)errors.push('Imagen de GCD (no se pudo cargar)');
     if(d.coverUrl&&!sources.includes('GCD'))sources.push('GCD');
   }
   if(d.coverUrl)d.coverUrls=mcSEMergeCovers(d.coverUrl,d.coverUrls||[]);
   return {...c,data:d,source:sources.join(' · ')};
 }));
 for(const d of mcEditionOptions(discover?q:null,isbn)){
   if(!out.some(c=>mcBookCode(c.data)===d.isbn)){
     out.push(mcSECandidate(d.publisher+' · '+d.startYear+' · verificar edición',{...d}));
   }
 }
 const suggested=await suggestions;
 // Search edition-level metadata when the title service returns only a stub.
 const missing=[...new Set(suggested.filter(c=>!c.data.unspecified&&!mcEditionIndex.has(c.data.isbn))
   .map(c=>c.data.isbn).filter(code=>!books[code]))].slice(0,2);
 await Promise.all(missing.map(async code=>books[code]=await mcBookSources(code,errors)));
 for(const c of suggested){
   for(const b of books[c.data.isbn]||[]){
     if(!b.publisher||!mcSEPubCompatible(c.data.publisher,b.publisher))continue;
     for(const k of ['coverUrl','pages','subtitle','publicationDate',...Object.keys(mcRoles)])if(!c.data[k]&&b[k])c.data[k]=b[k];
     c.data.coverUrls=mcSEMergeCovers(c.data.coverUrl,c.data.coverUrls||[]);
   }
   const existing=out.find(a=>mcBookCode(a.data)===c.data.isbn);
   if(!existing)out.push(c);
   else if(existing.source.includes('verificar edición')){
     for(const k of ['coverUrl','unspecified','pages'])if(!existing.data[k]&&c.data[k])existing.data[k]=c.data[k];
     existing.data.coverUrls=mcSEMergeCovers(existing.data.coverUrl,existing.data.coverUrls);
   }
 }
 for(const b of books[isbn]||[]){
   const match=out.find(c=>mcBookCode(c.data)===isbn&&mcSEPubCompatible(c.data.publisher,b.publisher));
   if(!match)out.push(mcSECandidate(b.source+' · verificar edición',b));
   else if(!match.source.includes(b.source)){
     match.data=mcJoinEdition(match.data,b);
     match.source+=' · '+b.source;
   }
 }
 // Verify alternative images only against validated edition identifiers.
 const probes=new Set();
 if(!out.length&&isbn&&!batch){
   const [coverUrl,name]=await mcRecoveryCover(isbn);
   if(coverUrl)out.push(mcSECandidate(name+' · solo portada · verificar edición',{isbn,coverUrl}));
 }
 await Promise.all(out.map(async c=>{
   const d=c.data,code=mcBookCode(d);
   if(!code||mcSharedIssueCodes.has(code)||d.coverKey||(batch&&d.coverUrl)||(!probes.has(code)&&probes.size>=3))return;
   probes.add(code);
   if(d.coverUrl&&(!/^https:\/\//.test(d.coverUrl)||await mcLoadCover(d.coverUrl)))return;
   const [cover,name]=await mcRecoveryCover(code);
   if(cover){
     d.coverUrl=cover;
     d.coverUrls=mcSEMergeCovers(cover,d.coverUrls||[]);
     c.source+=' · '+name;
   }
 }));
 return out;
}

// When there is no edition identifier, keep series matches separate for review.
async function mcGcdByNumber(x,errors,cache){
 const series=String(x.catalogHeader||x.series||'').trim(),n=mcSEIssue(x.issueNr??x.issue);
 if(!series||!n||x.isbn||!x.publisher)return [];
 try{
   const term=/^[\p{L}\p{N}][\p{L}\p{N} .,:¡!¿?&'()–-]{0,119}$/u.test(series)?series:mcPlainSeries(series);
   if(!term||term.length>120||!/^\d{1,6}[a-z]?$/i.test(n))return [];
   const j=await mcGcdRequest({series:term,issue:n},cache);
   const out=[];
   for(const d of (Array.isArray(j)?j:j.results||[]).slice(0,20)){
     const name=d.series_name?.replace(/\s*\(\d{4} series\)$/i,'')||d.series?.name,pub=d.indicia_publisher?.name||d.publisher?.name||d.indicia_publisher;
     if(!name||mcTitleKey(name)!==mcTitleKey(series)||typeof pub!=='string'||!pub||!mcSEPubCompatible(pub,x.publisher)||!mcSEIssueExact(n,d.number))continue;
     if(x.startYear&&String(d.series?.year_began||d.year_began||d.series_name?.match(/\((\d{4}) series\)/)?.[1]||'')!==String(x.startYear))continue;
     if(x.volume&&mcSENorm(x.volume)!==mcSENorm(d.volume))continue;
     const id=d.id||String(d.api_url||'').match(/\/issue\/(\d+)\/?(?:\?.*)?$/)?.[1];
     if(!/^\d+$/.test(id))continue;
     out.push(mcSECandidate('GCD · confirmar edición',{series:name,publisher:pub,issueNr:d.number,title:d.title,
       startYear:d.series?.year_began||d.year_began||d.series_name?.match(/\((\d{4}) series\)/)?.[1],volume:d.volume,publicationDate:d.publication_date,pages:d.page_count,isbn:d.isbn,gcdId:id,coverUrl:d.cover}));
     if(out.length===4)break;
   }
   return out;
 }catch(e){errors.push(mcSourceFailure('GCD',e,errors));return []}
}

async function mcGcdRequest(query,cache=null){
 const cfg=window.MI_COMICOTECA_CLOUD;
 if(cfg?.url!=='https://uihlavjgdqavhmpilimq.supabase.co')throw Error('Configuración no disponible');
 for(const storage of [localStorage,sessionStorage]){
   const session=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   if(!session?.access_token||!MC_ACCOUNT_ID||session.user?.id!==MC_ACCOUNT_ID)continue;
   const batch=cache&&cache.uid===MC_ACCOUNT_ID&&!query.image;
   if(batch&&cache.hits.has(query.id))return cache.hits.get(query.id);
   const checked=!!(batch&&query.id&&cache.checked.has(query.id));
   const params=new URLSearchParams(query).toString();
   return mcSourceRead(query.image?'GCD imagen':'GCD',MC_ACCOUNT_ID+':'+params,async()=>{
   const start=Date.now();
   const response=await fetch(cfg.url+'/functions/v1/comic-credits?'+params,{
     headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+session.access_token},
     signal:AbortSignal.timeout(19000),credentials:'omit',redirect:'error'
   });
   if(response.headers?.get('X-Master-Cache')==='fresh'){
     const provider=query.image?'GCD imagen':'GCD';
     mcProviderPause.set(provider,Math.max(mcProviderPause.get(provider)||0,start+3100));
   }
   if(response.headers?.get('X-Master-Cache'))try{localStorage.setItem('mc-central-cache-v1','yes')}catch{}
   if(!response.ok)throw Object.assign(Error('GCD '+response.status),{status:response.status,retryAfter:response.headers?.get('Retry-After')});
   return response.json();
   },!!query.id&&!query.image,checked);
 }
 throw Error('Sesión necesaria');
}

function mcSameBook(x,d){
 const isbn=mcBookCode(x);
 return !!isbn&&isbn===mcBookCode(d)&&!mcDifferentIssue(x,d);
}
function mcUnnumbered(v){
 return /^(?:\[nn\]|nn|s\/n|sin numerar|sin numeración|(?:(?:tomo|número|numero) )?[uú]nico)$/i.test(String(v??'').trim());
}
function mcIssueLabel(v){return mcUnnumbered(v)?'Tomo único':v!=null&&v!==''?'Nº '+v:''}

// An explicit zero takes precedence. Only a single-edition identifier or a
// complete series, publisher and year may suggest an unnumbered volume.
async function mcUnnumberedCandidates(x,context={}){
 const isbn=mcBookCode(x),name=v=>mcTitleKey(v),series=name(x.catalogHeader||x.series||x.title);
 if(String(x.isbn||'').trim()&&!isbn)return [];
 if(!isbn&&(!series||!x.publisher||!x.startYear))return [];
 const q={...x,issueNr:'[nn]',issue:'[nn]',catalogHeader:x.catalogHeader||x.series||x.title,isbn:isbn||''};
 const rows=await Promise.all([mcSEStaticMaster(q,context).catch(()=>[]),mcSELocalOverlay(q,context).catch(()=>[])]);
 const unique=new Map();
 for(const c of rows.flat()){
   const d=c.data;
   if(!mcUnnumbered(d.issueNr)||!mcSEValid(q,c,false))continue;
   if(x.startYear&&d.startYear&&String(x.startYear)!==String(d.startYear))continue;
   if(x.volume&&d.volume&&mcSENorm(x.volume)!==mcSENorm(d.volume))continue;
   if(isbn?!mcSameBook(q,d):!d.publisher||mcSECanonPub(x.publisher)!==mcSECanonPub(d.publisher)||
      series!==name(d.series)||String(x.startYear)!==String(d.startYear))continue;
   const key=mcBookCode(d)||d.gcdId||mcSECandidateKey(c);
   if(!unique.has(key)||(!unique.get(key).data.coverUrl&&d.coverUrl))unique.set(key,c);
 }
 return [...unique.values()].slice(0,10);
}

// Bibliographic supplements keyed by exact ISBN, shared by scanner and editor.
// Credits: https://aladi.diba.cat/record=b1731810
// Issue contents and variants: https://www.comics.org/issue/1171656/ and /issue/1202532/
const mcVerifiedBooks=new Map([
 ['9788415748571',{edition:'1ª edición',coverUrl:'https://imagessl1.casadellibro.com/a/l/s7/71/9788415748571.webp',provider:'Casa del Libro'}],
 ['9788415925484',{edition:'2ª edición',coverUrl:'https://www.marcialpons.es/media/img/portadas/2015/7/9/9788415925484.jpg',provider:'Marcial Pons'}]
].map(([isbn,d])=>[isbn,{...d,publisher:'ECC',title:'All-Star Superman',pages:'328',writer:'Grant Morrison',artist:'Frank Quitely',colorist:'Jamie Grant',inker:'Jamie Grant'}]));
function mcReviewedEdition(c){
 const data={...c.data},extra=mcVerifiedBooks.get(mcBookCode(data));
 const record=mcEditionIndex.get(mcBookCode(data));
 if(record&&mcSEPubCompatible(data.publisher,record.publisher)){
   Object.assign(data,mcCredits(data));
   for(const [k,v] of Object.entries(record))if(!data[k])data[k]=v;
   data.coverUrls=mcSEMergeCovers(data.coverUrl,data.coverUrls||[]);
   return {...c,data,reviewed:true,source:c.source+' · '+record.publisher};
 }
 if(!extra||!mcSEPubCompatible(data.publisher,extra.publisher)||data.startYear&&String(data.startYear)!=='2013')return c;
 if(data.series&&mcSESeriesScore(data.series,extra.title)<0.9)return c;
 const {provider,...fields}=extra;
 Object.assign(data,mcCredits(data));
 for(const [k,v] of Object.entries(fields))if(!data[k])data[k]=v;
 if(!data.id&&!data.coverKey&&fields.coverUrl)data.coverUrl=fields.coverUrl;
 return {...c,data,reviewed:true,source:c.source+' · '+provider};
}
