'use strict';
// LaMa (Suvorov et al., WACV 2022), Apache-2.0. Carve export, FP16 storage.
// All inference is local. Only constant public asset URLs are fetched.
const cdn='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const files=[
 [cdn+'ort.wasm.min.js',48327,'65e09376df69107e881b5c34d2d37aed333a366b6d941073ec518168e269b87d'],
 [cdn+'ort-wasm-simd-threaded.mjs',20856,'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8'],
 [cdn+'ort-wasm-simd-threaded.wasm',11210254,'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'],
 ['https://huggingface.co/HiggityPiggity/lama-onnx-fp16/resolve/main/lama_fp16w.onnx',106291403,'e631637d760e3fa708c059ebc304c66a4867f00ad0891cf4fc0849966a42ecab']
];
const statusAI=progress=>postMessage({progress});
let loaded=0,last=-1,downloadMB=118;
async function asset([url,size,hash]){
 const cache=await self.caches?.open('mc-lama-1').catch(()=>null);
 const cached=await cache?.match(url).catch(()=>null);
 const r=cached||await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(240000)});
 if(!r.ok||!r.body)throw Error('download');
 const buf=new Uint8Array(size),reader=r.body.getReader();
 let i=0;
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  buf.set(value,i);i+=value.length;loaded+=value.length;
  const mb=Math.floor(loaded/1000000);
  if(last!==mb){last=mb;statusAI('Preparando IA local · '+mb+' de '+downloadMB+' MB')}
 }
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),x=>x.toString(16).padStart(2,'0')).join('');
 if(i!==size||digest!==hash){await cache?.delete(url);throw Error('integrity')}
 if(!cached&&cache)await cache.put(url,new Response(buf)).catch(()=>{});
 return buf;
}
const size=512,N=size*size;
function inputs(pixels,mask,w,h){
 const marked=new Uint8Array(w*h);
 let count=0;
 for(let i=0;i<marked.length;i++)if(mask[4*i+3]&&mask[i*4]>mask[i*4+1]){marked[i]=1;count++}
 if(!count||count>w*h*.65)return {error:count?'Marca menos superficie para que la IA tenga contexto.':'Marca en rojo las zonas que quieres reconstruir.'};
 const image=new Float32Array(3*N),holes=new Float32Array(N);
 // Fit without distortion. Reflect padding so a title at the edge cannot leak back.
 const scale=size/Math.max(w,h),dx=(size-scale*w)/2,dy=(size-scale*h)/2;
 const mirror=(x,n)=>{x=((x%(2*n))+2*n)%(2*n);return x<n?x:2*n-x-1};
 const radius=Math.ceil(.5/scale);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const j=y*size+x,u=mirror(Math.floor((x+.5-dx)/scale),w),v=mirror(Math.floor((y+.5-dy)/scale),h);
  let fill=false;
  for(let b=Math.max(0,v-radius);b<=Math.min(h-1,v+radius)&&!fill;b++)
   for(let a=Math.max(0,u-radius);a<=Math.min(w-1,u+radius);a++)if(marked[b*w+a]){fill=true;break}
  if(fill)holes[j]=1;
  else for(let c=0;c<3;c++)image[c*N+j]=pixels[4*(v*w+u)+c]/255;
 }
 return {image,holes,marked,scale,dx,dy};
}
function composite(pixels,w,h,{marked,scale,dx,dy},rgb){
 if(rgb.length!==3*N)throw Error('shape');
 for(let i=0;i<w*h;i++)if(marked[i]){
  const x=Math.max(0,Math.min(511,(i%w+.5)*scale+dx-.5)),y=Math.max(0,Math.min(511,(Math.floor(i/w)+.5)*scale+dy-.5));
  const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;
  for(let c=0;c<3;c++){
   const k=c*N+a+b*size,t=k+(a<511?1:0),s=b<511?size:0;
   const val=(1-v)*((1-u)*rgb[k]+u*rgb[t])+v*((1-u)*rgb[k+s]+u*rgb[t+s]);
   if(!Number.isFinite(val))throw Error('output');
   pixels[i*4+c]=val;
  }
 }
}
// PP-OCRv3 text detector (PaddleOCR, Apache-2.0), ONNX export by monkt.
// The network receives only requests for fixed, checksum-verified assets.
const detector=['https://huggingface.co/monkt/paddleocr-onnx/resolve/main/detection/v3/det.onnx',2429873,'ee40e80071ba3a320d4efda75f3e22047a7d049e9bf7bcaaf9daea23fc21b935'];
function regions(map,width,height,w,h){
 const queue=new Int32Array(width*height),seen=new Uint8Array(queue.length),boxes=[];
 for(let i=0;i<queue.length;i++){
  if(seen[i]||map[i]<.3)continue;
  let l=width,r=0,t=height,b=0,sum=0,n=1;
  queue[0]=i;seen[i]=1;
  for(let k=0;k<n;k++){
   const j=queue[k],x=j%width,y=Math.floor(j/width);
   l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);sum+=map[j];
   for(let v=Math.max(0,y-1);v<=Math.min(height-1,y+1);v++)
    for(let u=Math.max(0,x-1);u<=Math.min(width-1,x+1);u++){
     const a=v*width+u;
     if(!seen[a]&&map[a]>=.3){seen[a]=1;queue[n++]=a}
    }
  }
  const dx=r-l+1,dy=b-t+1;
  if(n<14||sum/n<.53||dx<5||dy<3||dx*dy>width*height*.22)continue;
  const pad=Math.ceil(.85*dx*dy/(dx+dy)+1);
  const x=Math.max(0,Math.floor((l-pad)*w/width)),y=Math.max(0,Math.floor((t-pad)*h/height));
  boxes.push([x,y,Math.min(w,Math.ceil((r+1+pad)*w/width))-x,Math.min(h,Math.ceil((b+1+pad)*h/height))-y]);
 }
 return boxes;
}
async function findText(session,pixels,w,h){
 const scale=Math.min(2,768/Math.max(w,h));
 const width=Math.max(32,32*Math.round(w*scale/32)),height=Math.max(32,32*Math.round(h*scale/32));
 const canvas=new OffscreenCanvas(w,h),small=new OffscreenCanvas(width,height);
 canvas.getContext('2d').putImageData(new ImageData(pixels,w,h),0,0);
 const ctx=small.getContext('2d');ctx.drawImage(canvas,0,0,width,height);
 const data=ctx.getImageData(0,0,width,height).data,n=width*height,tensor=new Float32Array(3*n);
 const means=[.485,.456,.406],sd=[.229,.224,.225];
 for(let i=0;i<n;i++)for(let c=0;c<3;c++)tensor[c*n+i]=(data[4*i+2-c]/255-means[c])/sd[c];
 const output=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',tensor,[1,3,height,width])});
 const prob=output[session.outputNames[0]];
 return regions(prob.data,prob.dims.at(-1),prob.dims.at(-2),w,h);
}
self.onmessage=async({data:{pixels,mask,w,h,detect=false}})=>{
 let running=false;downloadMB=detect?14:118;
 try{
  const args=detect?{}:inputs(pixels,mask,w,h);
  if(args.error)return postMessage({error:args.error});
  statusAI('Preparando IA local…');
  const js=bytes=>URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
  const [runtime,module,wasm,model]=await Promise.all([...files.slice(0,3),detect?detector:files[3]].map(asset));
  running=true;statusAI(detect?'Buscando textos en la portada…':'Cargando el modelo de reconstrucción…');
  importScripts(js(runtime));
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths={mjs:js(module),wasm:URL.createObjectURL(new Blob([wasm],{type:'application/wasm'}))};
  const session=await ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  if(detect)return postMessage({boxes:await findText(session,pixels,w,h)});
  statusAI('Reconstruyendo las zonas rojas con IA…');
  const result=await session.run({image:new ort.Tensor('float32',args.image,[1,3,512,512]),mask:new ort.Tensor('float32',args.holes,[1,1,512,512])});
  composite(pixels,w,h,args,result[session.outputNames[0]].data);
  postMessage({pixels},[pixels.buffer]);
 }catch(e){
  console.warn('Poster AI',e.name,e.message?.slice(0,220));
  postMessage({error:running?'El dispositivo no pudo ejecutar la IA. Prueba en un ordenador o usa el retoque rápido.':'No se pudo cargar la IA. Revisa la conexión o usa el retoque rápido.'});
 }
};
