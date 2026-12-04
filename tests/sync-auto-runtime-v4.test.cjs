'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function createSandbox(){
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/,'production writes must remain gated until real E2E');
 // Enable ONLY inside an isolated VM so scheduled jobs can be tested safely.
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const events=new Map(),documentEvents=new Map(),timers=new Map();
 let timerId=0;
 const uid='11111111-1111-4111-8111-111111111111';
 const doc={readyState:'loading',hidden:false,addEventListener:(name,fn)=>documentEvents.set(name,fn)};
 let release;
 const firstJob=new Promise(resolve=>{release=resolve});
 const calls=[];
 const win={
  document:doc,
  MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'test'},
  MCAutoCoversV4:{},
  MCAutoSyncV4:{
   syncNow:async()=>{calls.push('syncNow');await firstJob;return {sent:{pending:0,uploaded:1,conflicts:[]},received:{downloaded:0,conflicts:[]}}},
   uploadQueued:async()=>{calls.push('uploadQueued');return {pending:0,uploaded:1,conflicts:[]}},
   pull:async()=>{calls.push('pull');return {downloaded:0,conflicts:[]}}
  },
  addEventListener:(name,fn)=>events.set(name,fn),
  dispatchEvent:()=>{}
 };
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 function fireTimer(ms){const entry=[...timers.entries()].find(([id,t])=>t.ms===ms);
  if(!entry)throw Error('Timer not found '+ms);
  const [id,t]=entry;timers.delete(id);t.fn();
 }
 return {events,documentEvents,timers,calls,win,fireTimer,release};
}
test('a save while initial cloud sync is running schedules a later upload',async()=>{
 const sandbox=createSandbox();
 sandbox.documentEvents.get('DOMContentLoaded')();
 sandbox.fireTimer(100); // automatic open begins
 await Promise.resolve(); // async authorization must resolve before transport
 assert.deepEqual(sandbox.calls,['syncNow']);
 sandbox.events.get('mc-local-comic-saved')();
 sandbox.fireTimer(800); // save debounced during in-flight cloud read
 assert.deepEqual(sandbox.calls,['syncNow']);
 sandbox.release();
 for(let i=0;i<10;i++)await Promise.resolve();
 assert.deepEqual(sandbox.calls,['syncNow','uploadQueued']);
});
test('automatic V4 runtime does not send writes while production release gate is closed',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 assert.doesNotMatch(source,/localStorage\.getItem\(['"]release/i);
});

test('production release gate blocks sync on startup, save and network reconnection',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const events=new Map(),documentEvents=new Map(),timers=[];
 const calls=[];
 const uid='11111111-1111-4111-8111-111111111111';
 const win={
  document:{readyState:'loading',hidden:false,addEventListener:(name,fn)=>documentEvents.set(name,fn)},
  MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'test'},
  MCAutoCoversV4:{},
  MCAutoSyncV4:{
   syncNow:async()=>calls.push('syncNow'),
   uploadQueued:async()=>calls.push('uploadQueued'),
   pull:async()=>calls.push('pull')
  },
  addEventListener:(name,fn)=>events.set(name,fn),
  dispatchEvent:()=>{}
 };
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},
  clearTimeout:()=>{}};
 vm.runInNewContext(source,ctx,{filename:'sync-auto-runtime-v4.js'});
 documentEvents.get('DOMContentLoaded')?.();
 for(const name of ['mc-local-comic-saved','online','focus']){
  events.get(name)?.();
 }
 for(const timer of timers.slice(0,20))timer.fn();
 await Promise.resolve();
 await Promise.resolve();
 assert.deepEqual(calls,[],'disabled production gate must never call cloud sync');
 assert.equal(win.MCAutoSyncRuntimeV4?.enabled,false);
});

