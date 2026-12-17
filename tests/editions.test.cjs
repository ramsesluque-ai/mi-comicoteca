const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function load(search=''){
 const c={location:{search},URLSearchParams,mcSeriesCollectionKey:x=>x.catalogHeader,esc:s=>String(s).replaceAll('<','&lt;')};
 c.window=c;
 for(const path of ['collection-editions.js','reference-book.js'])vm.runInNewContext(fs.readFileSync(path,'utf8'),c);
 return c;
}
test('Public valuation and separate book and wallpaper previews',()=>{
 assert.equal(load().MCEditions.phase,1);
 assert.equal(load('?avance=libro').MCEditions.phase,2);
 assert.equal(load('?avance=fondos').MCEditions.phase,3);
});
test('Only compare matched positive prices and estimates in cents',()=>{
 const s=load().MCEditions.stats([{paid:9.75,estimated:'10,05'},{paid:100,estimated:''},{estimated:'1.234,56 €'},{paid:15,estimated:0}]);
 assert.equal(s.total,124461);assert.equal(s.delta,30);assert.equal(s.paid,975);assert.equal(s.missing,2);
});
test('Book omits wishlist, incomplete issues and personal data, paginates without covers',()=>{
 const {MCEditions:m,MCBook:b}=load();
 const x={catalogHeader:'Serie',publisher:'ECC',status:'In Collection',notes:'private',paid:12729};
 const groups=m.group([{...x,issueNr:11},x,{...x,issueNr:0},{...x,issueNr:4},{...x,title:'Especial'},{...x,status:'On Wish List',issueNr:6}]);
 assert.equal(groups[0].valid.length,4);assert.equal(groups[0].items.length,5);
 const html=b.build(groups,'<script>','',new Map());
 assert.ok(!html.includes('private')&&!html.includes('12729')&&!html.includes('<script>'));
 assert.equal(html.match(/<section /g).length,4);
 assert.ok(html.indexOf('N.º 4')<html.indexOf('N.º 11'));
});
