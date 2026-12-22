const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=f=>fs.readFileSync(f+'.js','utf8');
const norm=v=>String(v||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function setup(rows){
 const c={current:'dashboard',norm,mcSENorm:norm,URLSearchParams,location:{search:''},localStorage:{getItem:()=>null},document:{readyState:'loading',addEventListener(){}},
 allStore:async k=>k==='comics'?rows:[],head:()=>'',esc:String,money:String,num:x=>Number(x)||0};
 c.window=c;
 for(const code of [read('comic-subjects'),read('app1').split('\n').filter(l=>/^function (collectionParts|clabel|ckey)\(/.test(l)).join('\n'),read('app15').split('function mcSeriesFilterRows')[0],read('master-static').split('function mcMasterIsNovaroBatmanAguila').slice(1).map(s=>'function mcMasterIsNovaroBatmanAguila'+s.split('function mcMasterIssueSort')[0])[0],read('dashboard-pbi'),read('collection-editions')])vm.runInNewContext(code,c);
 return c;
}
const a={publisher:'forum',catalogHeader:'Los 4 Fantásticos',volume:'1',startYear:'1983',stage:'Atlantis Ataca',issueNr:'86',status:'In Collection'};
test('El arco se conserva en la ficha sin separar la colección ni unir cabeceras',()=>{
 const b={...a,stage:'',issueNr:'85'},c=setup([]);
 for(const key of [c.mcSeriesCollectionKey,c.mcMasterGroupKey]){
  assert.equal(key(a),key(b));
  for(const other of [{publisher:'Panini'},{volume:'2'},{startYear:'1995'},{catalogHeader:'El Castigador'}])assert.notEqual(key(a),key({...a,...other}));
 }
 const groups=c.MCEditions.group([a,b]);
 assert.equal(groups.length,1);
 for(const label of [c.clabel(a),c.mcMasterGroupLabel(a),groups[0].meta])assert.doesNotMatch(label,/Atlantis/);
 assert.equal(a.stage,'Atlantis Ataca');
 const manual={...a,universe:'DC',character:'Propio'};
 assert.equal(c.MCSubjects.enrich(manual),manual);
 assert.equal(c.MCSubjects.enrich({catalogHeader:'Atlantis Ataca'}).character,undefined);
});
test('Desglose del volumen 1, con alias, fichas incompletas y arcos',async()=>{
 const rows=Array.from({length:134},(_,i)=>({...a,issueNr:String(i+1),stage:i===85?a.stage:'',character:i%2?'Fantastic Four':'',status:i<51?'In Collection':'On Wish List',startYear:i<29?'1983':'',...i>=87?{catalogHeader:'Los 4 Fantásticos Vol I',volume:''}:{}}));
 const before=JSON.stringify(rows),c=setup(rows),d=c.PbiDashboard;
 d.setScope('all');await d.filter('character','Fantastic%20Four');
 const html=await d.view();
 assert.ok(html.includes('51 en colección · 83 wishlist'));
 assert.ok(html.includes('134 ↗'));
 assert.ok(!html.includes('Atlantis Ataca'));
 assert.equal(JSON.stringify(rows),before);
});
test('La vista final de Colecciones y su modal incluyen el 86 en el volumen completo',async()=>{
 const rows=Array.from({length:134},(_,i)=>({...a,id:String(i+1),issueNr:String(i+1),stage:i===85?a.stage:'',status:i<51?'In Collection':'On Wish List',startYear:i<29?'1983':'',...i>=87?{catalogHeader:'Los 4 Fantásticos Vol I',volume:''}:{}}));
 const c=setup(rows),body={},modal={classList:{remove(){}}};
 Object.assign(c,{page:1,filters:{},img:()=>'',statusPill:String,renderSeries(){},openSeries(){},mcSEMasterIndex:async()=>({}),mcSEPublisherMeta:()=>[{chunks:['sample']}],mcSEFetchJSON:async()=>[rows[85]]});
 c.document.querySelector=s=>s==='#modal'?modal:s==='#seriesbody'?body:null;
 for(const f of ['app38','app39'])vm.runInNewContext(read(f),c);
 for(const filters of [{},{stage:'Atlantis Ataca'},{q:'Los 4 Fantásticos vol 1'},{catalogHeader:a.catalogHeader,volume:'1',startYear:'1983'}]){
  c.filters=filters;
  await c.renderSeries();
  assert.equal(body.innerHTML.match(/<article/g)?.length,1);
  assert.match(body.innerHTML,/<b>134<\/b> números registrados/);
  assert.doesNotMatch(body.innerHTML,/Atlantis/);
  await c.openSeries(body.innerHTML.match(/openSeries\('([^']+)'/)[1]);
  assert.match(modal.innerHTML,/51 números en colección · 83 wishlist · 134 registros/);
  assert.equal(modal.innerHTML.match(/>#86</g)?.length,1);
 }
 assert.equal(rows[85].stage,'Atlantis Ataca');
});
test('La editorial personal prevalece sobre la agrupación del buscador',async()=>{
 const planeta={...a,publisher:'Planeta / DeAgostini',stage:''},body={},modal={classList:{remove(){}}};
 const c=setup([a,planeta]);
 Object.assign(c,{page:1,filters:{publisher:'Fórum'},img:()=>'',statusPill:String,renderSeries(){},openSeries(){},mcSECanonPub:()=>planeta.publisher,mcSEMasterIndex:async()=>({}),mcSEPublisherMeta:()=>[{chunks:['fixture']}],mcSEFetchJSON:async()=>[planeta]});
 c.document.querySelector=s=>s==='#modal'?modal:s==='#seriesbody'?body:null;
 for(const f of ['app38','app39'])vm.runInNewContext(read(f),c);
 for(const publisher of ['Fórum',planeta.publisher]){
  c.filters={publisher};
  await c.renderSeries();
  assert.ok(body.innerHTML.includes('class="comic-kicker">'+publisher+'<'));
  assert.equal(body.innerHTML.match(/<article/g)?.length,1);
  await c.openSeries(body.innerHTML.match(/openSeries\('([^']+)'/)[1]);
  assert.ok(modal.innerHTML.includes(publisher+' · Los 4 Fantásticos'));
  assert.equal(modal.innerHTML.match(/>#86</g)?.length,1);
 }
 c.filters={};await c.renderSeries();
 assert.equal(body.innerHTML.match(/<article/g)?.length,2);
});
