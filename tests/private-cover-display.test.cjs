const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const uid='11111111-2222-4333-8444-555555555555';
const blob=new Blob(['RIFFxxxxWEBPdata'],{type:'image/webp'});
const sha256=async b=>crypto.createHash('sha256').update(Buffer.from(await b.arrayBuffer())).digest('hex');
async function setup(){
 const saved=new Map(),calls=[];
 const c={TextEncoder,URL,AbortSignal,Response,Blob,console,MC_ACCOUNT_ID:uid,DBN:'comicteca-user-'+uid,
  MCSyncV2CoverIntegrity:{sha256},MI_COMICOTECA_CLOUD:{url:'https://test.invalid',publishableKey:'public'},
  localStorage:{getItem:()=>JSON.stringify({access_token:'test',user:{id:uid}})},
  caches:{open:async name=>({match:async k=>saved.get(name+k)?.clone(),put:async(k,v)=>saved.set(name+k,v)})},
  setTimeout:fn=>fn(),MutationObserver:class{},addEventListener(){},
  fetch:async(url,opts)=>{calls.push(url);assert.equal(opts.headers.Authorization,'Bearer test');return new Response(blob)}};
 c.window=c;vm.createContext(c);
 for(const path of ['sync-auto-covers-v4.js','vault.js'])vm.runInContext(fs.readFileSync(path,'utf8'),c);
 return {c,calls,saved,key:'comic-'+await sha256(blob)};
}
test('una colección con 20 portadas privadas recupera solo una copia de cada fichero',async()=>{
 const {c,calls,saved,key}=await setup();
 const keys=Array.from({length:20},(_,i)=>i+'-'+key);
 const urls=await Promise.all([...keys,key.replace('comic','0-comic')].map(k=>c.CoverVault.objectUrl(k,'archivo local')));
 assert.equal(urls[0],urls[20]);assert.equal(saved.size,20);assert.equal(calls.length,20);
 assert.ok(calls.every(s=>s.startsWith('https://test.invalid/storage/v1/object/authenticated/user-covers/'+uid+'/')));
});
test('rechaza datos alterados, otras sesiones y fuentes externas para claves privadas',async()=>{
 const {c,calls,saved,key}=await setup();
 await assert.rejects(c.CoverVault.objectUrl('bad-'+'a'.repeat(64),'https://other.invalid'));
 assert.equal(saved.size,0);assert.equal(calls.length,1);
 c.localStorage.getItem=()=>null;
 await assert.rejects(c.CoverVault.objectUrl(key));
 assert.equal(calls.length,1);
});
test('puede mostrar la imagen verificada aunque el navegador bloquee la caché',async()=>{
 const {c,key}=await setup();c.caches.open=async()=>{throw Error('blocked')};
 assert.match(await c.CoverVault.objectUrl(key),/^blob:/);
});
