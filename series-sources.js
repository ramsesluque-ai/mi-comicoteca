'use strict';
// Only a public rule code and issue number leave the browser.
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
 async function lookup(x,context,errors){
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
  const {candidate,hit,confirmed}=found,d=candidate.data;
  const [,heading,,,name,vol,year]=hit.rule;
  const matches=list.filter(c=>{
   const a=c.data,[s,v]=series(a.series);
   return mcSEIssueExact(a.issueNr,d.issueNr)&&pub(a.publisher)===pub(d.publisher)&&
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
  if(mcGcdId(x))return list;
  return [...list,{...candidate,seriesExact:confirmed&&!list.length}];
 }
 window.mcSpanishSeries={lookup,combine,match,dcLookup};
})();