test('successful bulk batches reset upload backoff, and CAS conflicts do not loop',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const events=new Map(),documentEvents=new Map(),timers=new Map(),delays=[];
 let seq=0,uploads=0;
 const win={
  document:{readyState:'loading',hidden:false,addEventListener:(name,fn)=>documentEvents.set(name,fn)},
  MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'test'},
  MCAutoCoversV4:{},
  MCAutoSyncV4:{
   syncNow:async()=>({sent:{pending:0,uploaded:0,conflicts:[]},received:{downloaded:0,conflicts:[]}}),
   pull:async()=>({downloaded:0,conflicts:[]}),
   uploadQueued:async()=>{
    uploads++;
    if(uploads<=2)return {pending:100,uploaded:0,conflicts:[{reason:'HTTP 503'}]};
    if(uploads<=4)return {pending:100-(uploads-2)*40,uploaded:40,conflicts:[]};
    return {pending:1,uploaded:0,conflicts:[{reason:'CAS version conflict'}]};
   }
  },
  addEventListener:(name,fn)=>events.set(name,fn),dispatchEvent:()=>{}
 };
 const uid='11111111-1111-4111-8111-111111111111';
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});delays.push(ms);return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 documentEvents.get('DOMContentLoaded')();
 // The startup kick (100ms) is unrelated to this retry-only scenario.
 // Remove that isolated VM timer so it cannot masquerade as a retry timer.
 assert.equal([...timers.values()].filter(t=>t.ms===100).length,1);
 for(const [id,t] of timers)if(t.ms===100)timers.delete(id);
 await win.MCAutoSyncRuntimeV4.uploadQueued();
 for(const delay of [5000,10000,5000,5000]){
  assert.equal(timers.size,1,'a transient failure schedules exactly one retry');
  const entry=[...timers.entries()][0];
  assert.equal(entry[1].ms,delay);
  timers.delete(entry[0]);
  entry[1].fn();
  for(let i=0;i<12;i++)await Promise.resolve();
 }
 assert.equal(uploads,5);
 assert.equal(timers.size,0,'CAS conflicts must not trigger a busy retry loop');
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastConflicts,1);
});

test('account UID and private IndexedDB namespace must match before any cloud operation',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const other='22222222-2222-4222-8222-222222222222';
 for(const [account,dbName] of [
  [uid,'comicteca-user-'+other],
  [uid,'comicteca-guest-v1'],
  ['not-a-uid','comicteca-user-not-a-uid']
 ]){
  const calls=[];
  const win={MCAutoCoversV4:{},MCAutoSyncV4:{
   syncNow:async()=>{calls.push('syncNow')},
   pull:async()=>{calls.push('pull')},
   uploadQueued:async()=>{calls.push('uploadQueued')}
  },dispatchEvent:()=>{}};
  const ctx={window:win,db:{},DBN:dbName,MC_ACCOUNT_ID:account,MC_IMPORT_TEST:false,
   CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
   console,Promise,Date,setTimeout,clearTimeout};
  vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
  await assert.rejects(win.MCAutoSyncRuntimeV4.syncNow(),/Cuenta y almacén privado no coinciden/);
  await assert.rejects(win.MCAutoSyncRuntimeV4.uploadQueued(),/Cuenta y almacén privado no coinciden/);
  assert.deepEqual(calls,[],'mismatched UID must never reach cloud transport');
 }
});

test('rejected HTTP 503 transport retries, then succeeds without dropping the outbox',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,attempts=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  uploadQueued:async()=>{attempts++;if(attempts===1)throw Error('HTTP 503');return {pending:0,uploaded:1,conflicts:[]}},
  syncNow:async()=>({sent:{pending:0,conflicts:[]},received:{downloaded:0}}),
  pull:async()=>({downloaded:0})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await assert.rejects(win.MCAutoSyncRuntimeV4.uploadQueued(),/HTTP 503/);
 assert.equal(timers.size,1);
 const [id,timer]=[...timers.entries()][0];
 assert.equal(timer.ms,5000);
 timers.delete(id);timer.fn();
 for(let i=0;i<16;i++)await Promise.resolve();
 assert.equal(attempts,2);
 assert.equal(timers.size,0);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().pending,0);
});

test('successful manual retry cancels obsolete scheduled HTTP retry',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,attempts=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  uploadQueued:async()=>{
   attempts++;
   return attempts===1
    ? {pending:1,uploaded:0,conflicts:[{reason:'HTTP 503'}]}
    : {pending:0,uploaded:1,conflicts:[]};
  },
  syncNow:async()=>({sent:{pending:0,uploaded:1,conflicts:[]},received:{downloaded:0,conflicts:[]}}),
  pull:async()=>({downloaded:0,conflicts:[]})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,
  setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await win.MCAutoSyncRuntimeV4.uploadQueued();
 assert.equal(timers.size,1);
 assert.equal([...timers.values()][0].ms,5000);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().scheduled,true);
 await win.MCAutoSyncRuntimeV4.uploadQueued();
 assert.equal(attempts,2);
 assert.equal(timers.size,0,'successful retry must cancel old scheduled timer');
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().scheduled,false);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().pending,0);
});


