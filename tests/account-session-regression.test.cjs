'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const KEY='mc_supabase_session_v1';
const UID='0bcbe06d-263d-4ac1-a516-355d27d417f1';
const billing=fs.readFileSync(path.join(root,'commercial-billing.js'),'utf8');
const app1=fs.readFileSync(path.join(root,'app1.js'),'utf8');
function storage(values={}){
 const entries=new Map(Object.entries(values));
 return {getItem:key=>entries.get(key)||null,setItem:(key,value)=>entries.set(key,String(value)),removeItem:key=>entries.delete(key)};
}
function session(access='OLD'){return {user:{id:UID},access_token:access,refresh_token:'REFRESH'};}
function isolatedBilling({persisted=null,tab=null,responder}){
 const localStorage=storage(persisted?{[KEY]:JSON.stringify(persisted)}:{});
 const sessionStorage=storage(tab?{[KEY]:JSON.stringify(tab)}:{});
 const listeners={};
 let reloads=0;
 class HeadersMock{
  constructor(o={}){this.headers={...o};}
  set(k,v){this.headers[k]=v;}
  get(k){return this.headers[k];}
 }
 const window={MI_COMICOTECA_CLOUD:{url:'https://test.invalid',publishableKey:'public'},addEventListener:(type,fn)=>listeners[type]=fn};
 const sandbox={window,document:{addEventListener(){}},location:{reload(){reloads++;}},localStorage,sessionStorage,Headers:HeadersMock,fetch:responder};
 vm.runInNewContext(billing,sandbox,{filename:'commercial-billing.js'});
 return {api:window.CommercialBilling,localStorage,sessionStorage,listeners,reloads:()=>reloads};
}
test('persisted account selects its IndexedDB namespace after a tab restart',()=>{
 const start=app1.indexOf('function mcAccountStorageId()');
 const end=app1.indexOf('const MC_ACCOUNT_ID');
 assert.ok(start>=0&&end>start);
 const selector=app1.slice(start,end);
 const sandbox={localStorage:storage({[KEY]:JSON.stringify(session())}),sessionStorage:storage()};
 vm.runInNewContext(selector+'; result=mcAccountStorageId()',sandbox);
 assert.equal(sandbox.result,UID);
});
test('401 refreshes tokens without changing user identity',async()=>{
 let calls=0;
 const responder=async(url,opt)=>{
  calls++;
  if(url.includes('grant_type=refresh_token'))return {ok:true,status:200,json:async()=>session('NEW')};
  if(url.endsWith('/auth/v1/user'))return opt.headers.get('Authorization')==='Bearer NEW'?{ok:true,status:200,json:async()=>({id:UID})}:{ok:false,status:401};
  throw Error('Unexpected endpoint');
 };
 const x=isolatedBilling({persisted:session(),responder});
 const user=await x.api.currentUser();
 assert.equal(user.id,UID);
 assert.equal(JSON.parse(x.localStorage.getItem(KEY)).access_token,'NEW');
 assert.equal(JSON.parse(x.sessionStorage.getItem(KEY)).access_token,'NEW');
 assert.equal(calls,3);
});
test('temporary network failure does not erase account session',async()=>{
 const x=isolatedBilling({persisted:session(),responder:async()=>{throw Error('network down')}});
 await assert.rejects(()=>x.api.currentUser(),/network down/);
 assert.equal(JSON.parse(x.localStorage.getItem(KEY)).user.id,UID);
 assert.equal(JSON.parse(x.sessionStorage.getItem(KEY)).user.id,UID);
});
test('cross-tab sign out discards stale tab session and reloads',()=>{
 const x=isolatedBilling({persisted:session(),tab:session(),responder:async()=>{throw Error('unused')}});
 x.localStorage.removeItem(KEY);
 x.listeners.storage({key:KEY,newValue:null});
 assert.equal(x.sessionStorage.getItem(KEY),null);
 assert.equal(x.reloads(),1);
});
test('unexpected account identity during token refresh is rejected',async()=>{
 const other='f3a42ed3-9735-480e-baba-06bc32d36db5';
 const responder=async(url)=>{
  if(url.includes('grant_type=refresh_token'))return {ok:true,status:200,json:async()=>({...session('NEW'),user:{id:other}})};
  return {ok:false,status:401};
 };
 const x=isolatedBilling({persisted:session(),responder});
 await assert.rejects(()=>x.api.currentUser(),/identidad distinta/);
 assert.equal(JSON.parse(x.localStorage.getItem(KEY)).user.id,UID);
});
test('deployment HTML references new account and diagnostic versions',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.match(html,/src="app1\.js\?v=[A-Za-z0-9_-]+"/);
 for(const marker of ['commercial-billing.js?v=20261221-quota1','account-storage-diagnostic.js?v=20261116-auth-badjwt403'])assert.ok(html.includes(marker),marker);
});

