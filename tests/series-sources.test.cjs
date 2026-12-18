const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),test=require('node:test');
const nodes=new Map();
function node(id){
 if(!nodes.has(id))nodes.set(id,{classList:{add(){},remove(){},contains(){return false}},
  after(){},append(){},appendChild(){},insertBefore(){},addEventListener(){},querySelector:node,querySelectorAll:()=>[]});
 return nodes.get(id);
}
const c={setTimeout,clearTimeout,console,URLSearchParams,URL,addEventListener(){},
 document:{getElementById:node,createElement:()=>node(Symbol()),addEventListener(){}},
 localStorage:{getItem:()=>null},mcQuickSearchSeriesIssue:null,mcSearchFichaAll:null,mcSearchFichaCover:null,
 mcSearchFichaData:null,mcCompleteByCode:null,mcShowSearch(){},norm:s=>String(s).toLowerCase().replaceAll('ó','o'),esc:String,allStore:async()=>[],img:()=>'',mcSetBlank(){},$:()=>({}),
 Image:class{set src(v){this.naturalWidth=400;this.onload()}}};
c.window=c;vm.createContext(c);
for(const p of ['app6.js','search-engine.js','app27.js','series-rules.js','series-sources.js']){
 vm.runInContext(fs.readFileSync(p,'utf8').replace("(function(){const s=document.createElement('style');","(function(){return;const s=document.createElement('style');"),c);
}
c.mcScanJSON=async()=>{throw Error('offline')};
c.MI_COMICOTECA_CLOUD={url:'https://uihlavjgdqavhmpilimq.supabase.co',publishableKey:'public'};
c.MC_ACCOUNT_ID='tester';c.AbortSignal=AbortSignal;
c.sessionStorage=c.localStorage={getItem:k=>k==='mc_supabase_session_v1'?JSON.stringify({access_token:'test',user:{id:'tester'}}):null};
c.mcGcdRequest=async()=>({});c.mcSEStaticMaster=async()=>[];c.mcSourceRead=async(s,k,read)=>read();
const sample={publisher:'Fórum',catalogHeader:'Patrulla-X, Vol. II',issueNr:'1',notes:'private'};
const hit={id:'es-v1:pxf2:1',data:{publicationDate:'1996-04',letterer:'Elena Gueimunde',coverUrl:'https://fichas.universomarvel.com/esp/portadas/pxf2001.jpg'}};
const response=d=>async url=>{assert.equal(new URL(url).search,'?series=pxf2&issue=1');return {ok:true,json:async()=>d}};
test('Spanish providers require series, publisher and volume compatibility',()=>{
 const match=c.mcSpanishSeries.match;
 assert.equal(match(sample).id,'pxf2');
 assert.equal(match({...sample,publisher:'Planeta / DeAgostini'}).id,'pxf2');
 for(const bad of [{publisher:'ECC'},{startYear:1998},{stage:'otra'},{volume:'3'},{isbn:'9788415520597'},{issueNr:'2B'},{catalogHeader:'Conan el Bárbaro'}])assert.ok(!match({...sample,...bad}));
 assert.ok(match({...sample,catalogHeader:'Spawn Vol 1'}));
 assert.ok(match({...sample,catalogHeader:'El Castigador'}));
});
test('editor and Portadas share the same verified result and omit personal data',async()=>{
 c.fetch=response(hit);
 for(const opts of [{},{menu:true},{menu:true,batch:true}]){
  const res=await c.mcLookupEdition(sample,opts);
  assert.equal(res.enriched.length,1);
  assert.equal(res.enriched[0].data.letterer,hit.data.letterer);
  assert.equal(res.enriched[0].data.coverUrl,hit.data.coverUrl);
  assert.equal(res.enriched[0].seriesExact,true);
 }
});
test('different number, conflicting publication month and inaccessible provider',async()=>{
 c.fetch=response({...hit,id:'es-v1:pxf2:2'});
 assert.equal((await c.mcLookupEdition(sample)).enriched.length,0);
 c.fetch=response(hit);
 assert.equal((await c.mcLookupEdition({...sample,publicationDate:'2000-01'})).enriched.length,0);
 c.fetch=async()=>{throw Error('offline')};
 c.mcSEStaticMaster=async()=>[c.mcSECandidate('Master',{series:sample.catalogHeader,issueNr:1,publisher:'Fórum',startYear:'1996',writer:'Writer'})];
 const result=await c.mcLookupEdition(sample);
 assert.equal(result.enriched[0].data.writer,'Writer');
 assert.ok(result.errors.includes('Universo Marvel'));
});
test('only merge one matching edition, preserving credits and competing options',async()=>{
 c.fetch=response(hit);
 const found=await c.mcSpanishSeries.lookup(sample,{},[]);
 const a=c.mcSECandidate('GCD',{series:'Patrulla-X',publisher:'Planeta / DeAgostini',issueNr:1,startYear:'1996',writer:'A'});
 const b=c.mcSECandidate('GCD',{...a.data,startYear:'2001'});
 const list=c.mcSpanishSeries.combine(sample,[a,b],found);
 assert.equal(list.length,2);
 assert.equal(list[0].data.writer,'A');assert.equal(list[0].data.letterer,hit.data.letterer);
 assert.equal(list[1].data.letterer,undefined);
});
