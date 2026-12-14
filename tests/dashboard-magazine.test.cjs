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
test('La rotación se detiene al pausar, salir o cerrar el Dashboard',()=>{
 let Spot,tick,delay,cleared=false;
 const c={current:'dashboard',document:{addEventListener(){}},HTMLElement:class{},
 customElements:{get(){},define(k,v){Spot=v}},queueMicrotask:fn=>fn(),
 setInterval(fn,ms){tick=fn;delay=ms;return 1},clearInterval(){cleared=true}};
 c.window=c;vm.runInNewContext(fs.readFileSync('dashboard-pbi.js','utf8'),c);
 const spot=new Spot(),slot={},control={setAttribute(){}};
 Object.assign(spot,{isConnected:true,matches:()=>false,querySelector:k=>k.includes('pause')?control:slot});
 spot.connectedCallback();assert.equal(delay,120000);
 tick();assert.match(slot.innerHTML,/data-promo-route="scanner"/);
 control.onclick();tick();assert.match(slot.innerHTML,/scanner/);
 control.onclick();c.current='amigos';tick();assert.match(slot.innerHTML,/scanner/);
 c.current='dashboard';tick();assert.match(slot.innerHTML,/fliphtml5/);
 spot.disconnectedCallback();assert.ok(cleared);
 assert.doesNotMatch(c.PbiDashboard.friends?.toString()||'',/mc-spot/);
});