test('failed initial cloud pull retries full reconciliation, never push-only',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,syncAttempts=0,pushAttempts=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  syncNow:async()=>{syncAttempts++;if(syncAttempts===1)throw Error('HTTP 503');return {sent:{pending:0,uploaded:0,conflicts:[]},received:{downloaded:1,conflicts:[]}}},
  uploadQueued:async()=>{pushAttempts++;return {pending:0,uploaded:0,conflicts:[]}},
  pull:async()=>({downloaded:1,conflicts:[]})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await assert.rejects(win.MCAutoSyncRuntimeV4.syncNow(),/HTTP 503/);
 assert.equal(timers.size,1);
 const [id,t]=[...timers.entries()][0];
 assert.equal(t.ms,5000);
 timers.delete(id);t.fn();
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(syncAttempts,2,'full reconciliation must retry after transient failure');
 assert.equal(pushAttempts,0,'retry must not silently become push-only');
 assert.equal(timers.size,0);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastDownloads,1);
});

test('pending HTTP error during full reconciliation retries both pull and push',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,syncAttempts=0,pushAttempts=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  syncNow:async()=>{syncAttempts++;return syncAttempts===1
   ? {sent:{pending:1,uploaded:0,conflicts:[{reason:'HTTP 503'}]},received:{downloaded:0,conflicts:[]}}
   : {sent:{pending:0,uploaded:1,conflicts:[]},received:{downloaded:1,conflicts:[]}};},
  uploadQueued:async()=>{pushAttempts++;return {pending:0,conflicts:[]}},
  pull:async()=>({downloaded:0})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await win.MCAutoSyncRuntimeV4.syncNow();
 assert.equal(timers.size,1);
 const [id,t]=[...timers.entries()][0];assert.equal(t.ms,5000);
 timers.delete(id);t.fn();
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(syncAttempts,2,'retry must repeat full reconciliation');
 assert.equal(pushAttempts,0,'retry must not skip pull');
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().pending,0);
});

test('a new local save replaces an obsolete retry and keeps scheduled status accurate',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const events=new Map(),timers=new Map();let seq=0,uploads=0;
 const win={document:{readyState:'loading',addEventListener:(name,fn)=>events.set(name,fn)},
  MCAutoCoversV4:{},MCAutoSyncV4:{
   uploadQueued:async()=>{uploads++;return {pending:1,conflicts:[{reason:'HTTP 503'}]}},
   syncNow:async()=>({sent:{pending:0,conflicts:[]},received:{downloaded:0}}),
   pull:async()=>({downloaded:0})
  },addEventListener:(name,fn)=>events.set(name,fn),dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 // Runtime listeners are installed at DOMContentLoaded; isolate the startup kick timer.
 events.get('DOMContentLoaded')();
 timers.clear();
 await win.MCAutoSyncRuntimeV4.uploadQueued();
 assert.equal([...timers.values()][0].ms,5000);
 events.get('mc-local-comic-saved')();
 assert.equal(timers.size,1);
 assert.equal([...timers.values()][0].ms,800);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().scheduled,true);
 const [id,t]=[...timers.entries()][0];timers.delete(id);t.fn();
 for(let i=0;i<16;i++)await Promise.resolve();
 assert.equal(uploads,2);
 assert.equal([...timers.values()][0].ms,10000);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().scheduled,true);
});

test('save during failed full reconciliation preserves pull on retry',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const events=new Map(),timers=new Map();let seq=0,syncs=0,pushes=0;
 const win={document:{readyState:'loading',addEventListener:(n,fn)=>events.set(n,fn)},
  MCAutoCoversV4:{},MCAutoSyncV4:{
   syncNow:async()=>{syncs++;if(syncs===1)throw Error('HTTP 503');return {sent:{pending:0,conflicts:[]},received:{downloaded:1,conflicts:[]}}},
   uploadQueued:async()=>{pushes++;return {pending:0,conflicts:[]}},
   pull:async()=>({downloaded:0})
  },addEventListener:(n,fn)=>events.set(n,fn),dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 events.get('DOMContentLoaded')();
 timers.clear(); // ignore automatic startup timer for this isolated scenario
 await assert.rejects(win.MCAutoSyncRuntimeV4.syncNow(),/HTTP 503/);
 assert.equal([...timers.values()][0].ms,5000);
 events.get('mc-local-comic-saved')();
 assert.equal(timers.size,1);
 const [id,t]=[...timers.entries()][0];
 assert.equal(t.ms,800);
 timers.delete(id);t.fn();
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(syncs,2,'save must retain full reconciliation');
 assert.equal(pushes,0,'must not degrade to push-only');
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastDownloads,1);
});


