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
