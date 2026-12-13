const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const s=fs.readFileSync('sync-auto-runtime-v4.js','utf8');
const book={publisher:'Toutain',catalogHeader:'1984',startYear:'1978'};
const rows=[{...book,id:'a',issueNr:'61'},{...book,id:'b',coverKey:'b',issueNr:'2'},{...book,id:'c',publisher:'Other'},{...book,id:'d',issueNr:'1'}];
const database={name:'comicteca-user-account',transaction(store,mode){
 assert.equal(store,'comics');assert.equal(mode,'readonly');
 const req={},tx={objectStore:()=>({openCursor:()=>req})};
 let i=0;
 function step(){
   if(i===rows.length){tx.oncomplete();return}
   req.result={value:rows[i++],continue:()=>queueMicrotask(step)};req.onsuccess();
 }
 queueMicrotask(step);return tx;
}};
const cache={keys:async()=>['a-'+'f'.repeat(64),'a-'+'0'.repeat(64),'b-'+'1'.repeat(20),'c','d','unrelated'].map(k=>({url:'https://mi-comicoteca.local/cover/'+k})),
 match:async req=>new Response('test',{headers:{'Content-Type':req.url.endsWith('/d')?'text/html':'image/webp'}})};
const ctx={root:{caches:{has:async name=>name==='mi-comicoteca-cover-user-account',open:async name=>{assert.equal(name,'mi-comicoteca-cover-user-account');return cache}}}};
vm.runInNewContext(s.slice(s.indexOf('async function inspectSeriesCache'),s.indexOf('function coverDiagnostic')),ctx);
(async()=>{
 const report=await ctx.inspectSeriesCache(database,'account',rows[0]);
 assert.match(report,/3 fichas/);assert.match(report,/Con archivo en caché: 2/);
 assert.match(report,/sin vínculo: 1/);assert.match(report,/Números para revisar: 61\n/);
 await assert.rejects(ctx.inspectSeriesCache(database,'other',rows[0]),/Cuenta distinta/);
 ctx.root.caches.has=async()=>false;
 assert.match(await ctx.inspectSeriesCache(database,'account',rows[0]),/Con archivo en caché: 0/);
 console.log('OK: lectura, cuenta, serie, archivos duplicados y caché ausente');
})();
(async()=>{
 const rec={...rows[0],coverUrl:'https://example.com/a.jpg',notes:'private',authors:{artist:'Ana'}};
 const entry={key:'mc-history:account:1',uid:'account',id:'a',operation:'save',before:rows[0],after:rec};
 const events=[entry,{...entry,operation:'download',before:rec,after:rows[0]},
  {...entry,uid:'other',after:{...rec,issueNr:'2'}},
  {...entry,after:{...rec,publisher:'Other',issueNr:'3'}}];
 const db={name:database.name,transaction(store,mode){
  assert.equal(store,'settings');assert.equal(mode,'readonly');
  const req={},tx={objectStore:()=>({openCursor:range=>{assert.equal(range[0],'mc-history:account:');return req}})};
  let i=0;
  function step(){
   if(i===events.length){tx.oncomplete();return}
   req.result={value:events[i++],continue:()=>queueMicrotask(step)};req.onsuccess();
  }
  queueMicrotask(step);return tx;
 }};
 ctx.root.IDBKeyRange={bound:(...args)=>args};
 const h=await ctx.inspectSeriesHistory(db,'account',rec);
 assert.equal(h.versions.length,2);assert.doesNotMatch(JSON.stringify(h),/private/);
 assert.match(h.report,/Con portada: 61/);assert.match(h.report,/descarga: 1/);
 assert.match(h.report,/créditos en el historial: 1/);
 console.log('OK: historial por usuario y serie, sin notas privadas');
})();
