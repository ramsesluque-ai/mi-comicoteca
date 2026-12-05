'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../sync-v3-core.js');
const engine=require('../sync-auto-v4.js');
const A={id:'c_1',publisher:'ECC',catalogHeader:'Batgirl',issueNr:1,coverKey:''};
const remote=(record,version='2026-11-20T11:00:00.000Z')=>({record,version});
const baseline={record:A,version:'2026-11-20T10:00:00.000Z'};
test('new mobile save queues a conditional insert, not a blind cloud overwrite',()=>{
 const decision=engine.decidePush({local:A,remote:null,baseline:null});
 assert.equal(decision.action,'insert');
 assert.equal(decision.expectedVersion,null);
});
test('a remote-only comic downloads to another device',()=>{
 assert.equal(engine.decidePull({local:null,remote:remote(A),pending:false}).action,'download');
});
test('same comic can establish baseline without extra writes',()=>{
 assert.equal(engine.decidePull({local:A,remote:remote({...A}),baseline:null,pending:false}).action,'ack');
 assert.equal(engine.decidePush({local:A,remote:remote({...A}),baseline:null}).action,'ack');
});
test('a pending offline edit cannot be replaced by a remote response',()=>{
 const d=engine.decidePull({local:{...A,publisher:'Local'},remote:remote(A),baseline,pending:true});
 assert.equal(d.action,'defer');
});
test('local edit only is a conditional update with remote version',()=>{
 const d=engine.decidePush({local:{...A,notes:'Purchased'},remote:remote(A),baseline});
 assert.equal(d.action,'update');
 assert.equal(d.expectedVersion,'2026-11-20T11:00:00.000Z');
});
test('remote edit only is downloaded, not overwritten',()=>{
 const d=engine.decidePull({local:A,remote:remote({...A,notes:'New device'}),baseline,pending:false});
 assert.equal(d.action,'download');
});
test('concurrent edits without acknowledged baseline fail closed',()=>{
 const d=engine.decidePush({local:{...A,notes:'Mobile'},remote:remote({...A,notes:'PC'}),baseline});
 assert.equal(d.action,'conflict');
 const first=engine.decidePush({local:{...A,notes:'Mobile'},remote:remote(A),baseline:null});
 assert.equal(first.action,'conflict');
});
test('remote tombstones and missing cloud rows never imply local deletion',()=>{
 assert.equal(engine.decidePull({local:A,remote:{...remote(A),deleted:true},baseline,pending:false}).action,'conflict');
 assert.equal(engine.decidePush({local:A,remote:null,baseline}).action,'conflict');
});
test('multiple account identities must never be treated as one',async()=>{
 const uid='11111111-1111-4111-8111-111111111111';
 const other='22222222-2222-4222-8222-222222222222';
 const cfg={url:'https://example.supabase.co',publishableKey:'pk'};
 const session={user:{id:uid},access_token:'token'};
 const unauthorized=async()=>({ok:true,status:200,json:async()=>({id:other})});
 await assert.rejects(core.verifySession({session,cfg,fetcher:unauthorized}),/differs/);
});

// A deletion is recorded in the durable outbox, but must never be translated
// into an insert/update until the server-side CAS tombstone contract is proven.
test('pending local deletion fails closed instead of restoring or uploading a comic',()=>{
 const gone=engine.decidePush({local:null,remote:remote(A),baseline});
 assert.equal(gone.action,'conflict');
 assert.equal(gone.reason,'ficha-local-desaparecida');
 const marked=engine.decidePush({local:{...A,deleted:true},remote:remote(A),baseline});
 assert.equal(marked.action,'conflict');
 assert.equal(marked.reason,'baja-sin-tombstone-validada');
 const pulled=engine.decidePull({local:null,remote:remote(A),baseline,pending:true});
 assert.equal(pulled.action,'defer');
});

test('durable delete intent cannot be ACKed even if a comic still exists locally',()=>{
 const entry={id:A.id,uid:'test',rev:'1',op:'delete'};
 for(const local of [A,null,{...A,notes:'stale'}]){
  for(const cloud of [remote(A),null]){
   const d=engine.decideQueuedPush({entry,local,remote:cloud,baseline});
   assert.equal(d.action,'conflict');
   assert.equal(d.reason,'baja-pendiente-de-tombstone-CAS');
  }
 }
});
test('legacy save outbox entries without op still synchronize normally',()=>{
 const d=engine.decideQueuedPush({entry:{id:A.id,rev:'2'},local:A,remote:null,baseline:null});
 assert.equal(d.action,'insert');
 const invalid=engine.decideQueuedPush({entry:{id:A.id,op:'unknown'},local:A,remote:null,baseline:null});
 assert.equal(invalid.action,'conflict');
});

