'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('Batman 257 approved Aguila cover can resolve the same dated main series issue only',()=>{
 const win={};vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../master-cover-contributions.js'),'utf8'),{window:win});
 const row={publisher:'Novaro',catalogHeader:'Batman',volume:'',stage:'',startYear:'1954',issueNr:'257',publicationDate:'1965-02-11'};
 const key='issue:novaro|batman||serie%20%C3%A1guila|1954|257|1965-02-11',url='https://example.test/257.jpg',approved={[key]:url};
 assert.equal(win.mcMasterApprovedCover(row,approved),url);
 for(const changed of [{stage:'Serie Avestruz'},{stage:'Serie Colibrí'},{publicationDate:'1965-02-12'},{publicationDate:''},{startYear:'1975'},{volume:'2'}])assert.equal(win.mcMasterApprovedCover({...row,...changed},approved),'');
});
