'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('shared approved covers load beyond 1000 and preserve cache after a partial network failure',async()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'../master-cover-contributions.js'),'utf8');
 const rows=Array.from({length:1571},(_,i)=>({identity_key:'issue:'+String(i).padStart(4,'0'),cover_url:'https://example.test/'+i+'.jpg'}));
 const key='issue:novaro|batman||serie%20%C3%A1guila|1954|257|1965-02-11';
 rows[1450]={identity_key:key,cover_url:'https://example.test/257.jpg'};
 let fail=false;const offsets=[];
 const win={MI_COMICOTECA_CLOUD:{url:'https://example.test',publishableKey:'test'}};
 vm.runInNewContext(source,{window:win,console:{warn(){}},Date,fetch:async(url)=>{const u=new URL(url),offset=Number(u.searchParams.get('offset'));offsets.push(offset);return {ok:!(fail&&offset===500),status:503,json:async()=>fail&&offset===500?{message:'offline'}:rows.slice(offset,offset+500)}}});
 const first=await win.mcSharedCovers(true);
 assert.equal(Object.keys(first).length,1571);assert.equal(first[key],'https://example.test/257.jpg');
 assert.deepEqual(offsets,[0,500,1000,1500,1571]);
 fail=true;const second=await win.mcSharedCovers(true);assert.equal(Object.keys(second).length,1571);assert.equal(second[key],first[key]);
});