test('successful push ACK does not cancel a scheduled failed full pull retry',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,full=0,push=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  syncNow:async()=>{full++;if(full===1)throw Error('HTTP 503');return {sent:{pending:0,conflicts:[]},received:{downloaded:1,conflicts:[]}};},
  uploadQueued:async()=>{push++;return {pending:0,uploaded:1,conflicts:[]};},
  pull:async()=>({downloaded:0})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await assert.rejects(win.MCAutoSyncRuntimeV4.syncNow(),/HTTP 503/);
 assert.equal(timers.size,1);
 assert.equal([...timers.values()][0].ms,5000);
 await win.MCAutoSyncRuntimeV4.uploadQueued();
 assert.equal(push,1);
 assert.equal(timers.size,1,'push ACK must preserve failed full reconciliation retry');
 const [id,t]=[...timers.entries()][0];timers.delete(id);t.fn();
 for(let i=0;i<16;i++)await Promise.resolve();
 assert.equal(full,2,'remote changes must still be recovered');
 assert.equal(timers.size,0);
});

test('pending outbox without ACK backs off instead of polling every 1.5 seconds',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,attempts=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  uploadQueued:async()=>{attempts++;return {pending:1,uploaded:0,conflicts:[]}},
  syncNow:async()=>({sent:{pending:0,conflicts:[]},received:{downloaded:0}}),
  pull:async()=>({downloaded:0})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await win.MCAutoSyncRuntimeV4.uploadQueued();
 for(const delay of [5000,10000,20000]){
  assert.equal(timers.size,1);
  const [id,t]=[...timers.entries()][0];
  assert.equal(t.ms,delay);
  timers.delete(id);t.fn();
  for(let i=0;i<16;i++)await Promise.resolve();
 }
 assert.equal(attempts,4);
 assert.equal([...timers.values()][0].ms,40000);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().pending,1);
});

test('HTTP 408 and 425 are classified as transient without enabling release',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 assert.equal((source.match(/HTTP 408/g)||[]).length,2);
 assert.equal((source.match(/HTTP 425/g)||[]).length,2);
 assert.match(source,/if\(!canProgress\)return/);
 assert.match(source,/sent\.unattempted>0\|\|Number\(sent\.retryablePending\)>0/);
 assert.match(source,/: !errors\.length\|\|retryable/);
});

test('HTTP 408 and 425 transport rejections retry safely; CAS 409 does not',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 for(const status of [408,425,409]){
  const timers=new Map();let seq=0,attempts=0;
  const win={MCAutoCoversV4:{},MCAutoSyncV4:{
   uploadQueued:async()=>{attempts++;throw Error('HTTP '+status)},
   syncNow:async()=>({sent:{pending:0,conflicts:[]},received:{downloaded:0}}),
   pull:async()=>({downloaded:0})
  },dispatchEvent:()=>{}};
  const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
   CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
   console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},
   clearTimeout:id=>timers.delete(id)};
  vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
  await assert.rejects(win.MCAutoSyncRuntimeV4.uploadQueued(),new RegExp('HTTP '+status));
  assert.equal(attempts,1);
  assert.equal(timers.size,status===409?0:1,'only transient transport errors schedule retries');
  if(status!==409)assert.equal([...timers.values()][0].ms,5000);
 }
});

test('Safari Load failed is retryable without enabling the production gate',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let next=0,attempts=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  uploadQueued:async()=>{attempts++;if(attempts===1)throw Error('Load failed');return {pending:0,uploaded:1,conflicts:[]}},
  syncNow:async()=>({sent:{pending:0,conflicts:[]},received:{downloaded:0}}),
  pull:async()=>({downloaded:0})
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++next;timers.set(id,{fn,ms});return id},
  clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 await assert.rejects(win.MCAutoSyncRuntimeV4.uploadQueued(),/Load failed/);
 assert.equal(timers.size,1);
 const [id,retry]=[...timers.entries()][0];
 assert.equal(retry.ms,5000);
 timers.delete(id);retry.fn();
 for(let i=0;i<16;i++)await Promise.resolve();
 assert.equal(attempts,2);
 assert.equal(timers.size,0);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().pending,0);
});