test('simultaneous membership and collection checks refresh once',async()=>{
 let refreshCalls=0;
 const responder=async(url,opt)=>{
  if(url.includes('grant_type=refresh_token')){
   refreshCalls++;
   await Promise.resolve();
   return {ok:true,status:200,json:async()=>session('NEW')};
  }
  if(url.endsWith('/auth/v1/user')){
   return opt.headers.get('Authorization')==='Bearer NEW'
    ?{ok:true,status:200,json:async()=>({id:UID})}
    :{ok:false,status:401};
  }
  throw Error('Unexpected auth request');
 };
 const x=isolatedBilling({persisted:session(),responder});
 const users=await Promise.all([x.api.currentUser(),x.api.currentUser()]);
 assert.equal(users.length,2);
 assert.ok(users.every(user=>user.id===UID));
 assert.equal(refreshCalls,1);
});

test('Supabase 403 bad_jwt from an expired access token renews once',async()=>{
 let refreshed=0,authCalls=0;
 const responder=async(url,opt)=>{
  if(url.includes('grant_type=refresh_token')){
   refreshed++;
   return {ok:true,status:200,json:async()=>session('NEW')};
  }
  if(url.endsWith('/auth/v1/user')){
   authCalls++;
   return opt.headers.get('Authorization')==='Bearer NEW'
    ?{ok:true,status:200,json:async()=>({id:UID})}
    :{ok:false,status:403,headers:{get:()=> 'bad_jwt'}};
  }
  throw Error('Unexpected endpoint');
 };
 const x=isolatedBilling({persisted:session('OLD'),responder});
 const user=await x.api.currentUser();
 assert.equal(user.id,UID);
 assert.equal(refreshed,1);
 assert.equal(authCalls,2);
 assert.equal(JSON.parse(x.localStorage.getItem(KEY)).access_token,'NEW');
});
test('proactive token renewal avoids the 403 response entirely',async()=>{
 let authCalls=0,oldTokenPresented=false,refreshCalls=0;
 const expired={...session('OLD'),expires_at:Math.floor(Date.now()/1000)-60};
 const responder=async(url,opt)=>{
  if(url.includes('grant_type=refresh_token')){
   refreshCalls++;
   return {ok:true,status:200,json:async()=>({...session('NEW'),expires_at:Math.floor(Date.now()/1000)+3600})};
  }
  if(url.endsWith('/auth/v1/user')){
   authCalls++;
   oldTokenPresented=opt.headers.get('Authorization')==='Bearer OLD';
   return {ok:true,status:200,json:async()=>({id:UID})};
  }
  throw Error('Unexpected endpoint');
 };
 const x=isolatedBilling({persisted:expired,responder});
 const user=await x.api.currentUser();
 assert.equal(user.id,UID);
 assert.equal(authCalls,1);
 assert.equal(refreshCalls,1);
 assert.equal(oldTokenPresented,false);
});
test('a failed token renewal leaves the local identity/session intact for explicit sign-in',async()=>{
 const responder=async(url,opt)=>{
  if(url.includes('grant_type=refresh_token'))return {ok:false,status:400,json:async()=>({code:'refresh_token_not_found'})};
  return {ok:false,status:403};
 };
 const x=isolatedBilling({persisted:session('OLD'),responder});
 await assert.rejects(()=>x.api.currentUser(),/inicia sesión de nuevo/i);
 assert.equal(JSON.parse(x.localStorage.getItem(KEY)).user.id,UID);
 assert.equal(JSON.parse(x.sessionStorage.getItem(KEY)).user.id,UID);
});


