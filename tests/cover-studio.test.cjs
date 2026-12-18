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
