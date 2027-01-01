'use strict';
// Requests use a publisher code, public catalogue reference and issue number.
(function(){
 const key=s=>String(s??'').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g,'');
 const pub=s=>['planetadeagostini','forum','comicsforum','planeta'].includes(key(s))?'forum':key(s);
 const roman=['','i','ii','iii','iv','v','vi','vii','viii','ix','x','xi','xii'];
 const volume=s=>roman.includes(key(s))?roman.indexOf(key(s)):Number(s);
 function series(s){
  const m=String(s||'').match(/\bvol(?:umen)?\.?\s*(\d+|[ivx]+)\s*$/i);
  return [key(m?s.slice(0,m.index):s),m?volume(m[1]):0];
 }
 function match(x){
  const nr=mcSEIssue(x.issueNr??x.issue),[base,v]=series(x.catalogHeader||x.series);
  if(!base||!x.publisher||!/^[1-9]\d{0,2}$/.test(nr)||x.stage||x.edition||x.variant||x.variantOf||x.isbn||x.barcode)return;
  const possible=[];
  for(const [id,rule] of Object.entries(window.mcSeriesRules||{})){
   const [p,h,provider,,name,vol,year]=rule;
   if(pub(p)!==pub(x.publisher)||v&&v!==vol||x.volume&&volume(x.volume)!==vol||x.startYear&&Number(x.startYear)!==year)continue;
   const [alias,required]=series(h);
   if(base!==alias&&base!==key(name)&&!(name==='Conan'&&base==='conanelbarbaro'&&String(x.startYear)==='1998'))continue;
   const explicit=!!(v||x.volume||x.startYear);
   if(required&&!explicit&&!(provider==='mv'&&name==='El Castigador'))continue;
   if(name==='Conan'&&base!==alias&&!explicit)continue;
   if(name==='Conan El Bárbaro'&&Number(nr)<=98&&!explicit)continue;

   possible.push({id,rule,nr,explicit});
  }
  return possible.length===1?possible[0]:null;
 }
 async function request(id,nr){
  const cfg=window.MI_COMICOTECA_CLOUD;
  if(cfg?.url!=='https://uihlavjgdqavhmpilimq.supabase.co'||typeof MC_ACCOUNT_ID!=='string'||!MC_ACCOUNT_ID)return;
  for(const storage of [localStorage,sessionStorage]){
   const auth=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   if(!auth?.access_token||auth.user?.id!==MC_ACCOUNT_ID)continue;
   const query=new URLSearchParams({series:id,issue:nr});
   return mcSourceRead('Ediciones ES',MC_ACCOUNT_ID+':'+query,async()=>{
    const r=await fetch(cfg.url+'/functions/v1/series-lookup?'+query,{credentials:'omit',redirect:'error',
     headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth.access_token},signal:AbortSignal.timeout(14000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    return r.json();
   });
  }
 }
 const labels={tb:'Tebeosfera',um:'Universo Marvel',mv:'Marvex'};
 function compatible(date,other){
  if(String(date)==='-1')return true;
  const a=String(date||'').replace(/(-00)+$/,''),b=String(other||'').replace(/(-00)+$/,'');
  return !a||!b||a===b||a.startsWith(b+'-')||b.startsWith(a+'-');
 }
 function sameTitle(x,d){
  return !key(x.title)||[x.catalogHeader,x.series,d.title,d.series].some(t=>key(t)===key(x.title));
 }
 function dcLookup(x){
  const n=String(x.issueNr||x.issue||'').trim();
  if(!/^[1-9]\d{0,3}$/.test(n)||x.stage||x.variant||x.variantOf||x.edition||x.isbn||x.barcode)return;
  const [base,v]=series(x.catalogHeader||x.series);
  const publisher=p=>({edicioneszinco:'zinco',eccediciones:'ecc',grupoeditorialvid:'vid',planeta:'planetadeagostini'})[key(p)]||key(p);
  const candidates=(window.mcDCDates||[]).filter(([,title,p,y,vol,dates])=>
    key(title)===base&&publisher(p)===publisher(x.publisher)&&dates[n]&&
    (!x.startYear||Number(x.startYear)===y)&&(!v||v===vol)&&(!x.volume||volume(x.volume)===vol)&&
    (Number(x.startYear)===y||vol&&(v===vol||volume(x.volume)===vol))&&
    (!x.publicationDate||String(x.publicationDate)==='-1'||compatible(x.publicationDate,dates[n])));
  if(candidates.length!==1)return;
  const [id,title,p,year,vol,dates]=candidates[0];
  const d={publisher:x.publisher,series:x.catalogHeader||x.series,issueNr:n,publicationDate:dates[n],sourceUrl:'https://proyectodc.com/serie.php?item='+id};
  const candidate=mcSECandidate('Proyecto DC · '+year,d,12000);
  return {hit:{rule:[x.publisher,d.series,'dc','',title,vol,year]},candidate,confirmed:!/(especial|variante|retapado|anual)/i.test(x.title||'')};
 }

 // Only public publisher keys, catalogue slugs and issue numbers go to the server.
 const catalogs=new Map(),reads=new Map();
 function imprint(p){
  const k=pub(p);
  return ({eccediciones:'ecc',editorialecc:'ecc',edicioneszinco:'zinco',grupoeditorialvid:'vid',editorialnovaro:'novaro',edicionesnovaro:'novaro',normaeditorial:'norma',paninicomics:'panini',editorialbruguera:'bruguera',edicionesvertice:'vertice'})[k]||k;
 }
 async function referenceRPC(fn,params,uid){
  const cfg=window.MI_COMICOTECA_CLOUD;
  if(!cfg?.url||uid!==MC_ACCOUNT_ID)return;
  for(const storage of [sessionStorage,localStorage]){
   const auth=JSON.parse(storage.getItem('mc_supabase_session_v1')||'null');
   if(!auth?.access_token||auth.user?.id!==uid)continue;
   const res=await fetch(cfg.url+'/rest/v1/rpc/'+fn,{method:'POST',credentials:'omit',cache:'no-store',
    headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
    body:JSON.stringify(params),signal:AbortSignal.timeout(6000)});
   if(!res.ok)throw Error('Índice editorial');
   const data=await res.json();if(uid===MC_ACCOUNT_ID)return data;
  }
 }
 const aliases={
  'spiderman_1983_forum_planeta-deagostini':['spidermanelhombrearana'],
  'spiderman_2006_panini_-vol_2-':['spidermanelhombrearana'],
  'x-factor_1988_planeta-deagostini_-factor_x-':['factorx'],
  'patrulla_x_1985_forum_planeta-deagostini':['lapatrullax'],
  'spirit_1988_norma':['thespirit'],
  'spiderman_1999_planeta-deagostini_panini_-de_john_romita-':['spidermanjohnromita']
 };
 function buildIndex(rows){
  const map=new Map();
  for(const [slug,nums] of rows){
   const parts=slug.match(/^(.+?)_((?:19|20)\d{2})_([^]+)$/);if(!parts)continue;
   const [,base,y,tail]=parts,extra=tail.split('_-').slice(1).join('_').replace(/-$/,'');
   const volMatch=extra.match(/^(?:vol|v)\.?_?(\d{1,2})$/);
   const vol=volMatch?Number(volMatch[1]):0;
   const roots=[base,base.replace(/^(.+)_(los|las|el|la|un|una)$/, '$2_$1')];
   const names=new Set([...(aliases[slug]||[])]);
   for(const root of roots)names.add(key(root+(vol?'':extra)));
   for(const name of names){
    if(!name)continue;
    if(!map.has(name))map.set(name,[]);
    map.get(name).push({slug,year:Number(y),vol,nums});
   }
  }
  return map;
 }
 function identify(x,index){
  const [name,v]=series(x.catalogHeader||x.series||x.title),nr=mcSEIssue(x.issueNr||x.issue);
  const fieldVol=volume(String(x.volume||'').replace(/^vol(?:umen)?\.?\s*/i,''));
  const vol=v||fieldVol||0,year=Number(x.startYear)||0;
  if(!name||!/^[1-9]\d{0,3}$/.test(nr)||x.variant||x.variantOf||x.stage||x.edition||v&&x.volume&&fieldVol!==v)return;
  if(x.volume&&!fieldVol)return;
  const editions=(index.get(name)||[]).filter(r=>(!year||r.year===year)&&(!vol||vol===(r.vol||1)));
  const hits=editions.filter(r=>r.nums.includes(Number(nr)));
  if(hits.length>1)return {options:hits.slice(0,4).map(r=>({...r,nr,explicit:false}))};
  if(!hits.length)return;
  const r=hits[0];
  return {...r,nr,explicit:!!year||!!(vol&&r.vol)||!!(aliases[r.slug]?.includes(name)&&editions.length===1)};
 }
 async function fetchReference(ref,n,uid){
  const id=uid+'|'+ref+'|'+n;
  if(reads.has(id))return reads.get(id);
  const job=(async()=>{
   for(const wait of [0,650,1150,2000,3500,5000,3500]){
    if(wait)await new Promise(r=>setTimeout(r,wait));
    if(uid!==MC_ACCOUNT_ID)return;
    const d=await referenceRPC('mc_reference_issue',{ref,n},uid);
    if(d?.limited)throw Error('Límite temporal');
    if(!d?.waiting)return d;
   }
   throw Error('Consulta pendiente');
  })();
  if(reads.size>=400)reads.delete(reads.keys().next().value);
  reads.set(id,job);
  try{const data=await job;if(!data?.coverUrl)reads.delete(id);return data}
  catch(e){reads.delete(id);throw e}
 }
 async function indexedLookup(x,errors){
  if(typeof MC_ACCOUNT_ID!=='string'||!MC_ACCOUNT_ID||!x.publisher||!(x.issueNr||x.issue)||x.variant||x.variantOf||x.edition||x.stage)return;
  const press=imprint(x.publisher),uid=MC_ACCOUNT_ID;
  if(!press||press.length>60)return;
  const k=uid+'|'+press;
  if(!catalogs.has(k))catalogs.set(k,referenceRPC('mc_reference_index',{press},uid).then(a=>buildIndex(a||[])).catch(e=>{catalogs.delete(k);throw e}));
  const hit=identify(x,await catalogs.get(k));if(!hit||uid!==MC_ACCOUNT_ID)return;
  if(hit.options){
   const parts=await Promise.allSettled(hit.options.map(h=>resolveRef(x,h,uid)));
   const choices=parts.filter(p=>p.status==='fulfilled'&&p.value).map(p=>p.value);
   if(parts.some(p=>p.status==='rejected'))errors.push('Tebeosfera');
   if(!choices.length)return;
   return {...choices[0],confirmed:false,alternatives:choices.map(c=>({...c.candidate,seriesExact:false,reviewOnly:true,source:'Tebeosfera · '+c.candidate.data.startYear+' · verificar edición'}))};
  }
  return resolveRef(x,hit,uid);
 }
 async function resolveRef(x,hit,uid){
  const {slug,year,vol,nr,explicit}=hit,raw=await fetchReference(slug,Number(nr),uid);
  if(!raw?.coverUrl||uid!==MC_ACCOUNT_ID||raw.sourceUrl!=='https://www.tebeosfera.com/numeros/'+slug+'_'+nr+'.html'||
    !/^https:\/\/www\.tebeosfera\.com\/T3content\/img\/T3_numeros\//.test(raw.coverUrl))return;
  const code=mcBookCode(x),isbn=mcBookCode(raw);
  if((x.isbn||x.barcode||x.ean||x.upc)&&(!code||isbn!==code))return;
  if(x.coverRejectedSourceUrl===raw.coverUrl)return;
  const name=x.catalogHeader||x.series||x.title;
  const data={publisher:x.publisher,series:name,issueNr:nr,startYear:String(year),sourceUrl:raw.sourceUrl,coverUrl:raw.coverUrl};
  if(isbn)data.isbn=isbn;
  if(raw.pages)data.pages=raw.pages;
  const confirmed=!!(explicit||code)&&!/(variante|retapado|especial|segunda edición)/i.test(x.title||'');
  const candidate=mcSECandidate('Tebeosfera · '+year+(confirmed?'':' · verificar edición'),data,11800);
  candidate.reviewOnly=!confirmed;
  return {hit:{rule:[x.publisher,name,'tb',slug,name,vol||1,year]},candidate,confirmed,indexed:true};
 }
 async function lookup(x,context={},errors=[]){
  if(typeof mcTebeoCandidate==='function'){
   const known=mcTebeoCandidate(x);
   if(known){const d=known.data;return {candidate:known,hit:{rule:[d.publisher,d.series,'tb','',d.series,1,Number(d.startYear)]},confirmed:true}}
  }
  const base=await registered(x,context,errors);
  if(base?.candidate?.data?.coverUrl)return base;
  try{
   const hit=await indexedLookup(x,errors);
   if(!hit)return base;
   if(hit.alternatives)return hit;
   if(base?.candidate?.data){
    if(Number(base.hit.rule[6])!==Number(hit.hit.rule[6]))return base;
    hit.candidate.data=mcJoinEdition(hit.candidate.data,base.candidate.data);
    hit.candidate.source+=' · '+base.candidate.source;
   }
   return hit;
  }catch{errors.push('Tebeosfera');return base}
 }

 async function registered(x,context,errors){
  const calendar=dcLookup(x);
  if(calendar)return calendar;
  const hit=match(x);
  if(!hit)return;
  const {id,nr,rule,explicit}=hit,[,h,src,,name,vol,year]=rule;
  try{
   const response=await request(id,nr);
   if(response?.id!=='es-v1:'+id+':'+nr||!response.data)return;
   const raw=response.data;
   if(!compatible(x.publicationDate,raw.publicationDate)||!sameTitle(x,{...raw,series:name}))return;
   const d={...mcCredits(raw),publisher:x.publisher,series:x.catalogHeader||x.series,issueNr:nr};
   for(const k of ['pages','publicationDate','title','format','color','creditSource','sourceUrl']){
    if(typeof raw[k]==='string'&&raw[k].length<=500)d[k]=raw[k];
   }
   if(raw.coverUrl&&/^https:\/\/(?:fichas\.universomarvel\.com\/esp\/portadas\/|www\.tebeosfera\.com\/T3content\/img\/T3_numeros\/|d2pd4uvlyc8xm2\.cloudfront\.net\/es\/)/.test(raw.coverUrl)){
    d.coverUrl=await mcLoadCover(raw.coverUrl);
   }
   if(!d.coverUrl&&!d.title&&!d.pages&&!d.publicationDate&&!Object.keys(mcCredits(d)).length)return;
   const label=labels[src]+(raw.secondary?' · Marvex':'')+' · '+year+' · vol. '+vol;
   const candidate=mcSECandidate(label,d,12000);
   // An exact issue is always required. Adjacent numbers only confirm an unlabelled run.
   let confirmed=explicit||name==='El Castigador'||name==='Conan'&&key(h)===key(d.series);
   if(!confirmed&&context?.batchRows){
    const nums=new Set(context.batchRows.filter(r=>key(r.catalogHeader||r.series)===key(d.series)&&match(r)?.id===id).map(r=>Number(mcSEIssue(r.issueNr??r.issue))));
    confirmed=name==='X-Men'&&vol===1 ? nums.size===40&&Math.min(...nums)===1&&Math.max(...nums)===40 : [...nums].some(n=>nums.has(n+1)&&nums.has(n+2));
   }
   return {candidate,hit,confirmed:confirmed&&sameTitle(x,d)};
  }catch{errors.push(labels[src]);return}
 }
 function combine(x,list,found){
  if(!found)return list;
  if(found.indexed&&!found.confirmed&&!found.alternatives&&list.some(r=>r.data.coverUrl===found.candidate.data.coverUrl))return list;
  if(found.indexed&&!found.confirmed&&!found.alternatives)return [...list,found.candidate];
  if(found.alternatives)return [...list,...found.alternatives.filter(c=>!list.some(r=>r.data.coverUrl===c.data.coverUrl))];
  const {candidate,hit,confirmed}=found,d=candidate.data;
  if(list.some(c=>d.coverUrl&&c.data.coverUrl===d.coverUrl&&mcSEIssueExact(c.data.issueNr,d.issueNr)))return list;
  const [,heading,,,name,vol,year]=hit.rule;
  const matches=list.filter(c=>{
   const a=c.data,[s,v]=series(a.series);
   return mcSEIssueExact(a.issueNr,d.issueNr)&&pub(a.publisher)===pub(d.publisher)&&
     (!found.indexed||!a.isbn||!!d.isbn&&mcSameBook(a,d))&&
     [series(heading)[0],key(name),series(d.series)[0]].includes(s)&&
     (!a.startYear||Number(a.startYear)===year)&&(!v||v===vol)&&(!a.volume||volume(a.volume)===vol)&&
     (!a.stage&&!a.edition&&!a.variant&&!a.variantOf)&&compatible(a.publicationDate,d.publicationDate)&&
     (!mcGcdId(x)||mcGcdId(x)===mcGcdId(a))&&
     (Number(a.startYear)===year||v===vol||volume(a.volume)===vol||a.publicationDate&&d.publicationDate&&String(a.publicationDate).length>=7);
  });
  if(matches.length===1&&sameTitle(matches[0].data,d)){
   const c=matches[0];
   return list.map(row=>row!==c?row:{...c,source:c.source+' · '+candidate.source,
     data:mcJoinEdition(c.data,d),score:Math.max(c.score||0,candidate.score),seriesExact:confirmed&&sameTitle(c.data,d)});
  }
  if(mcGcdId(x)&&!found.indexed)return list;
  if(found.indexed&&mcGcdId(x))return [...list,{...candidate,source:candidate.source+' · verificar edición',reviewOnly:true,seriesExact:false}];
  return [...list,{...candidate,seriesExact:confirmed&&!list.length}];
 }
 window.mcSpanishSeries={lookup,combine,match,dcLookup};
})();
