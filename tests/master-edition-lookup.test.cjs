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
 mcSearchFichaData:null,mcCompleteByCode:null,mcShowSearch(){},norm:s=>String(s).toLowerCase(),esc:String,allStore:async()=>[],img:()=>'',mcSetBlank(){},$:()=>({}),
 Image:class{set src(v){this.naturalWidth=400;this.onload()}}};
c.window=c;vm.createContext(c);
for(const p of ['app6.js','search-engine.js','app27.js','master-cover-contributions.js']){
 vm.runInContext(fs.readFileSync(p,'utf8').replace("(function(){const s=document.createElement('style');","(function(){return;const s=document.createElement('style');"),c);
}
c.mcScanJSON=async()=>{throw Error('offline')};
c.mcSEIsbnIndex=async()=>({});c.mcSEFetchJSON=async()=>[];
const url='https://files1.comics.org/img/gcd/covers_by_id/562/w400/562161.jpg';
test('Maestro y Colecciones muestran la misma portada sin ISBN aunque falle Google Books',async()=>{
 const row={id:'gcd_123456',publisher:'Zinco',catalogHeader:'Superman',volume:'2',startYear:'1987',issueNr:'1'};
 c.MCMasterUI={activeIssueRows:[row]};
 c.mcSEStaticMaster=async q=>[c.mcSEFromRow(q,row,{})];
 c.mcGcdRequest=async ({id})=>({id,story_set:[],cover:url});
 c.mcFormComic=()=>({...row});
 await c.mcSearchFichaAll();
 assert.equal(vm.runInContext('MCSearch.ficha[0].data.coverUrl',c),url);
 c.mcProposeMasterCover(row.id);
 await node('mcContribLookup').onclick();
 assert.equal(c.mcCoverLookupResults.length,1);
 assert.equal(c.mcCoverLookupResults[0].url,url);
 assert.match(node('mcContribLookupResults').innerHTML,/Elegir esta portada/);
 assert.equal(row.coverUrl,undefined);
});
test('Maestro conserva número cero, símbolos y enlaces alternativos sin duplicados',async()=>{
 const row={id:'test',publisher:'ECC',catalogHeader:'Batman / Superman: Especial',issueNr:0};
 c.MCMasterUI={activeIssueRows:[row]};
 let q;
 c.mcLookupEdition=async x=>{q=x;return {enriched:[{data:{coverUrls:[url,url,'javascript:bad']}}],errors:['GCD']}};
 c.mcProposeMasterCover(row.id);
 await node('mcContribLookup').onclick();
 assert.equal(q.issueNr,'0');assert.equal(q.catalogHeader,row.catalogHeader);
 assert.equal(c.mcCoverLookupResults.length,1);
 assert.match(node('mcContribLookupResults').innerHTML,/Consulta incompleta/);
});
