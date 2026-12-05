'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('Batman 257 approved Aguila cover can resolve the same dated main series issue only',()=>{
 const win={};vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../master-cover-contributions.js'),'utf8'),{window:win});
 const row={publisher:'Novaro',catalogHeader:'Batman',volume:'',stage:'',startYear:'1954',issueNr:'257',publicationDate:'1965-02-11'};
 const key='issue:novaro|batman||serie%20%C3%A1guila|1954|257|1965-02-11',url='https://example.test/257.jpg',approved={[key]:url};
 assert.equal(win.mcMasterApprovedCover(row,approved),url);
 for(const changed of [{stage:'Serie Avestruz'},{stage:'Serie Colibrí'},{publicationDate:'1965-02-12'},{publicationDate:''},{startYear:'1975'},{volume:'2'}])assert.equal(win.mcMasterApprovedCover({...row,...changed},approved),'');
});

test('Portadas bulk resolves legacy Batman - Novaro without year from unique published issue, preserving edition boundaries',()=>{
 const win={};vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../app24.js'),'utf8'),{window:win,mcSEIssue:v=>String(v??'').trim().replace(/^0+(?=\d)/,'')});
 const row={publisher:'Novaro',catalogHeader:'Batman - Novaro',issueNr:'0257',volume:'',stage:'',startYear:'',publicationDate:''};
 const key='issue:novaro|batman|||1954|257|1965-02-11',alias='issue:novaro|batman||serie%20%C3%A1guila|1954|257|1965-02-11',url='https://example.test/257.jpg';
 const find=(r,index)=>win.mcNovaroApprovedBatchCandidate(r,index);
 assert.equal(find(row,{[key]:url,[alias]:url}).data.coverUrl,url);
 assert.equal(find(row,{[alias]:url}).data.coverUrl,url);
 assert.equal(find(row,{[key]:url,[alias]:'https://example.test/other.jpg'}),null);
 assert.equal(find(row,{[key]:url,'issue:novaro|batman|||1954|257|1966-01-01':url}),null);
 for(const changed of [{publisher:'Bruguera'},{catalogHeader:'Superman'},{stage:'Serie Avestruz'},{stage:'Serie Colibrí'},{volume:'2'},{startYear:'1975'},{publicationDate:'1965-02-12'},{isbn:'1234567890123'},{issueNr:'258'}])assert.equal(find({...row,...changed},{[key]:url}),null);
});

test('Portadas bulk accepts a unique undated published issue, but never substitutes it for a known date',()=>{
 const win={};vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../app24.js'),'utf8'),{window:win,mcSEIssue:v=>String(v??'').trim()});
 const row={publisher:'Novaro',catalogHeader:'Batman - Novaro',issueNr:'180',startYear:'',publicationDate:''};
 const key='issue:novaro|batman|||1954|180|-1',url='https://example.test/180.jpg';
 const find=(r,index)=>win.mcNovaroApprovedBatchCandidate(r,index);
 assert.equal(find(row,{[key]:url}).data.coverUrl,url);
 assert.equal(find(row,{[key]:url}).data.publicationDate,'');
 assert.equal(find({...row,publicationDate:'-1'},{[key]:url}).data.coverUrl,url);
 assert.equal(find({...row,publicationDate:'1962-01-01'},{[key]:url}),null);
 assert.equal(find(row,{[key]:url,'issue:novaro|batman|||1954|180|1962-01-01':'https://example.test/other.jpg'}),null);
 assert.equal(find(row,{'issue:novaro|batman||serie%20avestruz|1954|180|-1':url}),null);
});
