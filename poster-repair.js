'use strict';
// Fill only the marked pixels. Grow small overlapping patches from the
// boundary, matching their context against unmasked areas of the original.
self.onmessage=({data:{pixels,mask,w,h}})=>{
 const n=w*h,remaining=new Uint8Array(n),distance=new Uint16Array(n);
 const queue=new Int32Array(n);
 const sample=new Uint8Array(n);let guided=false;
 let count=0,end=0,seed=42;
 function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 for(let i=0;i<n;i++){
  if(mask[4*i+3]>127&&mask[4*i+1]>mask[4*i]){sample[i]=1;guided=true}
  if(mask[4*i+3]&&!sample[i]&&mask[4*i+1]<=mask[4*i]){remaining[i]=1;count++}
  else {distance[i]=1;queue[end++]=i}
 }
 if(!count||count>n*.65){postMessage({error:count?'Reduce la zona marcada para conservar más dibujo.':'Marca los textos que quieres quitar.'});return}
 const first=end;
 function visit(i,d){if(!distance[i]){distance[i]=d;queue[end++]=i}}
 for(let j=0;j<end;j++){
  const i=queue[j],d=distance[i]+1,x=i%w;
  if(x)visit(i-1,d);if(x+1<w)visit(i+1,d);
  if(i>=w)visit(i-w,d);if(i+w<n)visit(i+w,d);
 }
 const radius=Math.max(3,Math.min(18,Math.round(w/72))),step=Math.max(1,Math.floor(radius/3));
 const donors=[],pitch=Math.max(2,Math.floor(radius/2));
 // Summed mask for constant-time checks of donor patches.
 const integral=new Int32Array((w+1)*(h+1)),stride=w+1;
 for(let y=0;y<h;y++){
  let sum=0;
  for(let x=0;x<w;x++){
   sum+=guided?1-sample[y*w+x]:remaining[y*w+x];integral[(y+1)*stride+x+1]=sum+integral[y*stride+x+1];
  }
 }
 function clean(x,y){
  const l=x-radius,r=x+radius+1,t=(y-radius)*stride,b=(y+radius+1)*stride;
  return !(integral[b+r]-integral[b+l]-integral[t+r]+integral[t+l]);
 }
 for(let y=radius;y<h-radius;y+=pitch)for(let x=radius;x<w-radius;x+=pitch)if(clean(x,y))donors.push(y*w+x);
 if(!donors.length){postMessage({error:guided?'Amplía la muestra verde con un pincel más grueso.':'Deja algo más de fondo libre para reconstruir la zona.'});return}
 // Assign every location its nearest safe patch. Keep sky and buildings apart.
 const nearest=guided?new Int32Array(n).fill(-1):null;
 if(guided){
  const q=new Int32Array(n);let tail=0;
  for(const p of donors){nearest[p]=p;q[tail++]=p}
  function spread(i,p){if(nearest[i]===-1){nearest[i]=p;q[tail++]=i}}
  for(let j=0;j<tail;j++){
   const i=q[j],p=nearest[i],x=i%w;
   if(x)spread(i-1,p);if(x+1<w)spread(i+1,p);
   if(i>=w)spread(i-w,p);if(i+w<n)spread(i+w,p);
  }
 }
 const offsets=new Int32Array(400);
 for(let j=first;j<end;j++){
  const i=queue[j];if(!remaining[i])continue;
  const x=i%w,y=Math.floor(i/w),left=Math.max(-x,-radius),top=Math.max(-y,-radius),right=Math.min(w-1-x,radius),bottom=Math.min(h-1-y,radius);
  let length=0;
  for(let v=top;v<=bottom;v+=step)for(let u=left;u<=right;u+=step){
   const o=v*w+u;if(!remaining[i+o])offsets[length++]=o;
  }
  let best=Infinity,from=donors[0];
  for(let k=0;k<88;k++){
   let p;
   if(guided){
    const dx=Math.round((random()*2-1)*radius*5),dy=Math.round((random()*2-1)*radius*5);
    const a=Math.max(0,Math.min(w-1,x+dx)),b=Math.max(0,Math.min(h-1,y+dy));
    p=k?nearest[b*w+a]:nearest[i];
    if(k&&Math.abs(p%w-nearest[i]%w)+Math.abs(Math.floor(p/w)-Math.floor(nearest[i]/w))>radius*9)continue;
   }else if(k<48){
    const spread=distance[i]+radius*(k<20?4:14);
    const a=Math.max(radius,Math.min(w-radius-1,Math.round(x+(random()*2-1)*spread)));
    const b=Math.max(radius,Math.min(h-radius-1,Math.round(y+(random()*2-1)*spread)));
    if(!clean(a,b))continue;p=b*w+a;
   }else p=donors[Math.floor(random()*donors.length)];
   const dx=(p%w-x)/w,dy=(Math.floor(p/w)-y)/h;
   let cost=length*3500*(dx*dx+dy*dy);
   for(let z=0;z<length&&cost<best;z++){
    const a=4*(i+offsets[z]),b=4*(p+offsets[z]);
    cost+=(pixels[a]-pixels[b])**2+(pixels[a+1]-pixels[b+1])**2+(pixels[a+2]-pixels[b+2])**2;
   }
   if(cost<best){best=cost;from=p}
  }
  for(let v=top;v<=bottom;v++)for(let u=left;u<=right;u++){
   const off=v*w+u,to=i+off;
   if(!remaining[to]||u*u+v*v>radius*radius)continue;
   const a=4*to,b=4*(from+off);
   for(let c=0;c<4;c++)pixels[a+c]=pixels[b+c];
   remaining[to]=0;
  }
 }
 // Feather seams inside the selection without softening the rest.
 for(let pass=0;pass<2;pass++)for(let j=first;j<end;j++){
  const i=queue[j];if(guided&&distance[i]<=2)continue;if(i<w||i>=n-w||i%w===0||i%w===w-1)continue;
  for(let c=0;c<3;c++){
   const k=i*4+c;
   pixels[k]=(4*pixels[k]+pixels[k-4]+pixels[k+4]+pixels[k-w*4]+pixels[k+w*4])/8;
  }
 }
 postMessage({pixels},[pixels.buffer]);
};
