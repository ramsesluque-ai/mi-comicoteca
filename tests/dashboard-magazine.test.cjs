const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('Revista solo en Dashboard y cierre persistente por cuenta',async()=>{
 const data=new Map();
 function open(id){
  const c={current:'dashboard',MC_ACCOUNT_ID:id,localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
   document:{addEventListener:(name,fn)=>{if(name==='click')c.click=fn}},
   allStore:async()=>[],head:()=>'',esc:String,money:String};
  c.window=c;vm.runInNewContext(fs.readFileSync('dashboard-pbi.js','utf8'),c);return c;
 }
 const a=open('a'),banner=/data-close-magazine/;
 assert.match(await a.dashboard(),banner);
 a.current='catalog';assert.doesNotMatch(await a.dashboard(),banner);
 a.current='dashboard';let removed=false;
 a.click({target:{closest:()=>({closest:()=>({remove(){removed=true}})})}});
 assert.ok(removed);assert.doesNotMatch(await a.dashboard(),banner);
 assert.doesNotMatch(await open('a').dashboard(),banner);
 assert.match(await open('b').dashboard(),banner);
});
test('La rotación conserva su plazo al redibujar el Dashboard y respeta los controles',()=>{
 let Spot,now=0,focused=false,seq=0;
 const timers=new Map();
 const c={head:()=>'',current:'dashboard',document:{addEventListener(){}},HTMLElement:class{},Date:{now:()=>now},
 customElements:{get(){},define(k,v){Spot=v}},queueMicrotask:fn=>fn(),
 setTimeout(fn,ms){timers.set(++seq,{fn,at:now+ms});return seq},clearTimeout(id){timers.delete(id)}};
 c.window=c;vm.runInNewContext(fs.readFileSync('dashboard-pbi.js','utf8'),c);
 const slot={matches:()=>false,querySelector:()=>focused},control={setAttribute(){}};
 function mount(){
   const spot=new Spot();
   Object.assign(spot,{isConnected:true,matches:()=>true,querySelector:k=>k.includes('pause')?control:slot});
   spot.connectedCallback();assert.equal(timers.size,1);return spot;
 }
 function tick(t){
   now=t;
   for(const [id,task] of [...timers])if(task.at<=now){timers.delete(id);task.fn()}
 }
 let spot=mount();
 for(let t=30000;t<=90000;t+=30000){
   tick(t);spot.disconnectedCallback();spot=mount();
 }
 tick(119999);assert.equal(slot.innerHTML,undefined);
 tick(120000);assert.match(slot.innerHTML,/data-promo-route="scanner"/);
 control.onclick();tick(240000);assert.match(slot.innerHTML,/scanner/);
 control.onclick();focused=true;tick(360000);assert.match(slot.innerHTML,/scanner/);
 focused=false;tick(361000);assert.match(slot.innerHTML,/fliphtml5/);
 c.document.hidden=true;tick(481000);assert.match(slot.innerHTML,/fliphtml5/);
 c.document.hidden=false;tick(482000);assert.match(slot.innerHTML,/scanner/);
 c.current='amigos';spot.disconnectedCallback();assert.equal(timers.size,0);
 assert.doesNotMatch(c.PbiDashboard.friends(),/mc-spot/);
});