test('in-flight V4 reconciliation rejects a switched account rather than reusing its job',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const other='22222222-2222-4222-8222-222222222222';
 let release;const held=new Promise(resolve=>{release=resolve});
 let calls=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  syncNow:async()=>{calls++;await held;return {sent:{pending:0,conflicts:[]},received:{downloaded:0,conflicts:[]}}},
  uploadQueued:async()=>{calls++},pull:async()=>{calls++}
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 const initial=win.MCAutoSyncRuntimeV4.syncNow();
 await Promise.resolve();
 ctx.MC_ACCOUNT_ID=other;ctx.DBN='comicteca-user-'+other;
 await assert.rejects(win.MCAutoSyncRuntimeV4.uploadQueued(),/Cambio de cuenta durante sincronización/);
 assert.equal(calls,1,'no cross-account transport request');
 release();await assert.rejects(initial,/Cambio de cuenta durante sincronización; resultado descartado/);
});

test('an in-flight result from a previous UID cannot update the new account status',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const first='11111111-1111-4111-8111-111111111111';
 const second='22222222-2222-4222-8222-222222222222';
 let finish;
 const pending=new Promise(resolve=>{finish=resolve});
 const emitted=[];
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{
  syncNow:async()=>pending,
  pull:async()=>({downloaded:0}),
  uploadQueued:async()=>({pending:0,uploaded:0,conflicts:[]})
 },dispatchEvent:event=>emitted.push(event)};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+first,MC_ACCOUNT_ID:first,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 const job=win.MCAutoSyncRuntimeV4.syncNow();
 await Promise.resolve();
 ctx.MC_ACCOUNT_ID=second;
 ctx.DBN='comicteca-user-'+second;
 ctx.db={};
 finish({sent:{pending:0,uploaded:1,conflicts:[]},received:{downloaded:5,conflicts:[]}});
 await assert.rejects(job,/Cambio de cuenta durante sincronización; resultado descartado/);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastSuccessful,null);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastDownloads,0);
 assert.equal(emitted.filter(e=>e.type==='mc-catalog-cloud-merged').length,0);
});


test('late network failure from previous UID cannot schedule retry or publish error for new account',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 assert.match(source,/const RELEASE_APPROVED=false/);
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const other='22222222-2222-4222-8222-222222222222';
 let rejectOld;const pending=new Promise((_,reject)=>{rejectOld=reject});
 const timers=[];const dbA={};const dbB={};
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{uploadQueued:()=>pending},dispatchEvent:()=>{}};
 const ctx={window:win,db:dbA,DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,
  CustomEvent:class CustomEvent{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout:(fn,ms)=>{timers.push(ms);return timers.length},clearTimeout:()=>{}};
 vm.runInNewContext(enabled,ctx,{filename:'sync-auto-runtime-v4.js'});
 const oldJob=win.MCAutoSyncRuntimeV4.uploadQueued();
 await Promise.resolve(); // allow the old account transport to start before switching
 ctx.MC_ACCOUNT_ID=other;ctx.DBN='comicteca-user-'+other;ctx.db=dbB;
 rejectOld(Error('HTTP 503'));
 await assert.rejects(oldJob,/HTTP 503/);
 assert.equal(timers.length,0,'old UID must not schedule retries for the new account');
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastError,null,'old UID error must not leak into new account status');
});

test('a completed old-account request cannot replay a queued save under a new UID',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const other='22222222-2222-4222-8222-222222222222';
 let finish;const wait=new Promise(resolve=>finish=resolve);
 const calls=[],events=new Map(),statuses=[];
 const firstDb={};
 const win={document:{readyState:'loading',hidden:false,addEventListener:()=>{}},
  MCAutoCoversV4:{},MCAutoSyncV4:{
   syncNow:async()=>{calls.push('initial');await wait;return {sent:{pending:0,conflicts:[]},received:{downloaded:0,conflicts:[]}}},
   uploadQueued:async()=>{calls.push('upload');return {pending:0,conflicts:[]}},
   pull:async()=>({downloaded:0})
  },addEventListener:(name,fn)=>events.set(name,fn),
  dispatchEvent:event=>statuses.push(event.type)};
 const ctx={window:win,db:firstDb,DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,
  MC_IMPORT_TEST:false,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}},
  console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(enabled,ctx);
 const request=win.MCAutoSyncRuntimeV4.syncNow();
 const queued=win.MCAutoSyncRuntimeV4.uploadQueued();
 await Promise.resolve(); // ensure the old-account request really started
 ctx.MC_ACCOUNT_ID=other;ctx.DBN='comicteca-user-'+other;ctx.db={};
 const prior=statuses.length;
 finish();
 await assert.rejects(request,/Cambio de cuenta/);
 await assert.rejects(queued,/Cambio de cuenta/);
 for(let i=0;i<12;i++)await Promise.resolve();
 assert.deepEqual(calls,['initial'],'old-account queued save must not reach the new private account');
 assert.equal(statuses.length,prior,'old-account completion must not publish status to new account');
});

