const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(count,lookup){
 const rows=Array.from({length:count},(_,i)=>({id:String(i+1),issueNr:String(i+1),catalogHeader:'1984',publisher:'Toutain'}));
 const settings=new Map(),progress={},selected={},saved=[];
 const c={DBN:'test',window:null,console,toast(){},uuid:()=>String(Math.random()),mcSortRecord:()=>0,
  setTimeout:fn=>fn(),document:{getElementById:id=>({mcAutoCoverProgress:progress,mcSelectedCount:selected})[id]},
  CoverVault:{attach:async row=>saved.push(row.id)},mcSEMergeCovers:u=>[u],getStore:async(_,id)=>rows.find(r=>r.id===id),
  putStore:async(k,v)=>{assert.equal(k,'settings');settings.set(v.key,v)},delStore:async(_,k)=>settings.delete(k),
  allStore:async()=>rows,mcLookupEdition:lookup,mcSEIssue:String,mcStrictCoverMatch:()=>true};
 c.window=c;vm.createContext(c);vm.runInContext(fs.readFileSync('app24.js','utf8'),c);
 const render=c.renderCovers;c.renderCovers=async()=>{};
 return {render,api:c.AutoCover,progress,selected,settings,saved,c};
}
const limited=()=>({errors:Object.assign(['GCD (límite de consultas, pausa temporal)'],{limited:new Set(['GCD'])}),enriched:[]});
const hit=()=>({errors:[],enriched:[{score:9500,data:{coverUrl:'https://example.invalid/cover.jpg'}}]});
test('142 seleccionadas: la pausa en la primera no bloquea la siguiente',async()=>{
 const seen=[];
 const {api,progress,selected,settings,saved,c}=setup(142,async q=>{seen.push(q.issueNr);return q.issueNr==='2'?hit():limited()});
 await api.selectFiltered();await api.runSelected();
 assert.equal(seen.length,142);assert.deepEqual(saved,['2']);assert.match(progress.textContent,/142 fichas revisadas/);
 assert.doesNotMatch(progress.textContent,/detenido/);assert.match(selected.textContent,/0 seleccionadas/);
 assert.equal(settings.get('mc-cover-review-v1:comic:1').state,'retry');
 (await c.getStore('comics','2')).coverKey='saved';
 c.mcLookupEdition=async()=>hit();await api.selectFiltered();await api.runSelected();assert.equal(saved.length,142);
 assert.equal(saved.filter(id=>id==='2').length,1);assert.match(selected.textContent,/^0 seleccionadas/);
});
test('una pausa corta se reintenta una sola vez',async()=>{
 let calls=0;const {api,c,saved}=setup(1,async()=>++calls===1?limited():hit());
 c.mcProviderPause=new Map([['GCD',Date.now()+2000]]);
 await api.selectFiltered();await api.runSelected();assert.equal(calls,2);assert.deepEqual(saved,['1']);
});
test('Detener conserva la selección y evita guardar un resultado tardío',async()=>{
 const {api,saved,settings}=setup(2,async()=>{api.stop();return hit()});
 await api.selectFiltered();await api.runSelected();assert.equal(saved.length,0);assert.match(settings.get("mc-cover-review-v1:last").text,/detenido/);
});
test('failed download saves the exact URL and credits in the tracked personal record',async()=>{
 const {api,c,settings}=setup(1,async()=>({errors:[],enriched:[{score:9500,data:{coverUrl:'https://example.invalid/1.jpg',writer:'Writer',title:'New'}}]}));
 const row=await c.getStore('comics','1');row.title='Manual';
 c.mcCredits=d=>d.writer?{writer:d.writer}:{};c.mcSEBibliographic=String;
 c.CoverVault.attach=async()=>{throw Error('HTTP 403')};
 const put=c.putStore;
 let saved;c.putStore=(k,v)=>k==='comics'?(saved=v):put(k,v);
 await api.selectFiltered();await api.runSelected();
 assert.equal(saved.coverUrl,'https://example.invalid/1.jpg');assert.equal(saved.coverSourceUrl,saved.coverUrl);
 assert.equal(saved.coverRemotePending,true);assert.equal(saved.coverSyncPending,false);
 assert.equal(saved.authors.writer,'Writer');assert.equal(saved.title,'Manual');
 assert.match(settings.get('mc-cover-review-v1:last').text,/enlaces pendientes de copia 1/);
});
test('two alternative editions stay available for manual review without writing the comic',async()=>{
 const {api,settings}=setup(1,async()=>({errors:[],enriched:[hit().enriched[0],{source:'Second',data:{coverUrl:'https://example.invalid/2.jpg',writer:'Writer'}}]}));
 await api.selectFiltered();await api.runSelected();
 const flag=settings.get('mc-cover-review-v1:comic:1');
 assert.equal(flag.state,'review');assert.equal(flag.options[1].data.writer,'Writer');
});
test('a later rejection wins over an in-flight failed download',async()=>{
 const {api,c}=setup(1,async()=>hit());const row=await c.getStore('comics','1');
 c.mcCredits=()=>({});let writes=0;const put=c.putStore;
 c.putStore=(k,v)=>k==='comics'?writes++:put(k,v);
 c.CoverVault.attach=async(_,url)=>{row.coverRejectedSourceUrl=url;throw Error('rejected')};
 await api.selectFiltered();await api.runSelected();assert.equal(writes,0);
});
test('long pause resumes once, on the same screen, excluding completed and modified rows',async()=>{
 let now=100000,again,seen=[];
 const {api,c,saved}=setup(3,async q=>{seen.push(q.issueNr);return q.issueNr==='2'?hit():limited()});
 c.Date={now:()=>now};c.mcProviderPause=new Map([['GCD',now+60000]]);
 c.setTimeout=(fn,delay)=>{if(delay>5000){again=fn;return 5}fn()};c.clearTimeout=()=>{};
 c.document.getElementById=()=>({});
 await api.selectFiltered();await api.runSelected();assert.equal(typeof again,'function');
 (await c.getStore('comics','3')).title='Revised';
 now+=62000;seen=[];c.mcLookupEdition=async q=>{seen.push(q.issueNr);return hit()};
 again();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen,['1']);assert.deepEqual(saved,['2','1']);
});
test('cancelled retry never resumes',async()=>{
 let again,calls=0;
 const {api,c}=setup(1,async()=>{calls++;return limited()});
 c.mcProviderPause=new Map([['GCD',Date.now()+60000]]);
 c.setTimeout=(fn,delay)=>{if(delay>5000){again=fn;return 5}fn()};c.clearTimeout=()=>{};
 await api.selectFiltered();await api.runSelected();await api.cancelRetry();again();assert.equal(calls,1);
});
function login(c,fetcher){
 c.DBN='comicteca-user-test'; c.MC_ACCOUNT_ID='test';c.MI_COMICOTECA_CLOUD={url:'https://test.invalid',publishableKey:'public'};
 c.localStorage=c.sessionStorage={getItem:()=>JSON.stringify({user:{id:'test'},access_token:'fake'})};c.AbortSignal=AbortSignal;c.fetch=fetcher;
}
test('solo se marca en servidor la ficha confirmada y se excluyen datos personales',async()=>{
 const {api,c,settings}=setup(2,async()=>limited());let payload;
 (await c.getStore('comic','1')).notes='privado';
 login(c,async(_,options)=>{payload=JSON.parse(options.body);return {ok:true,json:async()=>['1']}});
 await api.selectFiltered();await api.runSelected();
 assert.equal(payload.p_action,'add');assert.equal(payload.p_items.length,2);
 assert.ok(!JSON.stringify(payload).includes('privado'));
 assert.equal(settings.get('mc-cover-review-v1:comic:1').reason,'Servidor');
 assert.notEqual(settings.get('mc-cover-review-v1:comic:2').reason,'Servidor');
});
test('un fallo del servidor mantiene el reintento local',async()=>{
 const {api,c,settings}=setup(1,async()=>limited());
 login(c,async()=>{throw Error('offline')});
 await api.selectFiltered();await api.runSelected();
 const flag=settings.get('mc-cover-review-v1:comic:1');
 assert.equal(flag.state,'retry');assert.notEqual(flag.reason,'Servidor');
});
test('Portadas muestra un único aviso y oculta los detalles técnicos del lote',async()=>{
 for(const accepted of [[],['1'],['1','2']]){
  const {render,api,c}=setup(2,async()=>limited());
  login(c,async()=>({ok:true,json:async()=>accepted}));
  const controls={},body={};
  c.document.getElementById=id=>({mcCoverControls:controls,coversbody:body})[id];
  c.img=()=>'';c.mcProviderPause=new Map();c.mcSourceNotice=()=> 'Reintentar en 57:23';
  await api.selectFiltered();await api.runSelected();await render(false);
  const [main,details]=controls.innerHTML.split('<details');
  assert.equal((main.match(/role="status"/g)||[]).length,1);
  assert.doesNotMatch(main,/Último lote|Reintentar en|Pendientes de reintento|Buscar en segundo plano/);
  assert.equal(details,undefined);
  assert.doesNotMatch(main+body.innerHTML,/incidencias|reintento|en pausa|para revisar|sin coincidencias/i);
  assert.match(main,accepted.length?/en proceso/:/2 fichas revisadas/);
 }
});
test('seleccionar la segunda página reemplaza la primera y el doble clic inicia un solo lote',async()=>{
 const seen=[],{render,api,c,progress,selected}=setup(120,async q=>{
  if(seen.length===10)assert.match(progress.textContent,/10 de 60 fichas/);
  seen.push(q.issueNr);return limited();
 });
 const controls={},body={};
 c.document.getElementById=id=>({mcCoverControls:controls,coversbody:body,mcAutoCoverProgress:progress,mcSelectedCount:selected})[id];
 c.img=()=>'';
 c.renderCovers=render;await render(false);await api.selectPage();api.next();await render(false);await api.selectPage();
 assert.equal(selected.textContent,'60 seleccionadas');
 await Promise.all([api.runSelected(),api.runSelected()]);
 assert.deepEqual(seen,Array.from({length:60},(_,i)=>String(i+61)));
 assert.equal(selected.textContent,'0 seleccionadas');
 await api.runSelected();assert.equal(seen.length,60);
});
test('no vuelve a pedir una ficha en curso en el servidor',async()=>{
 let calls=0;
 const {api,c,selected}=setup(1,async()=>{calls++;return limited()});
 login(c,async()=>({ok:true,json:async()=>['1']}));
 await api.selectFiltered();await api.runSelected();await api.selectFiltered();
 assert.equal(selected.textContent,'0 seleccionadas');
 await api.runSelected();assert.equal(calls,1);
});
test('Sin portada usa filas sin imágenes vacías y Con portada mantiene la galería',async()=>{
 const {api,c,render}=setup(2,async()=>hit());
 const controls={},body={},images=[];
 c.document.getElementById=id=>({mcCoverControls:controls,coversbody:body})[id];
 c.img=x=>{images.push(x.id);return '<img>'};
 c.renderCovers=render;
 Object.assign(await c.getStore('comics','1'),{issueNr:0,title:'A & B',isbn:'12345'});
 (await c.getStore('comics','2')).coverKey='saved';
 await render(false);
 assert.match(body.innerHTML,/<li class="mc-issue-row">/);
 assert.match(body.innerHTML,/Nº 0.*1984.*A &amp; B/);
 assert.match(body.innerHTML,/Toutain · ISBN 12345/);
 assert.match(body.innerHTML,/Buscar portada y datos.*Subir imagen.*Ficha/);
 assert.doesNotMatch(body.innerHTML,/cover-manager-card|<img/);
 assert.deepEqual(images,[]);
 await api.setCoverState('all');
 assert.equal(body.innerHTML.match(/<li class="mc-issue-row">/g).length,2);
 assert.deepEqual(images,['2']);
 await api.setCoverState('covered');
 assert.match(body.innerHTML,/cover-manager-grid/);
 assert.deepEqual(images,['2','2']);
});
test('el avance cuenta imágenes guardadas y fichas enriquecidas, sin sumar enlaces pendientes',async()=>{
 const messages=[];
 const {api,c,progress}=setup(3,async q=>{
  messages.push(progress.textContent);
  const result=hit();
  if(q.issueNr==='1')Object.assign(result.enriched[0].data,{writer:'Guionista',pages:42});
  return result;
 });
 c.mcCredits=x=>x.writer?{writer:x.writer}:{};
 c.mcSEBibliographic=String;
 c.CoverVault.attach=async(row,url,options)=>{
  if(row.id==='2')throw Error('offline');
  await options.beforeSave();
 };
 const put=c.putStore;
 c.putStore=(k,v)=>k==='comics'?Promise.resolve():put(k,v);
 await api.selectFiltered();await api.runSelected();
 assert.match(messages[0],/0 de 3 fichas · Portadas guardadas: 0 · Fichas con datos nuevos: 0/);
 assert.match(messages[1],/1 de 3 fichas · Portadas guardadas: 1 · Fichas con datos nuevos: 1/);
 assert.match(messages[2],/2 de 3 fichas · Portadas guardadas: 1 · Fichas con datos nuevos: 1/);
 assert.match(progress.textContent,/3 fichas revisadas · Portadas guardadas: 2 · Fichas con datos nuevos: 1/);
});
