const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function load(){
 const c={mcSECandidate:(source,data)=>({source,data}),mcSEIssue:String,URL,console};
 c.window=c;
 for(const f of ['dc-dates.js','series-sources.js','comic-grades.js'])vm.runInNewContext(fs.readFileSync(f,'utf8'),c);
 return c;
}
const row={publisher:'Zinco',catalogHeader:'Superman',volume:'2',startYear:'1987',issueNr:'1'};
test('Proyecto DC resolves only unambiguous series and verified issue dates',async()=>{
 const {mcSpanishSeries:s}=load();
 const hit=await s.lookup(row,{},[]);
 assert.equal(hit.candidate.data.publicationDate,'1987-04');
 for(const patch of [{stage:'otro'},{startYear:'1988'},{variant:'especial'},{issueNr:'1A'},{issueNr:'999'},{publisher:'Forum'},{publicationDate:'1989-12'},{volume:'',startYear:''}])assert.ok(!s.dcLookup({...row,...patch}));
 assert.equal(s.dcLookup({...row,publicationDate:'-1'}).candidate.data.publicationDate,'1987-04');
});
test('Evidence for a known issue stops applying after edits, never substitutes for sales',()=>{
 const {MCGrades:g,mcSpanishSeries:s}=load();
 const x={publisher:'Planeta DeAgostini',catalogHeader:'52',issueNr:'1',startYear:'2007',condition:'10 · Impecable'};
 const d=s.dcLookup(x).candidate.data;
 x.publicationDate=d.publicationDate;
 assert.equal(g.missing(x).length,1);
 x.editionEvidence={series:[x.publisher,'52','','','2007'],number:'1',year:'2007',source:d.sourceUrl};
 assert.equal(g.missing(x).length,0);
 assert.equal(g.analyze(x).result,null);
 for(const patch of [{publisher:'Otra'},{issueNr:'2'},{publicationDate:'1999'},{catalogHeader:'Batman'},{editionEvidence:{...x.editionEvidence,source:'https://example.com'}}])assert.equal(g.missing({...x,...patch}).length,1);
});
