const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const run=()=>{
 const c={console,setTimeout,clearTimeout,document:{addEventListener(){}},addEventListener(){},norm:v=>v.toLowerCase(),mcQuickSearchSeriesIssue:null,mcSearchFichaAll:null,mcSearchFichaCover:null,mcSearchFichaData:null,mcCompleteByCode:null};
 c.window=c;vm.createContext(c);
 vm.runInContext(fs.readFileSync('search-engine.js','utf8').replace("(function(){const s=document.createElement('style');","(function(){return;const s=document.createElement('style');"),c);
 return c;
};
test('Maestro preserves verified fields, separates editions and deduplicates identity',()=>{
 const c=run(),one={id:'gcd_1',issueNr:'1',publisher:'Toutain',catalogHeader:'1984',coverUrl:'approved'};
 const m=c.mcMergeCatalog([one,{...one,id:'gcd_2',coverUrl:''}],[{...one,gcdId:'1',writer:'Test',coverUrl:'candidate'},{...one,id:'gcd_3',issueNr:'2'}]);
 assert.equal(m.length,3);assert.equal(m[0].coverUrl,'approved');assert.equal(m[0].writer,'Test');assert.equal(m[1].coverUrl,'');assert.equal(one.writer,undefined);
});
test('Countdown renders remaining seconds and permits retry when elapsed',()=>{
 const c=run(),el={dataset:{mcUntil:Date.now()+65000},removeAttribute(){}};
 let tick;c.setTimeout=f=>{tick=f;return 1};c.document.querySelectorAll=()=>[el];
 vm.runInContext("mcProviderPause.set('GCD',Date.now()+65000)",c);
 assert.match(c.mcSourceNotice(['GCD (límite de consultas)']),/data-mc-until/);
 tick();assert.match(el.textContent,/1:0/);el.dataset.mcUntil=0;tick();assert.match(el.textContent,/Ya puedes/);
});
test('Edge cache validates the account first, serves hits, respects pauses and strips non-bibliographic data',async()=>{
 const {stripTypeScriptTypes}=require('node:module');
 if(!stripTypeScriptTypes)return;
 let handler,allowed=false,answer={},requests=0,saved=null;
 const c={Deno:{serve:h=>handler=h,env:{get:()=> 'https://test.invalid'}},console,Response,URL,AbortSignal,
 fetch:async(url,opt)=>{
 if(url.includes('/auth/v1/user'))return Response.json(allowed?{id:'one'}:{},{status:allowed?200:401});
 if(url.includes('rpc/mc_master_read'))return Response.json(answer);
 if(url.includes('mc_master_source_cache')){saved=JSON.parse(opt.body);return new Response(null,{status:201})}
 requests++;return Response.json({story_set:[{script:'Author',notes:'omitted'}],cover:'',private:'omitted'});
 }};
 vm.runInNewContext(stripTypeScriptTypes(fs.readFileSync('supabase/functions/comic-credits/index.ts','utf8')),c);
 const req=new Request('https://test.invalid/credits?id=123');
 assert.equal((await handler(req)).status,401);
 allowed=true;answer={hit:{id:'123'}};assert.equal((await handler(req)).headers.get('X-Master-Cache'),'hit');
 answer={retry:83};const limited=await handler(req);assert.equal(limited.status,429);assert.equal(limited.headers.get('Retry-After'),'83');assert.equal(requests,0);
 answer={fetch:true};assert.equal((await handler(req)).status,200);assert.equal(requests,1);assert.equal(saved.lookup,'gcd:issue/123/');assert(!JSON.stringify(saved).includes('omitted'));
});
