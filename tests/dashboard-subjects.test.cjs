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