test('single and bulk saves share the original edit snapshot without replacing pending history',()=>{
 const source=fs.readFileSync(path.join(root,'app1.js'),'utf8');
 const begin=source.indexOf('function mcQueueTrackedSave('),end=source.indexOf('function putStore(',begin);
 const uid='test-user',writes=[];let aborted=false;
 const journal=[];const ctx={MC_ACCOUNT_ID:uid,mcOutboxEntry:id=>({id,uid,rev:'next'}),mcJournalRecord:(_,x)=>journal.push(x)};
 require('node:vm').runInNewContext(source.slice(begin,end),ctx);
 const original={id:'c1',title:'Original'},later={id:'c1',title:'Later'};
 function run(before,prior){const a={result:before},b={result:prior};ctx.mcQueueTrackedSave({abort(){aborted=true}},{get:()=>a,put:v=>writes.push(v)},{get:()=>b,put:v=>writes.push(v)},later);a.onsuccess();b.onsuccess()}
 run(original,null);assert.equal(writes[1].preEditRecord.title,'Original');assert.equal(writes[1].desiredRecord.title,'Later');assert.equal(journal[0].before.title,'Original');assert.equal(journal[0].after.title,'Later');
 writes.length=0;run({id:'c1',title:'Intermediate'},{uid,preEditRecord:original});assert.equal(writes[1].preEditRecord.title,'Original');
 writes.length=0;run(original,{uid:'other'});assert.equal(aborted,true);assert.equal(writes.length,0);
 const bulk=source.slice(source.indexOf('async function bulkPut('),source.indexOf('function uuid('));assert.match(bulk,/mcQueueTrackedSave\(tx,st,outbox,row\)/);assert.ok(bulk.indexOf('rows.some')<bulk.indexOf('db.transaction'));
});

test('tracked local deletion preserves recoverable metadata and original ancestor atomically',()=>{
 const source=fs.readFileSync(path.join(root,'app1.js'),'utf8'),begin=source.indexOf('function mcQueueTrackedDelete('),end=source.indexOf('function delStore(',begin);
 const uid='test-user',writes=[];let aborted=false;
 const ctx={MC_ACCOUNT_ID:uid,mcOutboxEntry:id=>({id,uid,rev:'next'}),mcJournalRecord:()=>{}};require('node:vm').runInNewContext(source.slice(begin,end),ctx);
 const original={id:'c1',title:'Original'},edited={id:'c1',title:'Edited',coverKey:'keep'};
 function run(before,prior){const a={result:before},b={result:prior};ctx.mcQueueTrackedDelete({abort(){aborted=true}},{get:()=>a,delete:id=>writes.push(id)},{get:()=>b,put:v=>writes.push(v)},'c1');a.onsuccess();b.onsuccess()}
 run(edited,{uid,preEditRecord:original});assert.equal(writes[0],'c1');assert.equal(writes[1].deletedRecord.coverKey,'keep');assert.equal(writes[1].preEditRecord.title,'Original');
 writes.length=0;run(undefined,undefined);assert.equal(writes.length,0);
 run(edited,{uid:'other'});assert.equal(aborted,true);assert.equal(writes.length,0);
});


test('editing a linked comic preserves its master identity and resets proof only for a replacement cover',async()=>{

 const original={id:'personal-1',masterComicId:'11111111-1111-4111-8111-111111111111',masterSourceId:'static-86',issueNr:'86',coverKey:'old-key',coverSha256:'a'.repeat(64),coverSyncPending:true,coverSyncedAt:'old-ack',coverSourceUrl:'https://example.test/old.jpg'};
 for(const replacement of ['', 'https://example.test/new.jpg']){
  let saved;
  const ctx={saveComic:null,getStore:async()=>original,val:k=>k==='issueNr'?'86':k==='coverUrl'?replacement:'',cleanComic:r=>r,document:{getElementById:()=>null},allStore:async()=>[],putStore:async(_,r)=>{saved=r},window:{},toast:()=>{}};
  loadComicEditor(ctx);await ctx.saveComic(original.id,'stay');
  assert.equal(saved.masterComicId,original.masterComicId);assert.equal(saved.masterSourceId,original.masterSourceId);
  assert.equal(saved.coverKey,replacement?'':original.coverKey);assert.equal(saved.coverSha256,replacement?'':original.coverSha256);assert.equal(saved.coverSyncedAt,replacement?'':original.coverSyncedAt);assert.equal(saved.coverSyncPending,!replacement);
 }
});

test('individual universe and character save leaves unchanged historical and private cover fields byte-for-byte intact',async()=>{

 for(const cover of [{},{coverUrl:'https://example.test/linked.jpg'},{cover_url:'https://example.test/legacy.jpg'},{coverKey:'private-hash',coverSha256:'a'.repeat(64),coverSourceUrl:'https://example.test/source.jpg'}]){
  const original={id:'classification-1',issueNr:'42',universe:'Marvel',character:'Lobezno',...cover};
  let saved;const values={issueNr:'42',universe:'DC',character:'Batman',coverUrl:cover.coverUrl||cover.cover_url||''};
  const ctx={saveComic:null,getStore:async()=>original,val:k=>values[k]||'',cleanComic:r=>({...r,coverUrl:r.coverUrl||r.cover_url||''}),document:{getElementById:()=>({})},allStore:async()=>[],putStore:async(_,r)=>{saved=r},window:{},toast:()=>{}};
  loadComicEditor(ctx);await ctx.saveComic(original.id,'stay');
  assert.equal(saved.universe,'DC');assert.equal(saved.character,'Batman');
  assert.deepEqual(JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(saved).filter(([k])=>/^cover/i.test(k))))),cover);
 }
});

