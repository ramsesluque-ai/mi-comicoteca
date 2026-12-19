'use strict';
(()=>{
 const selector='img.cover,img.mc-issue-thumb';
 function enhance(root){
  if(!root?.querySelectorAll)return;
  const images=[...root.querySelectorAll(selector)];
  if(root.matches?.(selector))images.push(root);
  for(const image of images){
   if(image.closest('#mcStudio'))continue;
   image.tabIndex=0;image.title='Ampliar y descargar portada';image.setAttribute('role','button');
   image.setAttribute('aria-label','Ampliar portada');
  }
 }
 function syncEditor(){
  const editor=document.querySelector('#modal .mc-comic-editor');
  const actions=editor?.querySelector('.ficha-top-actions');
  if(!actions)return;
  const cover=editor.querySelector('img.cover.big');
  const prior=actions.querySelector('[data-poster]');
  if(!cover){prior?.remove();return}
  if(prior)return;
  const button=document.createElement('button');
  button.type='button';button.className='btn';button.dataset.poster='';button.textContent='Crear póster';
  button.onclick=()=>{const image=editor.querySelector('img.cover.big');if(image)open(image,true)};
  actions.append(button);
 }
 function demoPoster(){
  const actions=document.getElementById('mcDemoBody')?.querySelector('.mc-demo-hero .mc-demo-actions');
  if(!actions||actions.querySelector('[data-demo-poster]'))return;
  const button=document.createElement('button');
  button.type='button';button.dataset.demoPoster='';button.textContent='Probar póster con mi portada';
  const note=document.createElement('small');
  note.style.flexBasis='100%';
  note.textContent='Vista previa sin descarga. La imagen se procesa en tu dispositivo. Exportación con membresía.';
  button.onclick=()=>{
   const picker=document.createElement('input');picker.type='file';picker.accept='image/jpeg,image/png,image/webp';
   picker.onchange=()=>{
    const file=picker.files[0];
    if(!file||!button.isConnected)return;
    if(!picker.accept.split(',').includes(file.type)){note.textContent='Elige una portada JPG, PNG o WebP.';return}
    open(button,true,file);
   };
   picker.click();
  };
  actions.append(button,note);
 }
 function start(){
  enhance(document);syncEditor();demoPoster();
  new MutationObserver(list=>{
   for(const event of list)for(const child of event.addedNodes)if(child.nodeType===1)enhance(child);
   syncEditor();demoPoster();
  }).observe(document.body,{subtree:true,childList:true});
 }
 if(document.body)start();else document.addEventListener('DOMContentLoaded',start);
 function activate(e){
  if(e.target.matches?.(selector)&&!e.target.closest('#mcStudio')&&e.target.src){
   e.stopImmediatePropagation();e.preventDefault();open(e.target,false);
  }
 }
 window.addEventListener('click',activate,true);
 window.addEventListener('keydown',e=>{
  if(document.getElementById('mcWall'))return;
  if(document.getElementById('mcStudio')){
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();document.getElementById('mcStudio').close()}
   return;
  }
  if(e.key==='Enter'||e.key===' ')activate(e);
 },true);
 function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
 }
 // Single-page A4 with an embedded JPEG at its original aspect ratio.
 async function pdf(blob,w,h){
  const chunks=[],offsets=[0],bytes=new TextEncoder();let pos=0;
  function add(x){const b=typeof x==='string'?bytes.encode(x):x;chunks.push(b);pos+=b.length}
  function obj(i,s){offsets[i]=pos;add(i+' 0 obj\n'+s+'\nendobj\n')}
  const pageW=595.28,pageH=841.89,k=Math.min(pageW/w,pageH/h);
  const draw='q '+[w*k,0,0,h*k,(pageW-w*k)/2,(pageH-h*k)/2].map(n=>n.toFixed(3)).join(' ')+' cm /Art Do Q';
  add('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
  obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Art 5 0 R >> >> /Contents 4 0 R >>');
  obj(4,'<< /Length '+draw.length+' >>\nstream\n'+draw+'\nendstream');
  offsets[5]=pos;add('5 0 obj\n<< /Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+blob.size+' >>\nstream\n');
  add(new Uint8Array(await blob.arrayBuffer()));add('\nendstream\nendobj\n');
  const xref=pos;add('xref\n0 6\n0000000000 65535 f \n');
  for(const n of offsets.slice(1))add(String(n).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
  return new Blob(chunks,{type:'application/pdf'});
 }
 async function imageBlob(src,signal){
  let b;
  try{
   const res=await fetch(src,{signal,referrerPolicy:'no-referrer'});
   if(res.ok)b=await res.blob();
  }catch{}
  if(!b&&!signal.aborted&&src.startsWith('https:')&&typeof mcPublicCoverBlob==='function')b=await mcPublicCoverBlob(src);
  if(!b||!b.size)throw Error('unavailable');
  return b;
 }
 function open(image,edit,sample=null){
  if(document.getElementById('mcStudio'))return;
  const src=image.currentSrc||image.src;
  const issue=image.closest('.issue-card [onclick^=mcEditFromSeries]');
  const wrap=image.closest('.mc-comic-editor,article,.comic-card');
  const name=[wrap?.querySelector('.mc-comic-title,.comic-title,.record-title,.issue-title,h3')?.textContent,
   wrap?.querySelector('.issue-no,.comic-number')?.textContent].filter(Boolean).join(' ').trim()||'Portada';
  const file=name.replace(/[^\p{L}\p{N}._-]+/gu,'-').slice(0,90)||'Portada';
  const dlg=document.createElement('dialog');dlg.id='mcStudio';dlg.setAttribute('aria-label','Visor de portada');
  dlg.innerHTML=`<header><strong class="caption"></strong>
   <button data-act="minus" aria-label="Alejar">−</button><button data-act="fit">Ajustar</button><button data-act="plus" aria-label="Acercar">+</button>
   <button data-act="close" aria-label="Cerrar visor" autofocus>×</button></header>
   <div class="tools" hidden><button data-act="suggest" class="primary">Detectar textos</button><button data-act="emblem" hidden>Incluir emblema</button><button data-act="banner" hidden>Incluir cartela</button><button data-act="box">Rectángulo</button><button data-act="paint">Pincel</button><button data-act="source">Fondo de muestra</button><button data-act="erase">Restar</button><button data-act="pan">Mover</button>
    <label class="size">Pincel <input aria-label="Tamaño del pincel" type="range" min="1" max="24" value="7"></label>
    <button data-act="undo">Deshacer</button><button data-act="redo">Rehacer</button><button data-act="clear">Limpiar</button></div>
   <div class="viewport"><div class="surface"><img referrerpolicy="no-referrer" alt="Portada ampliada"><canvas hidden class="art"></canvas><canvas hidden class="mask"></canvas></div></div>
   <p role="status" class="hint">Cargando portada…</p>
   <footer><button data-act="issue" hidden>Abrir ficha</button><button data-act="wall" hidden>Fondo de pantalla</button><button data-act="original">Ver original</button><button data-act="save">Descargar portada</button>
    <a hidden target="_blank" rel="noopener noreferrer">Abrir original ↗</a><button data-act="local" hidden>Usar archivo</button><input type="file" accept="image/png,image/webp,image/jpeg" hidden>
    <button data-act="edit" class="primary">Crear póster</button>
    <button data-act="apply">Retoque rápido</button><button data-act="ai" class="primary">Reconstruir con IA</button><button data-act="cancelAI" hidden>Cancelar</button><button data-act="back">Ajustar zonas</button><button data-act="recover">Recuperar dibujo</button><button data-act="accept">Listo</button><button data-act="reject">Descartar</button><button data-act="refine">Corregir restos</button><button data-act="restart">Reiniciar</button>
    <button data-act="compare" hidden>Ver póster</button><button data-act="account" class="primary" hidden>Entrar o crear cuenta</button>
    <button data-act="png" class="primary">PNG sin pérdida</button><button data-act="jpg">JPG</button><button data-act="pdf">PDF A4</button></footer>`;
  const el=s=>dlg.querySelector(s),btn=a=>el('[data-act="'+a+'"]');
  const pic=el('img'),art=el('.art'),mask=el('.mask'),view=el('.viewport'),surface=el('.surface'),hint=el('.hint');
  const ctx=art.getContext('2d',{willReadFrequently:true}),brush=mask.getContext('2d',{willReadFrequently:true});
  const abort=new AbortController(),urls=[];
  let refined=false,redo=[],timer,backup,banner,emblem;
  let zoom=1,blob,mode='view',worker,strokes=[],tool='paint',current=null,base,ready=false;
  el('.caption').textContent=sample?'Póster · Demo':name;
  function fit(){
   const w=pic.naturalWidth||image.naturalWidth||2,h=pic.naturalHeight||image.naturalHeight||3;
   const scale=Math.min((view.clientWidth-12)/w,(view.clientHeight-12)/h)*zoom;
   surface.style.width=w*scale+'px';surface.style.height=h*scale+'px';
  }
  function show(next,message){
   mode=next;
   el('.tools').hidden=mask.hidden=!['mask','recover'].includes(next);
   el('.tools').classList.toggle('recover',next==='recover');
   btn('banner').hidden=!banner;btn('emblem').hidden=!emblem;
   if(next==='recover')mask.style.pointerEvents='auto';
   if(next==='mask')selectTool(tool);
   art.hidden=next!=='recover'&&next!=='preview'&&!(refined&&next==='mask');pic.hidden=!art.hidden;
   for(const [a,states] of Object.entries({original:['mask','preview'],compare:['before'],account:sample?['preview']:[],save:sample?[]:['view'],edit:['view'],apply:['mask'],ai:['mask'],back:['preview'],recover:sample?[]:['preview'],accept:['recover'],reject:['recover'],refine:sample?[]:['preview'],restart:refined?['mask','preview']:[],png:sample?[]:['preview'],jpg:sample?[]:['preview'],pdf:sample?[]:['preview']})){
    btn(a).hidden=!states.includes(next);
   }
   btn('wall').hidden=sample||!ready||window.MCEditions?.phase!==3||!['view','preview'].includes(next);
   btn('issue').hidden=!issue||next!=='view';
   for(const a of ['edit','save'])btn(a).disabled=!ready;
   hint.textContent=message;
   fit();
  }
  const dimensions=()=>pic.naturalWidth+' × '+pic.naturalHeight+' px';
  function draw(){
   brush.clearRect(0,0,mask.width,mask.height);
   brush.lineCap=brush.lineJoin='round';brush.fillStyle=brush.strokeStyle='#ff594e';
   const active=strokes.slice(strokes.findLastIndex(s=>s.clear)+1);
   for(const s of active){
    if(s.box){
     const [a,b]=s.points[0],[c,d]=s.points.at(-1);
     brush.globalCompositeOperation='source-over';brush.fillStyle='#ff594e';brush.fillRect(a,b,c-a,d-b);continue;
    }
    brush.strokeStyle=brush.fillStyle=s.source?'#00ff84':'#ff594e';
    brush.globalCompositeOperation=s.erase?'destination-out':'source-over';
    if(s.bands){for(const r of s.bands)brush.fillRect(...r);
     if(s.cuts){brush.globalCompositeOperation='destination-out';for(const r of s.cuts)brush.fillRect(...r)}
     continue}
    brush.lineWidth=s.width;brush.beginPath();brush.moveTo(...s.points[0]);
    for(const point of s.points)brush.lineTo(...point);
    if(s.points.length===1){brush.beginPath();brush.arc(...s.points[0],s.width/2,0,Math.PI*2);brush.fill()}
    else brush.stroke();
   }
   btn('undo').disabled=!strokes.length;btn('redo').disabled=!redo.length;
   btn('ai').disabled=btn('apply').disabled=!active.some(s=>!s.source&&!s.erase);
  }
  function selectTool(t){
   tool=t;mask.style.pointerEvents=t==='pan'?'none':'auto';for(const a of ['paint','box','source','erase','pan'])btn(a).setAttribute('aria-pressed',String(t===a));
  }
  // Find dense lines of warm display lettering and nearby light bylines.
  // Show editable bands before either worker is allowed to change pixels.
  function titleBands({width:w,height:h,data}){
   const bands=[],step=Math.max(2,Math.round(w*.01)),pad=Math.ceil(w*.021);
   function scan(y0,y1,light){
    const found=[];
    for(let y=y0;y<y1;y+=step){
     const hits=[];
     for(let x=Math.floor(w*.05);x<w*.95;x++){
      let n=0;
      for(let j=y;j<Math.min(y1,y+step);j++){
       const i=(j*w+x)*4,r=data[i],g=data[i+1],b=data[i+2];
       if(light?Math.min(r,g,b)>166&&Math.max(r,g,b)-Math.min(r,g,b)<68:r>146&&r-b>53&&g>b+9&&r>=g-8)n++;
      }
      if(n>=(light?1:Math.ceil(step*.45)))hits.push(x);
     }
     if(hits.length<w*(light ? .067 : .092))continue;
     let runs=[],run=[];
     for(const x of hits){
      if(run.length&&x-run[run.length-1]>w*.075){runs.push(run);run=[]}
      run.push(x);
     }
     runs.push(run);
     for(const r of runs){
      const left=r[0],right=r[r.length-1];
      if(r.length<w*(light ? .055 : .073)||right-left<w*.09)continue;
      if(light&&y>h*.8&&(left<w*.25||right>w*.75))continue;
      found.push([left-pad,y-pad,right-left+2*pad+1,step+2*pad]);
     }
    }
    return found;
   }
   const title=scan(0,Math.floor(h*.315),false);
   if(title.length<3)return [];
   bands.push(...title,...scan(0,Math.floor(h*.065),true),...scan(Math.floor(h*.94),h,true));
   return bands;
  }
  function fallback(){
   const bands=titleBands(base);
   if(!bands.length){hint.textContent='No se distingue un título cálido. Marca las letras con el pincel.';return}
   redo=[];strokes.push({bands});selectTool('paint');draw();
   hint.textContent='Selección aproximada para títulos amarillos o naranjas. Revisa los bordes y protege el dibujo con «Restar».';
  }
  // A red caption panel often extends well beyond the letters. Offer it separately.
  function captionBox({width:w,height:h,data},zones){
   const lines=zones.filter(([x,y,a])=>y>h*.68&&a>w*.22);
   if(!lines.length)return null;
   let l=w,r=0,t=h,b=0,rows=0;
   const start=Math.max(0,Math.floor(Math.min(...lines.map(z=>z[1]))-.03*h));
   const end=Math.min(h,Math.ceil(Math.max(...lines.map(z=>z[1]+z[3]))+.03*h));
   for(let y=start;y<end;y++){
    let first=w,last=0,count=0;
    for(let x=0;x<w;x++){
     const i=(y*w+x)*4;
     if(data[i]>110&&data[i]>data[i+1]*1.8&&data[i]>data[i+2]*1.6){
      first=Math.min(first,x);last=x;count++;
     }
    }
    if(count<w*.24||last-first<w*.35||last-first>w*.92)continue;
    rows++;l=Math.min(l,first);r=Math.max(r,last);t=Math.min(t,y);b=Math.max(b,y);
   }
   if(rows<h*.026||rows<(b-t)*.55||b-t>h*.23||r-l>w*.92)return null;
   const pad=Math.ceil(w*.017);
   return [l-pad,t-pad,r-l+pad*2,b-t+pad*2];
  }
  // Extend a dark masthead only when its two sides share a light, flat background.
  function emblemBands({width:w,height:h,data},zones){
   const zone=zones.find(([x,y,a,b])=>y<h*.16&&a>w*.47&&a<w*.79&&b>h*.1&&x>w*.12&&x+a<w*.9);
   if(!zone)return null;
   const [x,y,a,b]=zone,mid=y+Math.floor(b/2),step=Math.ceil(w*.04);
   const left=4*(w*mid+x-step),right=4*(w*mid+x+a+step);
   if([0,1,2].some(c=>data[left+c]<80||Math.abs(data[left+c]-data[right+c])>45))return null;
   const bottom=Math.min(h,y+b+Math.ceil(h*.065)),bands=[];
   const pad=Math.ceil(w*.013),threshold=(data[left]+data[left+1]+data[left+2])*.83;
   for(let u=x-step;u<=x+a+step;u++){
    let first=bottom,last=0;
    for(let v=Math.floor(h*.025);v<bottom;v++){
     const i=(v*w+u)*4,r=data[i],g=data[i+1],blue=data[i+2];
     if(v>y+b&&last>mid&&v-last>pad)break;
     if(v>mid&&g-r>43&&blue-r>45){last=Math.min(last,v-pad-2);break}
     if(r+g+blue<threshold&&(blue+22>=g||g<55)){first=Math.min(first,v);last=v}
    }
    if(last-first>b*.08&&u>=x-pad&&u<=x+a+pad){
     const start=Math.max(0,first-2*pad);
     const edge=(u<x+pad||u>x+a-pad)?pad:1;
     bands.push([u-edge,start,2*edge+1,last-start+pad]);
     if(first<mid)bands.push([u-pad,start,2*pad,mid-start]);
    }
   }
   return bands.length>a*.48?bands:null;
  }
  function suggest(){
   if(mode!=='mask')return;
   const w=base.width,h=base.height;
   show('busy','Buscando textos en este dispositivo…');
   btn('cancelAI').hidden=false;
   let task;
   const finish=boxes=>{
    if(task!==worker)return;
    clearTimeout(timer);task?.terminate();worker=null;btn('cancelAI').hidden=true;
    show('mask','');
    if(!boxes?.length){fallback();return}
    // Small type needs an extra outline. Keep the centre of the artwork untouched.
    const extra=Math.max(1,Math.round(w*.007));
    const zones=boxes.map(([x,y,a,b])=>{
     const inset=extra*(a>w*.32&&y<h*.3?2:1);
     return [x-inset,y-inset,a+2*inset,b+2*inset];
    });
    emblem=emblemBands(base,zones);banner=captionBox(base,zones);btn('banner').hidden=!banner;btn('emblem').hidden=!emblem;
    const warm=titleBands(base);
    // Keep fine credits and publisher marks missed by the text detector.
    const top=boxes.filter(([x,y,a])=>y<h*.3&&a>w*.32);
    if(top.length>=2){
     const footer=warm.filter(([x,y,a])=>y>h*.92&&a<w*.32);
     if(footer.length){
      const f=[Math.min(...footer.map(r=>r[0])),Math.min(...footer.map(r=>r[1])),0,0];zones.push(f);
      f[2]=Math.max(...footer.map(r=>r[0]+r[2]))-f[0];f[3]=Math.max(...footer.map(r=>r[1]+r[3]))-f[1];
     }
    }
    redo=[];
    for(const band of zones){
     const [x,y,a,b]=band;
     // Keep cool foreground silhouettes protruding into a large warm masthead.
     const cuts=[];
     if(y<h*.24&&a>w*.43&&b>h*.12&&warm.length){
      for(let u=Math.max(0,x);u<Math.min(w,x+a);u++){
       const end=Math.min(h,y+b);let v=end-1;
       for(;v>y+b*.60;v--){
        const i=4*(v*w+u),d=base.data;
        if(d[i+1]-d[i]<45||d[i+2]-d[i]<48)break;
       }
       if(end-v>extra*2)cuts.push([u,v,1,end-v]);
      }
     }
     strokes.push({bands:[band],cuts});
    }
    selectTool('paint');draw();
    hint.textContent=zones.length+' zonas sugeridas. «Restar» protege el dibujo. «Rectángulo» añade rótulos que falten.';
   };
   try{
    worker=null;task=worker=new Worker('poster-ai.js?v=20261219-ocr1');
    timer=setTimeout(()=>finish(null),65000);
    task.onerror=()=>finish(null);
    task.onmessage=({data})=>{if(worker!==task)return;if(data.progress)hint.textContent=data.progress;else finish(data.boxes)};
    const pixels=base.data.slice();
    task.postMessage({detect:true,pixels,w,h},[pixels.buffer]);
   }catch{worker=task;finish(null)}
  }
  function editor(){
   if(!base){
    const scale=Math.min(1,(sample?540:3840)/Math.max(pic.naturalWidth,pic.naturalHeight),Math.sqrt(8500000/(pic.naturalWidth*pic.naturalHeight)));
    mask.width=art.width=Math.round(pic.naturalWidth*scale);mask.height=art.height=Math.round(pic.naturalHeight*scale);
    ctx.drawImage(pic,0,0,art.width,art.height);base=ctx.getImageData(0,0,art.width,art.height);
    selectTool('paint');draw();
   }
   if(refined)ctx.putImageData(base,0,0);
   show('mask','Pulsa «Detectar textos» o marca un rótulo con «Rectángulo». Revisa las zonas rojas antes de reconstruir.');
  }
  function point(e){
   const b=mask.getBoundingClientRect();
   return [(e.clientX-b.left)*mask.width/b.width,(e.clientY-b.top)*mask.height/b.height];
  }
  function recover(pt){
   const [x,y]=pt,[a,b]=current.prev||pt;
   const radius=mask.width*Number(el('[type=range]').value)/200;
   const steps=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)/radius*2));
   ctx.save();ctx.beginPath();
   for(let j=1;j<=steps;j++){
    const u=a+(x-a)*j/steps,v=b+(y-b)*j/steps;
    ctx.moveTo(u+radius,v);ctx.arc(u,v,radius,0,Math.PI*2);
   }
   ctx.clip();ctx.drawImage(pic,0,0,art.width,art.height);ctx.restore();current.prev=pt;
  }
  mask.onpointerdown=e=>{
   if(current||!e.isPrimary)return;
   mask.setPointerCapture(e.pointerId);
   if(mode==='recover'){current={};recover(point(e));return}
   redo=[];current={box:tool==='box',points:[point(e)],width:mask.width*Number(el('[type=range]').value)/100,source:tool==='source',erase:tool==='erase'};
   strokes.push(current);draw();
  };
  mask.onpointermove=e=>{if(current&&e.isPrimary){if(mode==='recover')return recover(point(e));current.points.push(point(e));draw()}};
  mask.onlostpointercapture=()=>current=null;
  function preview(){
   const dpi=Math.round(Math.max(art.width*72/595.28,art.height*72/841.89));
   show('preview',sample?'Demo · Para descargar en JPG o PDF necesitas una membresía.':'Vista previa · '+art.width+' × '+art.height+' px · A4 a '+dpi+' ppp'+(dpi<150?' · Baja resolución. Para imprimir, usa una portada mayor.':''));
  }
  function cancelAI(){
   clearTimeout(timer);worker?.terminate();worker=null;btn('cancelAI').hidden=true;
   show('mask','Proceso cancelado. Conservas las marcas.');
  }
  function repair(ai=false){
   if(mode!=='mask')return;
   if(!ai&&art.width*art.height>4500000){hint.textContent='Para esta resolución utiliza «Reconstruir con IA».';return}
   if(ai&&!confirm('LaMa reconstruye solo las zonas rojas. Las muestras verdes se usan únicamente en el retoque rápido. La IA puede inventar detalles. La portada permanece en tu dispositivo. Se descargan hasta 118 MB de Hugging Face y jsDelivr y se guardan en este navegador si hay espacio. ¿Continuar?'))return;

   const w=art.width,h=art.height;
   const pixels=base.data.slice(),marks=brush.getImageData(0,0,w,h).data;
   show('busy','Reconstruyendo el fondo en este dispositivo…');
   const task=worker=new Worker(ai?'poster-ai.js?v=20261219-ocr1':'poster-repair.js?v=20261218-bg1');
   btn('cancelAI').hidden=false;
   worker.onerror=()=>{if(task!==worker)return;btn('cancelAI').hidden=true;worker.terminate();show('mask','No se pudo completar el retoque. Vuelve a intentarlo.')};
   worker.onmessage=({data})=>{
    if(task!==worker)return;
    if(data.progress){hint.textContent=data.progress;return}
    btn('cancelAI').hidden=true;
    worker.terminate();
    if(data.error)return show('mask',data.error);
    ctx.putImageData(new ImageData(data.pixels,w,h),0,0);
    if(sample){
     ctx.save();ctx.translate(w/2,h/2);ctx.rotate(-.45);ctx.textAlign='center';ctx.font='bold '+Math.round(w*.075)+'px system-ui';
     ctx.fillStyle='rgba(0,0,0,.4)';ctx.fillRect(-w*.5,-w*.08,w,w*.14);
     ctx.fillStyle='white';ctx.fillText('MI COMICTECA · DEMO',0,w*.016,w*.92);ctx.restore();
    }
    preview();
   };
   worker.postMessage({pixels,mask:marks,w,h},[pixels.buffer,marks.buffer]);
  }
  async function load(b){
   if(abort.signal.aborted)return;
   const url=URL.createObjectURL(b);urls.push(url);pic.src=url;await pic.decode();
   if(abort.signal.aborted)return;
   blob=b;ready=true;el('a').hidden=btn('local').hidden=true;
   show('view',dimensions());if(edit)editor();
  }
  const input=el('[type=file]');
  input.onchange=()=>{if(input.files[0])load(input.files[0]).catch(()=>hint.textContent='Elige una imagen válida.')};
  dlg.onclick=async e=>{
   const action=e.target.dataset.act;
   try{
    if(action==='wall'&&!sample&&ready&&window.MCEditions?.phase===3)MCWallpaper.open(mode==='preview'?art:pic);
    if(action==='issue'&&issue){dlg.close();issue.click();return}
    if(action==='close')dlg.close();
    if(action==='fit'||action==='plus'||action==='minus'){
     const x=(view.scrollLeft+view.clientWidth/2)/view.scrollWidth,y=(view.scrollTop+view.clientHeight/2)/view.scrollHeight;
     zoom=action==='fit'?1:Math.max(1,Math.min(5,zoom*(action==='plus'?1.5:1/1.5)));fit();
     view.scrollLeft=x*view.scrollWidth-view.clientWidth/2;view.scrollTop=y*view.scrollHeight-view.clientHeight/2;
    }
    if(sample&&['save','png','jpg','pdf'].includes(action))return;
    if(action==='account'&&sample){dlg.close();window.MiComictecaDemo.close();window.CommercialBilling.show();return}
    if(action==='original'){
     if(mode==='preview')show('before','Portada original');
     else show('view',dimensions());
    }
    if(action==='compare')preview();
    if(action==='local')input.click();
    if(action==='save'&&blob){
     const ext={'image/jpeg':'jpg','image/webp':'webp','image/png':'png','image/gif':'gif','image/avif':'avif'}[blob.type.split(';')[0]]||'img';
     download(blob,file+'.'+ext);
    }
    if(action==='recover'&&mode==='preview'&&!sample){
     backup=ctx.getImageData(0,0,art.width,art.height);brush.clearRect(0,0,mask.width,mask.height);
     show('recover','Pasa el pincel para recuperar detalles de la portada original. Evita las letras.');
    }
    if(mode==='recover'&&(action==='accept'||action==='reject')){
     if(action==='reject')ctx.putImageData(backup,0,0);
     backup=null;current=null;draw();preview();
    }
    if(action==='emblem'&&emblem){
     redo=[];strokes.push({bands:emblem});draw();hint.textContent='Emblema incluido. Usa «Restar» si el rojo toca el dibujo.';
    }
    if(action==='banner'&&banner){
     redo=[];strokes.push({bands:[banner]});draw();hint.textContent='Cartela incluida. Revisa los bordes antes de reconstruir.';
    }
    if(action==='refine'&&mode==='preview'&&!sample){
     base=ctx.getImageData(0,0,art.width,art.height);refined=true;banner=null;emblem=null;redo=[];strokes=[];selectTool('paint');draw();editor();
     hint.textContent='Pinta solo los restos sobre el póster. «Reiniciar» recupera la portada original.';
    }
    if(action==='restart'&&refined){
     base=null;banner=null;refined=false;redo=[];strokes=[];editor();
    }
    if(action==='edit'||action==='back')editor();
    if(action==='suggest')suggest();
    if(['paint','box','source','erase','pan'].includes(action)){
     selectTool(action);
     hint.textContent={box:'Arrastra de una esquina a otra para cubrir un rótulo, precio o código de barras.',paint:'Marca en rojo el texto sin tocar el dibujo.',source:'Pinta en verde una zona limpia cerca de cada texto. Por ejemplo, cielo arriba y edificios abajo.',erase:'Retira las marcas rojas o verdes para proteger el dibujo.',pan:'Desplázate por la portada ampliada.'}[action];
    }
    if(action==='undo'&&strokes.length){redo.push(strokes.pop());draw()}
    if(action==='redo'&&redo.length){strokes.push(redo.pop());draw()}
    if(action==='clear'){strokes.push({clear:true});redo=[];selectTool('paint');draw()}
    if(action==='apply'||action==='ai')repair(action==='ai');
    if(action==='cancelAI')cancelAI();
    if(action==='png'&&mode==='preview'){
     const png=await new Promise(resolve=>art.toBlob(resolve,'image/png'));
     if(!png)throw Error();
     download(png,file+'-poster.png');
    }
    if(action==='jpg'||action==='pdf'){
     const jpg=await new Promise(resolve=>art.toBlob(resolve,'image/jpeg',.97));
     if(!jpg)throw Error();
     download(action==='pdf'?await pdf(jpg,art.width,art.height):jpg,file+'-poster.'+action);
    }
   }catch{show(mode==='busy'?'mask':mode,'No se pudo completar la operación. Vuelve a intentarlo.')}
  };
  const observer=new ResizeObserver(fit);observer.observe(view);
  dlg.onclose=()=>{clearTimeout(timer);worker?.terminate();worker=null;abort.abort();observer.disconnect();urls.forEach(u=>URL.revokeObjectURL(u));dlg.remove();image.focus({preventScroll:true})};
  document.body.append(dlg);dlg.showModal();
  pic.onload=fit;show('view','Cargando portada…');
  if(sample){
   load(sample).catch(()=>show('busy','No se pudo leer la portada. Cierra el visor y elige otra imagen.'));
   return;
  }
  pic.src=src;
  imageBlob(src,abort.signal).then(load).catch(()=>{
   if(abort.signal.aborted)return;
   pic.src=src;btn('save').hidden=btn('edit').hidden=true;btn('local').hidden=false;
   if(/^https:\/\//.test(src)){el('a').href=src;el('a').hidden=false}
   hint.textContent='La fuente impide descargar la imagen aquí. Guarda el original y ábrelo con «Usar archivo».';
  });
 }
})();
