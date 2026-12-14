const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const run=(storage,fetch)=>{
 const c={URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,fetch,console,
   MC_ACCOUNT_ID:'test',MI_COMICOTECA_CLOUD:{url:'https://uihlavjgdqavhmpilimq.supabase.co'},
   localStorage:storage,sessionStorage:storage,document:{addEventListener(){}},addEventListener(){}};
 c.window=c;vm.createContext(c);
 for(const p of ['app6.js','search-engine.js'])vm.runInContext(fs.readFileSync(p,'utf8').replace("(function(){const s=document.createElement('style');","(function(){return;const s=document.createElement('style');"),c);
 return c;
};
function store(){
 const m=new Map([['mc_supabase_session_v1',JSON.stringify({user:{id:'test'},access_token:'fake'})]]);
 return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
}
test('GCD shares reads and remembers successful issues across page loads during 429',async()=>{
 const data=store();let calls=0;
 const read=async()=>++calls===1?{ok:true,json:async()=>({id:'123',cover:'image'})}:{ok:false,status:429};
 const a=run(data,read);
 await Promise.all([a.mcGcdRequest({id:'123'}),a.mcGcdRequest({id:'123'})]);assert.equal(calls,1);
 await assert.rejects(a.mcGcdRequest({id:'456'}),/429/);
 const b=run(data,read);
 assert.equal((await b.mcGcdRequest({id:'123'})).cover,'image');
 const errors=[];const exact=await b.mcIssueCredits('578185',errors);
 assert.match(exact.cover,/562167.jpg$/);assert.match(errors[0],/límite de consultas/);
 assert.equal((await b.mcIssueCredits('578186',errors)).cover,undefined);
 assert.equal(calls,2);
});
test('Google quota does not block Open Library and timeouts are identified',async()=>{
 let calls=0;
 const c=run(store(),async url=>{calls++;return url.includes('googleapis')?{ok:false,status:429}:{ok:true,json:async()=>({docs:[]})}});
 await assert.rejects(c.mcScanJSON('https://www.googleapis.com/books/v1/volumes?q=a'),/429/);
 await assert.rejects(c.mcScanJSON('https://www.googleapis.com/books/v1/volumes?q=b'),/429/);
 assert.equal((await c.mcScanJSON('https://openlibrary.org/search.json?title=a')).docs.length,0);
 assert.equal(calls,2);
 assert.match(c.mcSourceFailure('Open Library',{name:'AbortError'}),/tiempo de espera/);
});
test('batch preflight serves exact GCD hits during a provider pause with no rejected network calls',async()=>{
 const rows=Array.from({length:142},(_,i)=>({id:'gcd_'+(i+1),notes:'personal'}));
 let calls=0;
 const c=run(store(),async(url,opt)=>{
   calls++;assert.match(url,/rpc\/mc_master_batch_cache$/);
   const request=JSON.parse(opt.body);assert.deepEqual(Object.keys(request),['issue_ids']);
   assert.equal(request.issue_ids.length,142);
   const hits=Object.fromEntries(request.issue_ids.slice(0,45).map(id=>[id,{id,cover:'https://example.invalid/'+id}]));
   return {ok:true,json:async()=>({hits,wait_ms:600000})};
 });
 const batch=await c.mcBatchCache(rows);
 let found=0,limited=0;
 for(const row of rows){
   const errors=[],id=c.mcGcdId(row);
   const r=await c.mcIssueCredits(id,errors,batch);
   if(r.cover){assert.equal(r.cover,'https://example.invalid/'+id);found++}
   if(errors.limited?.has('GCD'))limited++;
 }
 assert.equal(found,45);assert.equal(limited,97);assert.equal(calls,1);
});
test('failed preflight keeps regular lookup available',async()=>{
 let calls=0;const c=run(store(),async()=>++calls===1?{ok:false,status:503}:{ok:true,json:async()=>({id:'11'})});
 const cache=await c.mcBatchCache([{id:'gcd_11'}]);
 assert.equal(cache,null);assert.equal((await c.mcGcdRequest({id:'11'},cache)).id,'11');
});
