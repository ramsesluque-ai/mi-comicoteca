const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function repair(width){
 const w=80,h=80,mask=new Uint8ClampedArray(w*h*4),pixels=mask.slice();
 pixels.fill(165);
 for(let y=0;y<h;y++)for(let x=0;x<width;x++){
  const i=4*(y*w+x);mask[i+3]=255;pixels[i]=10;
 }
 let output;
 const self={};
 vm.runInNewContext(fs.readFileSync('poster-repair.js','utf8'),{self,postMessage:r=>output=r});
 self.onmessage({data:{w,h,pixels,mask}});
 return output;
}
test('repair fills marked edge from uniform background',()=>{
 const {pixels}=repair(12);
 for(let i=0;i<pixels.length;i+=4)assert.equal(pixels[i],165);
});
test('reject empty or excessive poster mask',()=>{
 assert.ok(repair(0).error);
 assert.ok(repair(70).error);
});
test('guided repair uses separate nearby backgrounds and preserves unmarked art',()=>{
 const w=120,h=180,mask=new Uint8ClampedArray(w*h*4),pixels=mask.slice(),self={};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(y*w+x);
  pixels.set([0,125,155,255],i);
  if(x>=10&&x<=40&&(y<40||y>140)){
   mask.set([0,255,132,255],i);pixels.set([y<40?200:105,90,20,255],i);
  }
  if(x>=50&&x<=80&&(y<30||y>150))mask.set([255,89,78,255],i);
 }
 const original=pixels.slice();let out;
 vm.runInNewContext(fs.readFileSync('poster-repair.js','utf8'),{self,postMessage:r=>out=r});
 self.onmessage({data:{w,h,pixels,mask}});
 assert.ok(out.pixels);
 for(let i=0;i<pixels.length;i+=4){
  if(mask[i])assert.equal(pixels[i],i<w*4*40?200:105);
  else for(let j=0;j<4;j++)assert.equal(pixels[i+j],original[i+j]);
 }
});
function modelContext(){
 const context={self:{}};
 vm.runInNewContext(fs.readFileSync('poster-ai.js','utf8'),context);
 return context;
}
test('AI excludes green samples and rejects empty and excessive masks before fetching assets',()=>{
 const {inputs}=modelContext(),m=new Uint8ClampedArray(400);
 m.set([0,255,132,255]);
 assert.ok(inputs(m,m,10,10).error);
 for(let i=0;i<400;i+=4)m.set([255,89,78,255],i);
 assert.ok(inputs(m,m,10,10).error);
});
test('AI composites only red pixels and preserves alpha at all four edges',()=>{
 const {inputs,composite}=modelContext();
 for(const [w,h] of [[324,453],[990,690]]){
  const n=w*h,mask=new Uint8ClampedArray(4*n),pixels=mask.slice().fill(97);
  const corners=[0,w-1,n-w,n-1];
  for(const i of corners)mask.set([255,89,78,255],4*i);
  mask.set([0,255,132,255],40);
  const args=inputs(pixels,mask,w,h);
  assert.ok(args.holes.includes(1));
  assert.equal(args.marked[10],0);
  composite(pixels,w,h,args,new Float32Array(512*512*3).fill(143));
  for(const i of corners)assert.deepEqual([...pixels.slice(i*4,i*4+4)],[143,143,143,97]);
  assert.equal(pixels.filter(v=>v!==97).length,12);
 }
});
test('Poster suggestions adapt to title width and do not mask a lower illustration',()=>{
 const js=fs.readFileSync('cover-studio.js','utf8');
 const bands=vm.runInNewContext('('+js.slice(js.indexOf('function titleBands('),js.indexOf('function suggest()'))+')');
 const width=320,height=490,data=new Uint8ClampedArray(width*height*4);
 assert.equal(bands({width,height,data}).length,0);
 for(let y=30;y<400;y++)for(let x=45;x<275;x++){
  if(y<90||(y>119&&y<142&&x>116&&x<202)||y>300)data.set([244,161,45,255],4*(y*width+x));
 }
 const result=bands({width,height,data});
 const marked=(x,y)=>result.some(([a,b,w,h])=>x>=a&&x<a+w&&y>=b&&y<b+h);
 assert.ok(marked(52,70)&&marked(160,134));
 assert.ok(!marked(30,134)&&!marked(140,310)&&!marked(290,35));
});
