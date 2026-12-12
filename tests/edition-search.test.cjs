const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const box={},scan={isConnected:true},fields={writer:'Manual'};
const c={setTimeout,clearTimeout,console,URLSearchParams,addEventListener(){},document:{addEventListener(){},getElementById:()=>box},
  localStorage:{getItem:()=>null},mcQuickSearchSeriesIssue:null,mcSearchFichaAll:null,mcSearchFichaCover:null,
  mcSearchFichaData:null,mcCompleteByCode:null,mcShowSearch:(t,h)=>box.html=h,
  norm:s=>String(s).toLowerCase(),esc:String,allStore:async()=>[],img:()=>'',mcSetBlank:(k,v)=>fields[k] ||=v,
  $:id=>id==='#scanResult'?scan:{value:'9788416374595'}};
c.window=c;vm.createContext(c);
for(const p of ['app6.js','search-engine.js','app27.js']){
 vm.runInContext(fs.readFileSync(p,'utf8').replace("(function(){const s=document.createElement('style');","(function(){return;const s=document.createElement('style');"),c);
}
const x={catalogHeader:'Astro City: Confesión',publisher:'ECC',startYear:'2014',issueNr:'0'};
const row={...x,id:'gcd_2240229',issueNr:'[nn]',publicationDate:'2014-04'};
const urls=[];
c.mcFormComic=()=>x;
c.mcSEStaticMaster=async q=>c.mcSERowMatch(q,row)?[c.mcSEFromRow(q,row,{})]:[];
c.mcSEIsbnIndex=async()=>({});c.mcSEFetchJSON=async()=>[];
c.mcScanJSON=async url=>{urls.push(url);throw Error('offline')};
const url='https://files1.comics.org/img/gcd/covers_by_id/1458/w400/1458407.jpg';
c.mcGcdRequest=async id=>({...id,story_set:[],cover:url});
(async()=>{
 await c.mcSearchFichaAll();
 assert.equal(urls.length,2);
 const list=vm.runInContext('MCSearch.ficha',c);
 assert.equal(list.length,2);assert.equal(vm.runInContext('MCSearch.selectedFicha',c),-1);
 assert.equal(list[1].data.isbn,'');assert.equal(list[0].data.isbn,'9788416374595');
 for(const issueNr of ['0','[nn]']){
   c.mcFormComic=()=>({...x,publisher:'ecc',issueNr});
   await c.mcSearchFichaAll();
   assert.ok(box.html.indexOf('9788416374595')<box.html.indexOf('Google Books'));
   assert.ok(box.html.indexOf('Google Books')>0);
   assert.doesNotMatch(box.html,/Se conservará tu número 0/);
   assert.equal(vm.runInContext('MCSearch.selectedFicha',c),-1);
   assert.equal(vm.runInContext('MCSearch.ficha[0].data.writer',c),'Kurt Busiek');
 }
 assert.match(box.html,/Brent Anderson/);assert.match(box.html,/Kurt Busiek/);
 assert.equal((await c.mcLookupEdition(x,{menu:true})).enriched.length,2);
 await c.mcSEApplyFields(list[0].data);assert.equal(fields.writer,'Manual');assert.equal(fields.artist,'Brent Anderson');
 await c.lookupScanISBN();assert.match(scan.innerHTML,/Kurt Busiek/);
 const puertas={...x,catalogHeader:'Astro City: Puertas Abiertas',publisher:'ecc'};
 c.mcFormComic=()=>puertas;
 await c.mcSearchFichaAll();
 assert.match(box.html,/9788416070220/);
 assert.match(box.html,/9788416194216/);
 assert.doesNotMatch(box.html,/9788416374595/);
 assert.equal(vm.runInContext('MCSearch.selectedFicha',c),-1);
 for(const isbn of ['9788416070220','9788416194216','9788416194582','9788416374106']){
   const found=await c.mcEnrichEditions({isbn},[],[]);
   assert.equal(found.length,1);assert.equal(found[0].data.writer,'Kurt Busiek');
   assert.ok(found[0].data.coverUrl.endsWith(isbn+'.webp'));
 }
 assert.equal((await c.mcEnrichEditions({...puertas,issueNr:'1'},[],[])).length,0);
 assert.equal((await c.mcEnrichEditions({...puertas,publisher:'Planeta'},[],[])).length,0);
 const n=urls.length;
 c.Image=class {set src(u){this.naturalWidth=400;this.onload()}};
 const batch=await c.mcEnrichEditions(x,[list[1]],[],{batch:true});
 assert.equal(batch.length,1);assert.equal(batch[0].data.coverUrl,url);assert.equal(urls.length,n);
 assert.equal(await c.mcGcdCover('https://unrelated.invalid/a.jpg'),'');
 const generic=await c.mcEnrichEditions({isbn:'9788415748571'},[{source:'Test',data:{isbn:'9788415748571',publisher:'Test'}}],[]);
 assert.match(generic[0].data.coverUrl,/9788415748571.webp/);
 const book={title:'Prueba 2',publisher:'ECC Ediciones',publishedDate:'2019',authors:['Autor'],industryIdentifiers:[{identifier:'9780306406157'}]};
 c.mcScanJSON=async u=>u.includes('googleapis')?{items:[book,{...book,publisher:'Planeta'},{...book,publishedDate:'2020'},{...book,title:'Prueba 12'}].map(volumeInfo=>({volumeInfo}))}:{docs:[{isbn:['9780140328721']}]};
 const result=await c.mcTitleBooks({title:'Prueba',issue:'2',publisher:'ECC',year:'2019'},[]);
 assert.equal(result.length,1);assert.equal(result[0].data.unspecified,'Autor');assert.equal(result[0].data.writer,undefined);
 console.log('OK: ficha, menú, escáner, selección, lotes y filtros de edición');
})();
