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
for(const p of ['app6.js','search-engine.js','app27.js']){
 vm.runInContext(fs.readFileSync(p,'utf8').replace("(function(){const s=document.createElement('style');","(function(){return;const s=document.createElement('style');"),c);
}
c.mcScanJSON=async()=>{throw Error('offline')};
const x={publisher:'Fórum',catalogHeader:'El Castigador',issueNr:42};
const book={...x,id:'gcd_687877',publisher:'Planeta / DeAgostini',startYear:'1988',
 title:'Puzzle',publicationDate:'1991-08',authors:{letterer:'Mónica Sánchez',artist:'Bill Reinhold'},
 synopsis:'Argumento de prueba',bookStories:[{title:'Final del juego',notes:'private'}],creditSource:'test',paid:25};
c.mcSEMasterIndex=async()=>{throw Error('offline')};
c.mcSEOverrides=async()=>({});
c.mcCatalogBooks=async pub=>pub===book.publisher?[book]:[];
c.mcGcdRequest=async()=>({story_set:[{script:'Mike Baron',inks:'Mark Farmer'}]});
test('Fórum uses the central edition without a cover or a static index',async()=>{
 for(const opts of [{},{menu:true},{menu:true,batch:true}]){
   const {enriched}=await c.mcLookupEdition(x,opts);
   assert.equal(enriched.length,1);
   const d=enriched[0].data;
   assert.equal(d.writer,'Mike Baron');assert.equal(d.letterer,book.authors.letterer);
   assert.equal(d.paid,undefined);assert.equal(d.bookStories[0].notes,undefined);
   const {next}=c.mcFillBibliography({...x,coverKey:'personal',authors:{artist:'Manual'}},d);
   assert.equal(next.coverKey,'personal');assert.equal(next.authors.artist,'Manual');
   assert.equal(next.authors.inker,'Mark Farmer');assert.equal(next.publicationDate,'1991-08');
   assert.equal(next.synopsis,book.synopsis);assert.equal(next.bookStories[0].title,'Final del juego');
   assert.equal(c.mcFillBibliography(next,d).changed,false);
 }
});
test('verified cover can be combined with credits but never replaces a personal plot',async()=>{
 const overlay={source:'cover',data:{gcdId:'687877',coverUrl:'https://test.invalid/image'}};
 const {enriched}=await c.mcLookupEdition(x,{overlay});
 const d=enriched[0].data;
 assert.equal(d.synopsis,book.synopsis);assert.equal(d.coverUrl,overlay.data.coverUrl);
 const {next}=c.mcFillBibliography({...x,synopsis:'Manual'},d);
 assert.equal(next.synopsis,'Manual');assert.equal(next.bookStories,undefined);
});
test('same issue with another edition id remains a separate choice even without image',async()=>{
 const local=Promise.resolve([{...book,id:'gcd_999',authors:{},coverUrl:'https://test.invalid/local'}]);
 const {enriched}=await c.mcLookupEdition(x,{context:{local}});
 assert.equal(enriched.length,2);
 assert.equal(enriched.find(i=>i.data.gcdId==='999').data.letterer,undefined);
});
test('multiple credited artists for an exact ISBN survive a second provider outage',async()=>{
 const isbn='9788416374595';
 c.mcScanJSON=async url=>{
   if(!url.includes('openlibrary'))throw Error('offline');
   return {['ISBN:'+isbn]:{title:'Test',identifiers:{isbn_13:[isbn]},contributors:[{name:'A',role:'Illustrator'},{name:'B',role:'Illustrator'},{name:'C',role:'Letterer'}]}};
 };
 const [row]=await c.mcBookSources(isbn,[]);
 assert.equal(row.artist,'A; B');assert.equal(row.letterer,'C');
});
