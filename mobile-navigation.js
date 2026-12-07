'use strict';
/* Control móvil independiente de las funciones de navegación existentes. */
(function(){
  const sidebar=document.querySelector('.side');
  const nav=sidebar?.querySelector('.nav');
  if(!sidebar||!nav)return;
  if(document.getElementById('mcMobileMenuToggle'))return;
  const toggle=document.createElement('button');
  toggle.id='mcMobileMenuToggle';
  toggle.type='button';
  toggle.className='mc-mobile-menu-toggle';
  toggle.setAttribute('aria-label','Abrir menú de navegación');
  toggle.setAttribute('aria-controls','mcMobileNav');
  toggle.setAttribute('aria-expanded','false');
  toggle.innerHTML='<span class="mc-menu-symbol" aria-hidden="true">☰</span><span class="mc-menu-label">Menú</span>';
  nav.id='mcMobileNav';
  sidebar.insertBefore(toggle,nav);
  const close=()=>{
    nav.classList.remove('mc-mobile-nav-open');
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-label','Abrir menú de navegación');
    toggle.querySelector('.mc-menu-symbol').textContent='☰';
  };
  const open=()=>{
    nav.classList.add('mc-mobile-nav-open');
    nav.scrollTop=0;
    toggle.setAttribute('aria-expanded','true');
    toggle.setAttribute('aria-label','Cerrar menú de navegación');
    toggle.querySelector('.mc-menu-symbol').textContent='×';
  };
  toggle.addEventListener('click',()=>nav.classList.contains('mc-mobile-nav-open')?close():open());
  // Mobile shortcuts delegate to the original navigation, preserving all access checks.
  const bar=document.createElement('div');
  bar.className='mc-mobile-quicknav';
  bar.setAttribute('role','navigation');
  bar.setAttribute('aria-label','Accesos rápidos');
  const items=[['dashboard','⌂','Inicio'],['catalog','⌕','Buscar'],['scanner','▥','Escanear'],['wishlist','♡','Wishlist'],['more','☰','Más']];
  const buttons=new Map();
  for(const [key,symbol,label] of items){
    const button=document.createElement('button');
    button.type='button';
    const icon=document.createElement('span');
    icon.className='mc-quicknav-icon';icon.setAttribute('aria-hidden','true');icon.textContent=symbol;
    const caption=document.createElement('span');caption.textContent=label;
    button.append(icon,caption);
    if(key==='more'){button.setAttribute('aria-controls','mcMobileNav');button.setAttribute('aria-expanded','false');}
    button.addEventListener('click',()=>{
      if(key==='more'){toggle.click();return;}
      close();
      const original=nav.querySelector('button[data-v="'+key+'"]');
      if(original&&!original.disabled)original.click();
    });
    buttons.set(key,button);bar.append(button);
  }
  sidebar.append(bar);
  const refresh=()=>{
    for(const [key,button] of buttons){
      if(key==='more'){button.setAttribute('aria-expanded',toggle.getAttribute('aria-expanded')||'false');continue;}
      const original=nav.querySelector('button[data-v="'+key+'"]');
      button.disabled=!original||original.disabled||original.hidden||original.classList.contains('hidden')||original.style.display==='none';
      if(original?.classList.contains('active'))button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
  };
  new MutationObserver(refresh).observe(nav,{subtree:true,childList:true,attributes:true,attributeFilter:['class','disabled','hidden','style']});
  new MutationObserver(refresh).observe(toggle,{attributes:true,attributeFilter:['aria-expanded']});
  refresh();
  // Event delegation also closes the menu for dynamically added account buttons.
  nav.addEventListener('click',e=>{
    if(e.target.closest('button'))close();
  });
  document.addEventListener('click',e=>{
    if(nav.classList.contains('mc-mobile-nav-open')&&!sidebar.contains(e.target))close();
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&nav.classList.contains('mc-mobile-nav-open')){close();toggle.focus()}
  });
  window.addEventListener('resize',()=>{
    if(window.innerWidth>680&&nav.classList.contains('mc-mobile-nav-open'))close();
  });
})();
