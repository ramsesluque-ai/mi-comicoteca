const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function load(search=''){
 const c={location:{search},URLSearchParams,mcSeriesCollectionKey:x=>x.catalogHeader,esc:s=>String(s).replaceAll('<','&lt;')};
 c.window=c;
 for(const path of ['collection-editions.js','reference-book.js'])vm.runInNewContext(fs.readFileSync(path,'utf8'),c);
 return c;
}
test('Public valuation and book with wallpaper preview',()=>{
 assert.equal(load().MCEditions.phase,2);
 assert.equal(load('?avance=libro').MCEditions.phase,2);
 assert.equal(load('?avance=fondos').MCEditions.phase,3);
});
test('Only compare matched positive prices and estimates in cents',()=>{
 const s=load().MCEditions.stats([{paid:9.75,estimated:'10,05'},{paid:100,estimated:''},{estimated:'1.234,56 €'},{paid:15,estimated:0}]);
 assert.equal(s.total,124461);assert.equal(s.delta,30);assert.equal(s.paid,975);assert.equal(s.missing,2);
});
test('Book omits wishlist, incomplete issues and personal data, paginates without covers',()=>{
 const {MCEditions:m,MCBook:b}=load();
 const x={synopsis:'Argumento',color:'Blanco y negro',publicationDate:'1991-08',authors:{writer:'Mike Baron',artist:'Bill Reinhold'},catalogHeader:'Serie',publisher:'ECC',status:'In Collection',notes:'private',paid:12729};
 const groups=m.group([{...x,issueNr:11},x,{...x,issueNr:0},{...x,issueNr:4},{...x,title:'Especial'},{...x,status:'On Wish List',issueNr:6}]);
 assert.equal(groups[0].valid.length,4);assert.equal(groups[0].items.length,5);
 const html=b.build(groups,'<script>','',new Map());
 assert.ok(!html.includes('private')&&!html.includes('12729')&&!html.includes('<script>'));
 assert.equal(html.match(/<section /g).length,6);
 assert.ok(html.indexOf('N.º 4')<html.indexOf('N.º 11'));
});
test('Reference edition requires publication date and named roles without guessing them from cover credits',()=>{
 const {MCEditions:m,MCBook:b}=load();
 const row={issueNr:'42',publisher:'Fórum',catalogHeader:'El Castigador',status:'In Collection',authors:{cover_artist:'A'},startYear:1988,notes:'confidencial'};
 assert.deepEqual([...m.gaps(row)],['fecha de publicación','guionista','dibujante','colorista','argumento']);
 row.summary='Un resumen';row.authors={colorista:'Gregory Wright',guionista:'Mike Baron',dibujante:'Bill Reinhold'};
 row.publication_date='1991-02-31';assert.equal(m.gaps(row).length,1);
 row.publication_date='1991-08';assert.equal(m.gaps(row).length,0);
 row.summary='Un resumen';
 const html=b.build(m.group([row]),'Serie','',new Map());
 for(const key of ['agosto de 1991','Mike Baron','Bill Reinhold','Un resumen'])assert.ok(html.includes(key));
 assert.ok(!html.includes('confidencial'));
});
test('Publisher scope respects the Forum alias without merging other publishers',()=>{
 const key=load().MCEditions.publisherKey;
 assert.equal(key('Fórum'),key('Planeta / DeAgostini'));
 assert.notEqual(key('Fórum'),key('Planeta Cómic'));
 assert.notEqual(key('ECC'),key('ECC Argentina'));
});
test('Each story needs its own credits and plot. Printing in color is not a colorist',()=>{
 const {MCEditions:m,MCBook:b}=load();
 const row={issueNr:'42',publisher:'Fórum',catalogHeader:'El Castigador',status:'In Collection',publicationDate:'1991-08',color:'Color',synopsis:'Resumen del tomo',bookStories:[{writer:'A',artist:'B',inker:'C',colorist:'D',title:'Uno',plot:'La investigación'},{writer:'E',artist:'F',title:'Dos'}]};
 assert.deepEqual([...m.gaps(row)],['colorista','argumento']);
 Object.assign(row.bookStories[1],{plot:'El desenlace',colorist:'G'});
 assert.equal(m.gaps(row).length,0);
 const html=b.build(m.group([row]),'Serie','',new Map());
 assert.equal(html.match(/<dt>Colorista/g).length,2);
 assert.ok(html.includes('La investigación')&&html.includes('El desenlace'));
});
test('User grades retain legacy values and support the full scale',()=>{
 const c=load();c.sel=(id,label,v,options)=>JSON.stringify(options);
 vm.runInNewContext(fs.readFileSync('comic-grades.js','utf8'),c);
 const options=JSON.parse(c.MCGrades.field('Original'));
 assert.equal(options[1][0],'10 · Impecable');
 assert.equal(options.at(-1)[0],'Original');
 assert.ok(options.some(([k])=>k==='0,5 · Malo'));
});
test('Use cents, require three comparable sales, reject invalid inputs',()=>{
 const c=load();vm.runInNewContext(fs.readFileSync('comic-grades.js','utf8'),c);
 const estimate=c.MCGrades.estimate;
 assert.equal(estimate('80; 5; 10,05').median,1005);
 assert.equal(estimate('20;15;12.05;7').median,1353);
 for(const sample of ['1;2','1;-2;3','1;2;0','1;2;3€'])assert.ok(estimate(sample).error);
});