test('runtime advances past permanent conflicts without looping afterward',async()=>{
 const sandbox=createSandbox();
 let runs=0;
 sandbox.win.MCAutoSyncV4.uploadQueued=async()=>++runs===1
  ? {pending:41,unattempted:1,retryablePending:0,conflicts:[{reason:'CAS version conflict'}]}
  : {pending:40,unattempted:0,retryablePending:0,uploaded:1,conflicts:[{reason:'CAS version conflict'}]};
 await sandbox.win.MCAutoSyncRuntimeV4.uploadQueued();
 assert.equal(sandbox.timers.size,1);
 sandbox.fireTimer(5000);
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(runs,2);
 assert.equal(sandbox.timers.size,0);
});

test('account switch during asynchronous authorization cannot start transport',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 let calls=0;const win={MCAutoCoversV4:{},MCAutoSyncV4:{syncNow:async()=>{calls++}},dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(enabled,ctx);
 const job=win.MCAutoSyncRuntimeV4.syncNow();
 ctx.MC_ACCOUNT_ID=other;ctx.DBN='comicteca-user-'+other;ctx.db={};
 await assert.rejects(job,/Cambio de cuenta/);
 assert.equal(calls,0);
});


test('retry remote changes and private covers even when the upload queue is empty',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const enabled=source.replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map();let seq=0,full=0,push=0;
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{syncNow:async()=>{full++;return {sent:{pending:0,conflicts:[]},received:full===1?{downloaded:0,retryablePending:1,conflicts:[{reason:'portada-no-recuperada: HTTP 503'}]}:{downloaded:1,retryablePending:0,conflicts:[]}}},uploadQueued:async()=>{push++;return {pending:0,conflicts:[]}}},dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}},console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(enabled,ctx);await win.MCAutoSyncRuntimeV4.syncNow();
 assert.equal(timers.size,1);const [id,t]=[...timers.entries()][0];assert.equal(t.ms,5000);timers.delete(id);t.fn();
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.equal(full,2);assert.equal(push,0);assert.equal(timers.size,0);assert.equal(win.MCAutoSyncRuntimeV4.getStatus().lastDownloads,1);
});


test('pilot authorization transient outage retries without starting an unauthorized transport',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const uid='f7847aa2-1243-4d04-87a8-18b41e2a1aa6';
 const timers=new Map();let seq=0,auth=0,uploads=0;
 const win={MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'pk'},CommercialBilling:{currentUser:async()=>({id:uid})},localStorage:{getItem:()=>JSON.stringify({user:{id:uid},access_token:'token'})},MCAutoCoversV4:{},MCAutoSyncV4:{uploadQueued:async()=>{uploads++;return {pending:0,conflicts:[]}}},dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,fetch:async()=>{auth++;return auth===1?{ok:false,status:503}:{ok:true,json:async()=>({id:uid,app_metadata:{mc_sync_v4_pilot:true}})}},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}},console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,ctx);const api=win.MCAutoSyncRuntimeV4;
 await assert.rejects(api.uploadQueued(),/HTTP 503/);assert.equal(uploads,0);assert.equal(api.enabled,false);assert.equal(timers.size,1);
 const [id,t]=[...timers.entries()][0];timers.delete(id);t.fn();for(let i=0;i<30;i++)await Promise.resolve();
 assert.equal(auth,2);assert.equal(uploads,1);assert.equal(api.enabled,true);assert.equal(timers.size,0);
});


test('a scheduled retry cannot start a transport against another private account',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8').replace('const RELEASE_APPROVED=false','const RELEASE_APPROVED=true');
 const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 const timers=new Map();let seq=0;const calls=[];
 const win={MCAutoCoversV4:{},MCAutoSyncV4:{uploadQueued:async o=>{calls.push(o.uid);return {pending:1,conflicts:[{reason:'HTTP 503'}]}}},dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}},console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,ctx);await win.MCAutoSyncRuntimeV4.uploadQueued();
 assert.equal(timers.size,1);const [id,t]=[...timers.entries()][0];timers.delete(id);
 ctx.MC_ACCOUNT_ID=other;ctx.DBN='comicteca-user-'+other;ctx.db={};t.fn();
 for(let i=0;i<20;i++)await Promise.resolve();
 assert.deepEqual(calls,[uid]);assert.equal(timers.size,0);
 assert.equal(win.MCAutoSyncRuntimeV4.getStatus().scheduled,false);
});