// Exercise the complete scanner and editor scripts regardless of their line breaks.
function loadComicEditor(ctx){
 ctx.window.addEventListener=()=>{};
 ctx.localStorage=storage({});
 ctx.editComic=async()=>{};
 ctx.document.querySelector=()=>null;
 vm.createContext(ctx);
 for(const name of ['app6.js','app8.js'])vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),ctx,{filename:name});
 assert.equal(typeof ctx.saveComic,'function');
}
test('scanned single volume keeps its code, credits and cover across repeated saves',async()=>{
 for(const downloadable of [false,true]){
  const isbn='9788415748571',url='https://example.test/scan.jpg';
  const draft={id:'scan-1',isbn,barcode:isbn,masterSourceId:'gcd_1171656',issueNr:'Único',publicationDate:'2013-02',writer:'Grant Morrison',coverUrl:url,status:'In Collection'};
  let saved;
  const ctx={saveComic:null,getStore:async()=>saved,val:k=>draft[k]||'',cleanComic:r=>r,document:{getElementById:()=>null},allStore:async()=>saved?[saved]:[],putStore:async(_,r)=>{saved=r},window:{},toast:()=>{},busy:()=>{},DBN:'test',console:{warn(){}},
   CoverVault:{attach:async(r,u,opts)=>{
    if(!downloadable)throw Error('Image link only');
    saved={...await opts.beforeSave(),coverUrl:'',coverKey:'private',coverSourceUrl:u};return saved;
   }}};
  loadComicEditor(ctx);
  const editor={};ctx.document.querySelector=()=>editor;ctx.draft=draft;
  vm.runInContext('mcScanDrafts.set(document.querySelector(".mc-comic-editor"),draft)',ctx);
  for(let i=0;i<2;i++){
   await ctx.saveComic(draft.id,'stay');
   assert.equal(saved.isbn,isbn);assert.equal(saved.barcode,isbn);
   assert.equal(saved.authors.writer,draft.writer);assert.equal(saved.masterSourceId,draft.masterSourceId);
   assert.equal(saved.publicationDate,draft.publicationDate);assert.equal(saved.status,draft.status);
   assert.equal(saved.coverSourceUrl,url);
   if(downloadable)assert.equal(saved.coverKey,'private');else assert.equal(saved.coverUrl,url);
  }
 }
});
test('Background checks read one timestamp, preserve pending work and always honour manual sync',async()=>{
 const database={},uid=UID;
 let n=0,stamp='2026-12-01T10:00:00Z',count=16776,queued=[],blocked=false;
 const c={db:database,DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,URL,URLSearchParams,console,
  MI_COMICOTECA_CLOUD:{url:'https://example.test',publishableKey:'public'},
  CommercialBilling:{currentUser:async()=>({id:uid})},MCAutoCoversV4:{},
  localStorage:storage({[KEY]:JSON.stringify(session())}),MCAutoSyncV4:{
   txRows:async()=>queued,syncNow:async()=>{n++;return {sent:{pending:0},received:{conflicts:[]}}}
  },
  fetch:async(url,opt)=>{
   if(url.includes('/auth/'))return {ok:true,json:async()=>({id:uid,app_metadata:{mc_sync_v4_enabled:true}})};
   const q=new URL(url).searchParams;
   assert.equal(q.get('user_id'),'eq.'+uid);assert.equal(q.get('select'),'updated_at');assert.equal(q.get('limit'),'1');
   assert.equal(opt.headers.Prefer,'count=exact');
   if(blocked)return {ok:false,status:402};
   return {ok:true,headers:{get:()=> '0-0/'+count},json:async()=>[{updated_at:stamp}]};
  }};
 const src=fs.readFileSync(path.join(root,'sync-auto-runtime-v4.js'),'utf8');
 vm.runInNewContext(src.replace('root.MCAutoSyncRuntimeV4=api;', 'root.tick=()=>work("both",true);root.manual=api.syncNow;'),c);
 await c.tick();await c.tick();assert.equal(n,1);
 stamp='2026-12-01T10:01:00Z';await c.tick();assert.equal(n,2);
 count--;await c.tick();assert.equal(n,3);
 queued=[{uid}];await c.tick();assert.equal(n,4);
 queued=[];await c.manual();assert.equal(n,5);
 blocked=true;await assert.rejects(c.tick(),/402/);assert.equal(n,5);
});