test('an in-flight sync cannot be reused by a second IndexedDB instance with the same UID',async()=>{
 const uid='11111111-1111-4111-8111-111111111111';
 const previousCore=global.MCSyncV3Core,previousStorage=global.localStorage;
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 const database=()=>({objectStoreNames:{contains:()=>true}});
 const firstDb=database(),secondDb=database();
 try{
  global.localStorage={getItem:()=>JSON.stringify({user:{id:uid},access_token:'test'})};
  global.MCSyncV3Core={verifySession:()=>gate};
  const first=engine.syncNow({uid,database:firstDb,dbName:'comicteca-user-'+uid,cfg:{}});
  await assert.rejects(engine.syncNow({uid,database:secondDb,dbName:'comicteca-user-'+uid,cfg:{}}),
   /Cambio de cuenta o base local/);
  release();
  await assert.rejects(first);
 }finally{
  release();
  global.MCSyncV3Core=previousCore;
  global.localStorage=previousStorage;
 }
});

test('first edit of a legacy cache can update only against an exact pre-edit cloud match',()=>{
 const entry={id:A.id,uid:'test',op:'save',rev:'new',preEditRecord:A};
 const changed={...A,notes:'Mobile edit'};
 const match=engine.decideQueuedPush({entry,local:changed,remote:remote({...A}),baseline:null});
 assert.equal(match.action,'update');assert.equal(match.expectedVersion,'2026-11-20T11:00:00.000Z');
 assert.equal(engine.decideQueuedPush({entry,local:changed,remote:remote({...A,notes:'Concurrent edit'}),baseline:null}).action,'conflict');
 assert.equal(engine.decideQueuedPush({entry,local:changed,remote:null,baseline:null}).action,'conflict');
 assert.equal(engine.decideQueuedPush({entry:{...entry,op:'delete'},local:changed,remote:remote(A),baseline:null}).action,'conflict');
});

test('tombstone planner requires explicit account-bound delete and matching remote ancestor',()=>{
 const uid='test',entry={id:A.id,uid,op:'delete',preEditRecord:A};
 const plan=engine.planDelete({entry,local:null,remote:remote(A),uid});assert.equal(plan.action,'tombstone');assert.equal(plan.expectedVersion,remote(A).version);
 assert.equal(engine.planDelete({entry,local:null,remote:remote({...A,notes:'other device'}),uid}).action,'conflict');
 assert.equal(engine.planDelete({entry,local:A,remote:remote(A),uid}).action,'conflict');
 assert.equal(engine.planDelete({entry,local:null,remote:remote(A),uid:'other'}).action,'conflict');
 assert.equal(engine.planDelete({entry,local:null,remote:{...remote(A),deleted:true},uid}).action,'ack-delete');
 assert.equal(engine.decideQueuedPush({entry,local:null,remote:remote(A)}).action,'conflict'); // live gate stays closed
});


test('a stale baseline cannot block an edit whose pre-edit snapshot exactly matches the current server version',()=>{
 const old={...A,catalogHeader:'Asombro',status:'In Collection'};
 const prior={...old,catalogHeader:'Asombro Prueba'};
 const local={...prior,catalogHeader:'Asombro',status:'On Wish List'};
 const entry={id:A.id,op:'save',preEditRecord:prior};
 const d=engine.decideQueuedPush({entry,local,remote:remote(prior),baseline:{record:old,version:'2026-11-20T10:00:00Z'}});
 assert.equal(d.action,'update');assert.deepEqual(d.record,local);
 const rebased=engine.decideQueuedPush({entry,local,remote:remote({...prior,notes:'New remote notes'}),baseline:{record:old,version:'2026-11-20T10:00:00Z'}});
 assert.equal(rebased.action,'rebase');
 assert.deepEqual(rebased.record,{...local,notes:'New remote notes'});
 assert.equal(engine.decideQueuedPush({entry,local,remote:remote({...prior,catalogHeader:'Different remote header'}),baseline:{record:old,version:'2026-11-20T10:00:00Z'}}).action,'conflict');
});
test('a stale base permits only converged remote fields; divergent edits still conflict',()=>{
 const old={...A,title:'Original',status:'In Collection',notes:''};
 const server={...old,title:'Updated'};
 const local={...server,status:'On Wish List'};
 const b={record:old,version:'2026-11-20T10:00:00Z'};
 assert.equal(engine.decidePush({local,remote:remote(server),baseline:b}).action,'update');
 assert.equal(engine.decidePush({local:{...local,title:'Different'},remote:remote(server),baseline:b}).action,'conflict');
 assert.equal(engine.decidePush({local,remote:remote({...server,coverKey:'new-cover'}),baseline:b}).action,'conflict');
});


