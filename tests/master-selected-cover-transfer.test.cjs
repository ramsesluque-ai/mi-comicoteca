'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'../master-static.js'),'utf8');
const start=src.indexOf('addFromMaster=async function transferFromMaster(id,status)');
const end=src.indexOf('\n\n',start);
const transfer=src.slice(start,end);
test('both destinations preserve the exact displayed cover, not a duplicate source row',async()=>{
 const publicUrl='https://example.test/86.jpg',otherUrl='https://example.test/wrong.jpg';
 for(const status of ['In Collection','On Wish List']){
  const selected={id:'same',issueNr:'86',title:'Batman',coverUrl:publicUrl,coverKey:'foreign-key'};
  const raw={...selected,coverUrl:otherUrl};
  const records=[],attachments=[],notices=[];
  const window={mcSharedCovers:async()=>({}),mcMasterCoverKey:()=>'',CoverVault:{attach:async(c,url)=>{attachments.push(url);throw Error('offline')}}};
  const MCMasterUI={activeDisplayedRows:[selected],activeIssueRows:[raw],collectionKey:'batman'};
  const add=new Function('MCMasterUI','window','mcMasterEnrichRows','cleanComic','uuid','putStore','CoverVault','toast','openMasterCollection','console','return '+transfer)(MCMasterUI,window,async()=>[raw],x=>x,()=> 'personal-id',async(_,c)=>records.push(c),window.CoverVault,x=>notices.push(x),async()=>{},{warn(){}});
  await add('same',status);
  assert.equal(records[0].coverUrl,publicUrl);
  assert.equal(records[0].coverKey,'');
  assert.equal(records[0].status,status);
  assert.equal(attachments[0],publicUrl);
  assert.ok(notices[0].includes('Se conserva el enlace de la portada'));
 }
});

test('Maestro transfers carry a stable central link and keep a separate personal ID',async()=>{
 const central='11111111-1111-4111-8111-111111111111',publicUrl='https://example.test/86.jpg';
 for(const status of ['In Collection','On Wish List']){
  const selected={id:'static-86',masterComicId:central,issueNr:'86',title:'Batman',coverUrl:publicUrl,coverKey:'foreign-key'};
  const records=[],window={mcSharedCovers:async()=>({}),mcMasterCoverKey:()=>''};
  const MCMasterUI={activeDisplayedRows:[selected],collectionKey:'batman'};
  const add=new Function('MCMasterUI','window','mcMasterEnrichRows','cleanComic','uuid','putStore','CoverVault','toast','openMasterCollection','console','return '+transfer)(MCMasterUI,window,async()=>[selected],x=>x,()=> 'personal-id',async(_,c)=>records.push(c),null,()=>{},async()=>{},console);
  await add(selected.id,status);
  assert.equal(records[0].id,'personal-id');assert.equal(records[0].masterComicId,central);assert.equal(records[0].masterSourceId,'static-86');assert.equal(records[0].coverKey,'');assert.equal(records[0].coverUrl,publicUrl);assert.equal(records[0].status,status);
 }
});


test('double click and repeated transfer do not duplicate a comic already linked to the account',async()=>{
 const selected={id:'static-86',issueNr:'86',title:'Batman',coverUrl:'https://example.test/86.jpg'};
 const records=[],notices=[];let release;const delay=new Promise(r=>{release=r});
 const window={mcSharedCovers:async()=>({}),mcMasterCoverKey:()=>''};
 const MCMasterUI={activeDisplayedRows:[selected],collectionKey:'batman'};
 const add=new Function('MCMasterUI','window','mcMasterEnrichRows','cleanComic','uuid','putStore','CoverVault','toast','openMasterCollection','console','allStore','return '+transfer)(MCMasterUI,window,async()=>{await delay;return [selected]},x=>x,()=> 'personal-id',async(_,c)=>records.push(c),null,x=>notices.push(x),async()=>{},console,async()=>records);
 const first=add(selected.id,'In Collection');await add(selected.id,'On Wish List');release();await first;
 assert.equal(records.length,1);assert.equal(records[0].status,'In Collection');
 await add(selected.id,'On Wish List');assert.equal(records.length,1);assert.ok(notices.at(-1).includes('ya está en tu catálogo'));
});