test('rollout is authorized per verified account and quarantines unproven legacy edits',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 let verified={id:uid,app_metadata:{}},calls=[];
 const win={MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'pk'},CommercialBilling:{currentUser:async()=>({id:uid})},localStorage:{getItem:()=>JSON.stringify({user:{id:uid},access_token:'token'})},MCAutoCoversV4:{},MCAutoSyncV4:{uploadQueued:async o=>{calls.push(o);return {pending:0,conflicts:[]}}},dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,fetch:async()=>({ok:true,json:async()=>verified}),console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(source,ctx);const api=win.MCAutoSyncRuntimeV4;
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,0);
 verified={id:other,app_metadata:{mc_sync_v4_enabled:true}};
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,0);
 verified={id:uid,user_metadata:{mc_sync_v4_enabled:true}};
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,0);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:true}};
 await api.uploadQueued();assert.equal(calls.length,1);assert.equal(calls[0].uid,uid);assert.equal(calls[0].requireVerifiedIntent,true);
 verified={id:uid,app_metadata:{}};
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,1);
});

test('late account readiness and temporary guest state cannot stop authorized periodic reconciliation',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const uid='11111111-1111-4111-8111-111111111111';
 const timers=new Map(),events=new Map();let seq=0,auth=0,allowed=true;
 const calls=[];
 const win={document:{readyState:'loading',hidden:false,addEventListener:(n,fn)=>events.set(n,fn)},
  MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'pk'},
  CommercialBilling:{currentUser:async()=>({id:uid})},
  localStorage:{getItem:()=>JSON.stringify({user:{id:uid},access_token:'token'})},
  MCAutoCoversV4:{},MCAutoSyncV4:{syncNow:async o=>{calls.push(o.uid);return {sent:{pending:0,conflicts:[]},received:{downloaded:0,conflicts:[]}}}},
  addEventListener:(n,fn)=>events.set(n,fn),dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-guest-v1',MC_ACCOUNT_ID:'guest',MC_IMPORT_TEST:false,
  fetch:async()=>{auth++;return {ok:true,json:async()=>({id:uid,app_metadata:{mc_sync_v4_enabled:allowed}})}},
  console,Promise,Date,setTimeout:(fn,ms)=>{const id=++seq;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(source,ctx);events.get('DOMContentLoaded')();
 async function tick(ms){const entry=[...timers.entries()].find(([,t])=>t.ms===ms);assert.ok(entry,'timer '+ms);timers.delete(entry[0]);entry[1].fn();for(let i=0;i<30;i++)await Promise.resolve();}
 await tick(100);await tick(20000);assert.equal(auth,0);assert.deepEqual(calls,[]);
 ctx.MC_ACCOUNT_ID=uid;ctx.DBN='comicteca-user-'+uid;ctx.db={};
 await tick(20000);assert.equal(auth,1);assert.deepEqual(calls,[uid]);
 ctx.MC_ACCOUNT_ID='guest';ctx.DBN='comicteca-guest-v1';ctx.db={};
 await tick(20000);assert.equal(auth,1);
 ctx.MC_ACCOUNT_ID=uid;ctx.DBN='comicteca-user-'+uid;ctx.db={};allowed=false;
 await tick(20000);assert.equal(auth,2);assert.deepEqual(calls,[uid],'revoked account cannot transport');
 allowed=true;win.MC_CATALOG_PROTECTION_PENDING=true;
 await tick(20000);assert.equal(auth,2);
 win.MC_CATALOG_PROTECTION_PENDING=false;
 await tick(20000);assert.equal(auth,3);assert.deepEqual(calls,[uid,uid]);
 assert.equal([...timers.values()].filter(t=>t.ms===20000).length,1);
});