test('independent desktop and mobile edits are rebased without overwriting the remote change',()=>{
 const original={...A,title:'Original',status:'In Collection',notes:''};
 const changed={...original,title:'Changed on mobile'};
 const local={...original,status:'On Wish List'};
 const base={record:original,version:'2026-11-20T10:00:00Z'};
 const entry={id:A.id,op:'save',preEditRecord:original};
 const d=engine.decideQueuedPush({entry,local,remote:remote(changed),baseline:base});
 assert.equal(d.action,'rebase');assert.deepEqual(d.record,{...changed,status:'On Wish List'});
 assert.equal(engine.decideQueuedPush({entry,local:{...local,title:'Changed on PC'},remote:remote(changed),baseline:base}).action,'conflict');
 assert.equal(engine.decideQueuedPush({entry,local,remote:remote({...changed,coverKey:'replacement'}),baseline:base}).action,'conflict');
});


test('rollout quarantines old unproven outbox entries without uploading or dropping them',()=>{
 const old={id:A.id,rev:'old'};
 assert.equal(engine.decideQueuedPush({entry:old,local:A,remote:null,baseline:null,requireVerifiedIntent:true}).reason,'intencion-antigua-sin-respaldo-verificado');
 assert.equal(engine.decideQueuedPush({entry:{...old,desiredRecord:A},local:A,remote:null,baseline:null,requireVerifiedIntent:true}).action,'insert');
});
test('remote regression cannot overwrite local data even when local matches baseline',()=>{
 const current={...A,character:'Batman',universe:'DC',status:'On Wish List'};
 const base={record:current,version:'2026-12-01T22:00:00Z'};
 for(const v of ['2026-11-11T20:29:39Z',base.version]){
  assert.equal(engine.decidePull({local:current,remote:remote(A,v),baseline:base,pending:false}).reason,'version-remota-retrocedida-o-inconsistente');
 }
 assert.equal(engine.decidePull({local:current,remote:remote({...current,notes:'new'},'2026-12-02T07:00:00Z'),baseline:base,pending:false}).action,'download');
});

test('cloud cover removal merges with pending notes, but a pending replacement stays conflicted',()=>{
 const original={...A,coverKey:'old'};
 const local={...original,notes:'mobile note'};
 const cloud={...original,coverKey:'',coverRejectedAt:'2026-12-04T20:00:00Z'};
 const decide=record=>engine.decideQueuedPush({entry:{id:A.id,op:'save',desiredRecord:record,preEditRecord:original},local:record,remote:remote(cloud),baseline:{...baseline,record:original},requireVerifiedIntent:true});
 assert.deepEqual(decide(local).record,{...cloud,notes:'mobile note'});
 assert.equal(decide({...local,coverKey:'my-new-cover'}).action,'conflict');
});

test('explicit cover removal can be rebased over independent remote classification without restoring the image',()=>{
 const original={...A,coverKey:'old',character:'',universe:''};
 const removed={...original,coverKey:'',coverRejectedAt:'2026-12-05T11:00:00Z'};
 const cloud={...original,universe:'DC',character:'Batman'};
 const decide=record=>engine.decideQueuedPush({entry:{id:A.id,op:'save',desiredRecord:removed,preEditRecord:original},local:removed,remote:remote(record),baseline:{...baseline,record:original},requireVerifiedIntent:true});
 assert.equal(decide(cloud).action,'rebase');
 assert.deepEqual(decide(cloud).record,{...cloud,coverKey:'',coverRejectedAt:removed.coverRejectedAt});
 assert.equal(decide({...cloud,coverKey:'different-image'}).action,'conflict');
});
