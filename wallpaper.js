'use strict';
(()=>{
 function open(pic){
  const d=document.createElement('dialog');d.id='mcWall';d.setAttribute('aria-label','Fondo de pantalla');
  d.innerHTML=`<header><strong>Fondo de pantalla</strong><button class="btn" aria-label="Cerrar fondo">×</button></header>
   <div class="edBody"><canvas></canvas><label>Formato<select><option value="1080,2400">Móvil · 1080 × 2400</option><option value="1080,1920">Móvil · 1080 × 1920</option><option value="2048,2732">Tableta · 2048 × 2732</option><option value="1920,1080">Ordenador · 1920 × 1080</option><option value="2560,1440">Ordenador · 2560 × 1440</option></select></label>
   <label>Encuadre<select><option>Portada completa · fondo difuminado</option><option>Portada completa · fondo oscuro</option><option>Rellenar pantalla con recorte</option></select></label>
   <label>Posición<input type="range" min="0" max="100" value="50"></label>
   <button class="btn primary" data-save>Descargar JPG</button><small role="status">La nitidez depende de la imagen original.</small></div>`;
  const c=d.querySelector('canvas'),ctx=c.getContext('2d'),[size,style]=d.querySelectorAll('select'),pos=d.querySelector('input'),save=d.querySelector('[data-save]');
  function render(){
   const [w,h]=size.value.split(',').map(Number),ratio=pos.value/100,fill=style.selectedIndex===2;
   c.width=w;c.height=h;ctx.fillStyle='#061123';ctx.fillRect(0,0,w,h);
   const iw=pic.naturalWidth||pic.width,ih=pic.naturalHeight||pic.height;
   function draw(k,offset){const a=iw*k,b=ih*k;ctx.drawImage(pic,(w-a)*offset,(h-b)*offset,a,b)}
   const max=Math.max(w/iw,h/ih),min=Math.min(w/iw,h/ih);
   if(!style.selectedIndex){
    ctx.save();ctx.filter='blur(36px) brightness(50%)';draw(max*1.25,.5);ctx.restore();
   }
   draw(fill?max:min,ratio);
  }
  d.oninput=render;d.querySelector('button').onclick=()=>d.close();d.onclose=()=>d.remove();
  save.onclick=()=>{
   c.toBlob(b=>{
    if(!b){d.querySelector('small').textContent='Prueba un tamaño menor.';return}
    const a=document.createElement('a');a.download='MiComicteca-'+c.width+'x'+c.height+'.jpg';a.href=URL.createObjectURL(b);d.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   },'image/jpeg',.95);
  };
  document.body.append(d);d.showModal();render();
 }
 window.MCWallpaper={open};
})();