test('runtime only passes tombstone capability after fresh account-scoped server authorization',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 let verified={id:uid,app_metadata:{mc_sync_v4_enabled:true}},flags=[];
 const win={MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'pk'},CommercialBilling:{currentUser:async()=>({id:uid})},localStorage:{getItem:()=>JSON.stringify({user:{id:uid},access_token:'token'})},MCAutoCoversV4:{},MCAutoSyncV4:{
  uploadQueued:async o=>{flags.push(o.enableTombstones);return {pending:0,conflicts:[]}},
  pull:async o=>{flags.push(o.enableTombstones);return {downloaded:0,conflicts:[]}},
  syncNow:async o=>{flags.push(o.enableTombstones);return {sent:{pending:0,conflicts:[]},received:{downloaded:0,conflicts:[]}}}
 },dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,fetch:async()=>({ok:true,json:async()=>verified}),console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(source,ctx);const api=win.MCAutoSyncRuntimeV4;
 await api.uploadQueued();assert.deepEqual(flags,[false]);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:true},user_metadata:{mc_sync_v4_tombstone_pilot_v2:true}};
 await api.pull();assert.deepEqual(flags,[false,false]);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:true,mc_sync_v4_tombstone_pilot_v2:true,mc_sync_v4_tombstones_since:'2026-12-02T10:00:00Z'}};
 await api.syncNow();assert.deepEqual(flags,[false,false,true]);
 verified={id:other,app_metadata:{mc_sync_v4_enabled:true,mc_sync_v4_tombstone_pilot_v2:true}};
 assert.equal((await api.uploadQueued()).paused,true);assert.deepEqual(flags,[false,false,true]);
 verified={id:uid,app_metadata:{mc_sync_v4_tombstone_pilot_v2:true}};
 assert.equal((await api.uploadQueued()).paused,true);assert.deepEqual(flags,[false,false,true]);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:true,mc_sync_v4_tombstone_pilot_v2:true}};
 await api.uploadQueued();assert.deepEqual(flags,[false,false,true,false]);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:true,mc_sync_v4_tombstone_pilot_v2:true,mc_sync_v4_tombstones_since:'invalid'}};
 await api.uploadQueued();assert.deepEqual(flags,[false,false,true,false,false]);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:true,mc_sync_v4_tombstones:true,mc_sync_v4_tombstones_since:'2026-12-02T10:00:00Z'}};
 await api.uploadQueued();assert.deepEqual(flags,[false,false,true,false,false,false]); // old cached-client flag must never be granted
});

test('new eligible members enroll automatically using only their fresh protected profile',async()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../sync-auto-runtime-v4.js'),'utf8');
 const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 let verified={id:uid,app_metadata:{}},rows=[{id:uid,role:'user',membership_active:false,membership_valid_until:null}],calls=[],profiles=0;
 const win={MI_COMICOTECA_CLOUD:{url:'https://example.supabase.co',publishableKey:'pk'},CommercialBilling:{currentUser:async()=>({id:uid})},localStorage:{getItem:()=>JSON.stringify({user:{id:uid},access_token:'token'})},MCAutoCoversV4:{},MCAutoSyncV4:{uploadQueued:async o=>{calls.push(o);return {pending:0,conflicts:[]}}},dispatchEvent:()=>{}};
 const ctx={window:win,db:{},DBN:'comicteca-user-'+uid,MC_ACCOUNT_ID:uid,MC_IMPORT_TEST:false,fetch:async(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer token');
  if(url.endsWith('/auth/v1/user'))return {ok:true,json:async()=>verified};
  profiles++;assert.ok(url.includes('profiles?id=eq.'+uid));
  return {ok:true,json:async()=>rows};
 },console,Promise,Date,setTimeout,clearTimeout};
 vm.runInNewContext(source,ctx);const api=win.MCAutoSyncRuntimeV4;
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,0);
 rows=[{id:other,role:'admin',membership_active:true,membership_valid_until:null}];
 assert.equal((await api.uploadQueued()).paused,true);
 rows=[{id:uid,role:'user',membership_active:true,membership_valid_until:'2000-01-01T00:00:00Z'}];
 assert.equal((await api.uploadQueued()).paused,true);
 rows=[{id:uid,role:'user',membership_active:true,membership_valid_until:'not-a-date'}];
 assert.equal((await api.uploadQueued()).paused,true);
 rows=[{id:uid,role:'user',membership_active:true,membership_valid_until:null}];
 await api.uploadQueued();assert.equal(calls.length,1);assert.equal(calls[0].requireVerifiedIntent,true);assert.equal(calls[0].enableTombstones,true);assert.equal(calls[0].tombstoneNotBefore,'2026-12-02T18:37:02.568Z');
 verified={id:uid,app_metadata:{mc_sync_v4_disabled:true}};const count=profiles;
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(profiles,count);
 verified={id:uid,app_metadata:{mc_sync_v4_enabled:false}};
 assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,1);
 verified={id:uid,app_metadata:{mc_sync_v4_tombstone_pilot_v2:false}};
 await api.uploadQueued();assert.equal(calls.length,2);assert.equal(calls[1].enableTombstones,false);
 rows=[];assert.equal((await api.uploadQueued()).paused,true);assert.equal(calls.length,2);
});
