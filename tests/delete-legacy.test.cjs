const test=require('node:test'),assert=require('node:assert/strict');
require('../sync-v3-core.js');
const {planDelete,planRemoteDelete}=require('../sync-auto-v4.js');
function sample(){
 const uid='user-a',record={id:'comic',status:'On Wish List',issueNr:'4'},version='2026-11-11T20:29:19.436257Z';
 return {uid,entry:{uid,id:record.id,op:'delete',deleteIntentVersion:2,createdAt:'2026-12-16T17:00:00Z',deletedAt:'2026-12-16T17:00:00Z',deletedRecord:record},
 baseline:{uid,version,record},remote:{record,version,deleted:false},tombstoneNotBefore:'2026-12-02T18:35:24.499Z'};
}
test('una baja nueva de una ficha antigua conserva la versión exacta para el borrado condicional',()=>{
 const x=sample();
 assert.deepEqual(planDelete(x),{action:'tombstone',id:'comic',expectedVersion:x.remote.version});
});
test('no reactiva bajas antiguas ni borra cambios concurrentes o de otra cuenta',()=>{
 for(const change of [x=>delete x.entry.deleteIntentVersion,x=>x.entry.createdAt=x.baseline.version,x=>x.local=x.remote.record,x=>x.remote.version='2026-12-15T10:00:00Z',x=>x.baseline.uid='user-b',x=>x.baseline=null,x=>x.entry.deletedRecord={id:'comic',title:'edited'},x=>x.remote.record={id:'comic',title:'edited'}]){
  const x=sample();change(x);assert.equal(planDelete(x).action,'conflict');
 }
});
test('una baja ya confirmada se reconoce sin reenviarla y se respeta en los demás equipos',()=>{
 const x=sample();delete x.entry.deleteIntentVersion;
 x.remote={...x.remote,deleted:true,version:'2026-12-16T17:01:00Z'};
 assert.equal(planDelete(x).action,'ack-delete');
 assert.equal(planRemoteDelete({...x,local:x.baseline.record}).action,'delete');
 assert.equal(planRemoteDelete({...x,local:{...x.baseline.record,title:'edited'}}).action,'conflict');
});
