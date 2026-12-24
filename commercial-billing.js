'use strict';
/* Commercial account + billing UI. Test branch only. */
(function(){
 const SESSION='mc_supabase_session_v1';
 const cfg=()=>window.MI_COMICOTECA_CLOUD||{};
 // Persist a signed-in browser session across tabs/restarts; NEVER use the cached
 // user ID as authorization. Supabase must verify the bearer token and membership.
 function readSession(storage){try{return JSON.parse(storage.getItem(SESSION)||'null')}catch{return null}}
 function validSession(s){return !!(s?.user?.id&&/^[0-9a-f-]{36}$/i.test(s.user.id)&&typeof s.access_token==='string'&&s.access_token.length>0)}
 function getSession(){
  const stored=readSession(localStorage),tab=readSession(sessionStorage);
  const s=validSession(stored)?stored:validSession(tab)?tab:null;
  if(!s)return null;
  try{if(!validSession(tab)||tab.user.id!==s.user.id||tab.access_token!==s.access_token)sessionStorage.setItem(SESSION,JSON.stringify(s))}catch(_){}
  try{if(!validSession(stored))localStorage.setItem(SESSION,JSON.stringify(s))}catch(_){}
  return s;
 }
 function setSession(s){
  if(s&&!validSession(s))throw Error('La respuesta de autenticación no contiene una sesión válida');
  for(const storage of [sessionStorage,localStorage]){
   try{if(s)storage.setItem(SESSION,JSON.stringify(s));else storage.removeItem(SESSION)}catch(_){}
  }
 }
 // A sign-out or account switch in another tab must never leave the previous
 // account's IndexedDB selected in this tab.
 window.addEventListener('storage',e=>{
  if(e.key!==SESSION)return;
  const stored=readSession(localStorage),tab=readSession(sessionStorage);
  if(stored?.user?.id!==tab?.user?.id){
   try{sessionStorage.removeItem(SESSION)}catch(_){}
   location.reload();
  }else if(validSession(stored)){
   try{sessionStorage.setItem(SESSION,JSON.stringify(stored))}catch(_){}
  }
 });
 async function auth(path,opt={}){const c=cfg(),h=new Headers(opt.headers||{});h.set('apikey',c.publishableKey);const response=await fetch(c.url+path,{...opt,headers:h});
  if(response.status===402)throw Error('El servicio está temporalmente limitado. Inténtalo más tarde. No necesitas cambiar tu contraseña.');
  return response}
 function accountMessage(error,fallback){
  const reason=String(error?.message||'');
  if(/invalid login credentials|invalid credentials/i.test(reason))return 'El correo o la contraseña no son correctos.';
  if(/email not confirmed/i.test(reason))return 'Confirma tu correo para entrar.';
  if(/already registered/i.test(reason))return 'Este correo ya tiene cuenta. Inicia sesión.';
  if(/too many requests|rate limit/i.test(reason))return 'Espera unos minutos antes de volver a intentarlo.';
  if(/failed to fetch|networkerror/i.test(reason))return 'Comprueba tu conexión y vuelve a intentarlo.';
  if(['Introduce tu email y contraseña para entrar.','Introduce un correo electrónico válido antes de crear la cuenta.','La contraseña debe tener al menos 6 caracteres.'].includes(reason))return reason;
  return fallback;
 }
 async function signIn(email,password){email=String(email||'').trim();password=String(password||'');if(!email||!password)throw Error('Introduce tu email y contraseña para entrar.');const r=await auth('/auth/v1/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.msg||j.message||j.error_description||'No se pudo iniciar sesión');setSession(j);location.reload();return j}
 async function signUp(email,password){email=String(email||'').trim();password=String(password||'');if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Introduce un correo electrónico válido antes de crear la cuenta.');if(password.length<6)throw Error('La contraseña debe tener al menos 6 caracteres.');const r=await auth('/auth/v1/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.msg||j.message||j.error_description||'No se pudo crear la cuenta');if(j.access_token){setSession(j);location.reload()}return j}
 // Supabase Auth returns HTTP 403 (bad_jwt), not just 401, for an expired JWT.
 // Refresh shortly BEFORE expiry to avoid showing an empty catalog during login.
 function tokenExpiresSoon(session){
  let expires=Number(session?.expires_at)||0;
  if(!expires){
   try{
    const payload=session?.access_token?.split('.')[1];
    if(payload&&typeof atob==='function')expires=Number(JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/'))).exp)||0;
   }catch(_){}
  }
  return expires>0&&expires*1000<=Date.now()+60000;
 }
 let refreshInFlight=null;
 async function renewSession(expected){
  if(refreshInFlight)return refreshInFlight;
  refreshInFlight=(async()=>{
   const latest=getSession();
   if(latest?.user?.id!==expected.user.id)throw Error('Ha cambiado la cuenta durante la renovación de sesión.');
   if(latest.access_token!==expected.access_token)return latest;
   if(!expected.refresh_token)throw Error('Tu sesión ha caducado. Inicia sesión de nuevo; tus datos no se han borrado.');
   const response=await auth('/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:expected.refresh_token})});
   if(!response.ok){
    // Another tab may have rotated this refresh token moments earlier.
    const newer=readSession(localStorage);
    if(validSession(newer)&&newer.user.id===expected.user.id&&newer.access_token!==expected.access_token)return newer;
    throw Error('No se ha podido renovar la sesión. Inicia sesión de nuevo; no se ha borrado la colección.');
   }
   const refreshed=await response.json();
   if(!validSession(refreshed)||refreshed.user.id!==expected.user.id)throw Error('Renovación con identidad distinta: acceso bloqueado.');
   setSession(refreshed);
   return refreshed;
  })();
  try{return await refreshInFlight}finally{refreshInFlight=null}
 }
 async function refreshSession(){
  const s=getSession();
  if(!s)return null;
  return renewSession(s);
 }
 async function currentUser(){
  const s=getSession();if(!s?.access_token)return null;
  const userRequest=token=>auth('/auth/v1/user',{headers:{Authorization:'Bearer '+token}});
  // If the JWT is known to expire, refresh first: otherwise GoTrue can answer
  // 403 bad_jwt and the screen previously failed permanently at each login.
  const active=tokenExpiresSoon(s)?await renewSession(s):s;
  let response=await userRequest(active.access_token);
  if(response.status===401||response.status===403){
   // One controlled refresh also handles the Auth 403/bad_jwt response when
   // expires_at is absent or incorrect. NEVER retry a failed identity check
   // indefinitely, bypass RLS or clear the account's IndexedDB.
   const refreshed=await renewSession(active);
   response=await userRequest(refreshed.access_token);
  }
  if(!response.ok)throw Error('No se puede comprobar tu cuenta ahora mismo (HTTP '+response.status+'). Inicia sesión de nuevo desde Cuenta / Suscripción. Ningún dato local se ha eliminado.');
  const user=await response.json();
  if(user?.id!==s.user.id)throw Error('La identidad autenticada no coincide con la colección local.');
  return user;
 }
 async function checkout(){const c=cfg(),s=getSession();if(!s?.access_token)throw Error('Inicia sesión antes de suscribirte.');const r=await fetch(c.url+'/functions/v1/create-checkout-session',{method:'POST',headers:{apikey:c.publishableKey,Authorization:'Bearer '+s.access_token,'Content-Type':'application/json'},body:JSON.stringify({price_id:'price_1UWDPyPelYDWaNXHmtO8IZhJ',success_url:location.origin+location.pathname+'?checkout=success',cancel_url:location.origin+location.pathname+'?checkout=cancelled'})});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||j.message||'No se pudo abrir Stripe Checkout');if(!j.url)throw Error('Stripe no devolvió la URL de Checkout');if(j.livemode!==true)throw Error('Stripe no ha confirmado el modo real; operación detenida.');const checkoutUrl=new URL(j.url);if(checkoutUrl.protocol!=='https:'||!['checkout.stripe.com','checkout.stripe.dev'].includes(checkoutUrl.hostname))throw Error('Destino de pago no válido');location.assign(checkoutUrl.href)}
 async function membershipRequest(method='GET',payload){const c=cfg(),session=getSession();if(!session?.access_token)throw Error('Inicia sesión para gestionar la baja');const response=await fetch(c.url+'/functions/v1/manage-membership',{method,headers:{apikey:c.publishableKey,Authorization:'Bearer '+session.access_token,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(payload)}:{})});const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'No se ha podido gestionar la membresía');return data}
 function modal(){let el=document.getElementById('commercialAccountModal');if(el)return el;el=document.createElement('div');el.id='commercialAccountModal';el.style.cssText='position:fixed;inset:0;background:#000c;z-index:100000;display:none;align-items:center;justify-content:center;padding:20px';el.innerHTML='<div style="max-width:520px;width:100%;background:#071321;border:1px solid #28445e;border-radius:18px;padding:24px;color:#fff;box-shadow:0 24px 70px #0008;max-height:calc(100dvh - 36px);overflow-y:auto;box-sizing:border-box"><h2 style="margin:0 0 8px">MI COMICTECA</h2><p style="color:#b9c7d5;margin-top:0">Cuenta y membresía · 9,99 € / mes</p><div id="cbLoggedOut"><input id="cbEmail" type="email" autocomplete="email" placeholder="Email" style="width:100%;box-sizing:border-box;margin:5px 0;padding:11px"><input id="cbPass" type="password" autocomplete="current-password" placeholder="Contraseña" style="width:100%;box-sizing:border-box;margin:5px 0;padding:11px"><button id="cbLogin" class="btn primary">Entrar</button> <button id="cbSignup" class="btn">Crear cuenta</button></div><div id="cbLoggedIn" style="display:none"><div id="cbUser" style="margin:12px 0;color:#b9c7d5"></div><button id="cbSubscribe" class="btn primary">Suscribirme · 9,99 €/mes</button> <button id="cbLogout" class="btn">Cerrar sesión</button> <button id="cbCancel" class="btn" type="button" style="display:none;color:#f9c2c2;border:1px solid #914b4b;background:#2b1a27">Darse de baja</button> <button id="cbResend" class="btn" type="button" style="display:none;background:#103c51;color:#ccf0fa;border:1px solid #22617d">Reenviar confirmación</button><div id="cbMemberInfo" style="font-size:12px;color:#b9c7d5;margin:10px 0 0"></div><div id="cbCancelPanel" style="display:none;margin-top:14px;padding:14px;background:#101e30;border:1px solid #354a62;border-radius:12px"><h3 style="font-size:16px;margin:0 0 8px">Solicitar baja de la membresía</h3><p style="color:#c7d5e4;font-size:13px;line-height:1.5">Se desactivará la renovación automática. Mantendrás el acceso hasta la fecha de finalización del periodo pagado. No se elimina tu colección ni se genera un reembolso automático.</p><div id="cbCancelDate" style="color:#7fe1f8;font-weight:700;font-size:13px;margin:10px 0"></div><label for="cbCancelReason" style="display:block;font-size:12px">Motivo (opcional)</label><select id="cbCancelReason" style="width:100%;background:#0a1523;color:#eff8ff;border:1px solid #49617c;border-radius:7px;padding:8px;margin:5px 0 12px"><option value="">Prefiero no indicarlo</option><option value="precio">Precio demasiado alto</option><option value="poco_uso">No la utilizo suficientemente</option><option value="faltan_funciones">Faltan funcionalidades</option><option value="problemas_tecnicos">Problemas técnicos</option><option value="complejidad">Me resulta complicada</option><option value="alternativa">Utilizo otra alternativa</option><option value="otros">Otro motivo</option></select><label for="cbCancelComment" style="display:block;font-size:12px">Comentario (opcional)</label><textarea id="cbCancelComment" maxlength="400" rows="2" placeholder="Ayúdanos a mejorar" style="box-sizing:border-box;width:100%;background:#0a1523;color:#eff8ff;border:1px solid #49617c;border-radius:7px;padding:8px;resize:vertical;margin:5px 0 12px"></textarea><label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.5"><input id="cbCancelConfirmCheck" type="checkbox" style="margin-top:4px"> <span>Confirmo que quiero darme de baja y detener las próximas renovaciones.</span></label><div style="display:flex;flex-wrap:wrap;gap:9px;margin-top:15px"><button id="cbConfirmCancellation" class="btn" type="button" disabled style="background:#842c3c;color:white;border-color:#a34b5b">Confirmar baja</button><button id="cbCancelBack" class="btn" type="button">Volver</button></div></div></div><div id="cbState" role="status" aria-live="polite" style="min-height:22px;margin:14px 0;color:#b9c7d5;line-height:1.55"></div><div style="font-size:12px;margin-bottom:12px;color:#b9c7d5">¿Necesitas ayuda? <a href="mailto:contacto@micomicteca.es?subject=Baja%20de%20membres%C3%ADa%20-%20MI%20COMICTECA" style="color:#77dcfa;text-decoration:underline">contacto@micomicteca.es</a></div><button id="cbClose" class="btn">Cerrar</button></div>';document.body.appendChild(el);
 const state=el.querySelector('#cbState'),out=el.querySelector('#cbLoggedOut'),inn=el.querySelector('#cbLoggedIn'),usr=el.querySelector('#cbUser');
 async function refresh(){const u=await currentUser();out.style.display=u?'none':'block';inn.style.display=u?'block':'none';usr.textContent=u?'Sesión: '+(u.email||u.id):'';const subscribe=el.querySelector('#cbSubscribe'),cancelBtn=el.querySelector('#cbCancel'),resendBtn=el.querySelector('#cbResend'),memberInfo=el.querySelector('#cbMemberInfo');cancelBtn.style.display='none';resendBtn.style.display='none';memberInfo.textContent='';if(u){try{const e=await entitlement();subscribe.style.display=e.state==='active'?'none':'';if(e.state==='active'){state.textContent='Membresía activa. Ya puedes utilizar MI COMICTECA.';try{const subscription=await membershipRequest();if(subscription.cancel_at_period_end){memberInfo.textContent='Baja confirmada en Stripe. Acceso hasta el '+subscription.period_end_label+'. No habrá más renovaciones. '+(subscription.email_status==='sent'?'Correo de confirmación enviado.':'Correo de confirmación pendiente de envío.');if(subscription.email_status!=='sent'&&subscription.email_service_configured)resendBtn.style.display='';}else{cancelBtn.style.display='';memberInfo.textContent='Renovación activa. Periodo vigente hasta el '+subscription.period_end_label+'.'}}catch(err){cancelBtn.style.display='';memberInfo.textContent='No se ha podido consultar la próxima fecha de renovación; comprueba el estado en Stripe o contacta con soporte.'}}else{el.querySelector('#cbCancelPanel').style.display='none'}}catch(_){subscribe.style.display='none';state.textContent='No se pudo verificar tu membresía. Actualiza la página antes de intentar contratar.'}}return u}
 el.querySelector('#cbLogin').onclick=async()=>{try{state.textContent='Entrando…';await signIn(el.querySelector('#cbEmail').value,el.querySelector('#cbPass').value);state.textContent='Sesión iniciada.';await refresh()}catch(e){state.textContent=accountMessage(e,'No se pudo iniciar sesión. Inténtalo de nuevo más tarde.')}};
 el.querySelector('#cbSignup').onclick=async()=>{try{state.textContent='Creando cuenta…';const j=await signUp(el.querySelector('#cbEmail').value,el.querySelector('#cbPass').value);state.textContent=j.access_token?'Cuenta creada. Ya puedes continuar con tu membresía.':'Cuenta creada. 1) Abre tu correo y busca el mensaje de confirmación (revisa Spam). 2) Pulsa el enlace del correo. 3) Vuelve aquí y pulsa «Entrar». No tienes que crear otra cuenta ni escribir de nuevo el email.';await refresh()}catch(e){state.textContent=accountMessage(e,'No se pudo crear la cuenta. Inténtalo de nuevo más tarde.')}};
 el.querySelector('#cbSubscribe').onclick=async()=>{try{state.textContent='Abriendo el pago…';const btn=el.querySelector('#cbSubscribe');btn.disabled=true;try{await checkout()}finally{btn.disabled=false}}catch(e){state.textContent='No se pudo abrir el pago. Vuelve a intentarlo.'}};
 const cancelPanel=el.querySelector('#cbCancelPanel');
 el.querySelector('#cbCancel').onclick=async()=>{state.textContent='Consultando la suscripción…';try{const subscription=await membershipRequest();if(subscription.cancel_at_period_end){state.textContent='Tu baja ya está programada para el '+subscription.period_end_label+'. No habrá nuevas renovaciones.';await refresh();return}el.querySelector('#cbCancelDate').textContent='Acceso disponible hasta: '+subscription.period_end_label;cancelPanel.style.display='block';state.textContent='Revisa las condiciones antes de confirmar.'}catch(err){state.textContent='No se pudo consultar la suscripción. Inténtalo de nuevo.'}};
 el.querySelector('#cbResend').onclick=async()=>{const btn=el.querySelector('#cbResend');btn.disabled=true;state.textContent='Comprobando el correo de confirmación…';try{const result=await membershipRequest('POST',{action:'resend_confirmation',confirm:true});if(result.email_sent){state.textContent='Confirmación enviada al correo de tu cuenta.';await refresh()}else state.textContent='Stripe mantiene la baja confirmada, pero el correo sigue pendiente. Puedes escribir a contacto@micomicteca.es.'}catch(err){state.textContent='No hemos podido reenviar el correo. Inténtalo más tarde.'}finally{btn.disabled=false}};
 el.querySelector('#cbCancelConfirmCheck').onchange=()=>{el.querySelector('#cbConfirmCancellation').disabled=!el.querySelector('#cbCancelConfirmCheck').checked};
 el.querySelector('#cbCancelBack').onclick=()=>{cancelPanel.style.display='none';el.querySelector('#cbCancelConfirmCheck').checked=false;el.querySelector('#cbConfirmCancellation').disabled=true};
 el.querySelector('#cbConfirmCancellation').onclick=async()=>{const check=el.querySelector('#cbCancelConfirmCheck'),btn=el.querySelector('#cbConfirmCancellation');if(!check.checked)return;btn.disabled=true;state.textContent='Confirmando la baja en Stripe…';try{const result=await membershipRequest('POST',{action:'cancel',confirm:true,reason:el.querySelector('#cbCancelReason').value,comment:el.querySelector('#cbCancelComment').value});if(!result.cancelled)throw Error('Stripe todavía no ha confirmado la baja');cancelPanel.style.display='none';check.checked=false;await refresh();state.textContent='Baja confirmada en Stripe. No habrá más renovaciones y podrás acceder hasta el '+result.period_end_label+'. '+(result.email_sent?'Correo de confirmación enviado.':'El correo sigue pendiente de envío. Para cualquier consulta, escribe a contacto@micomicteca.es.')}catch(err){state.textContent='No se ha completado la baja. Revisa tu suscripción antes de volver a intentarlo.'}finally{btn.disabled=!check.checked}};
 el.querySelector('#cbLogout').onclick=()=>{setSession(null);location.reload()};el.querySelector('#cbClose').onclick=()=>el.style.display='none';el._refresh=refresh;return el}
 async function show(){
  const el=modal();el.style.display='flex';el.querySelector('#cbState').textContent='';
  try{await el._refresh()}catch(e){
   // A revoked/expired refresh token must not prevent re-authentication.
   // Show the login form without removing the locally cached collection.
   el.querySelector('#cbLoggedOut').style.display='block';
   el.querySelector('#cbLoggedIn').style.display='none';
   el.querySelector('#cbState').textContent='Vuelve a entrar con tu correo y contraseña. Tu colección no se ha borrado.';
  }
 }
 function addButton(){const nav=document.querySelector('.nav');if(!nav||document.getElementById('commercialAccountBtn'))return;const b=document.createElement('button');b.id='commercialAccountBtn';b.type='button';b.textContent='Cuenta / Suscripción';b.onclick=show;nav.appendChild(b)}
 // Fail closed: a local IndexedDB cache is not proof of entitlement.
 async function entitlement(){
  const u=await currentUser();if(!u)return {state:'guest'};
  const session=getSession(),c=cfg();
  const r=await fetch(c.url+'/rest/v1/profiles?id=eq.'+encodeURIComponent(u.id)+'&select=membership_active,membership_valid_until,role',{headers:{apikey:c.publishableKey,Authorization:'Bearer '+session.access_token,Accept:'application/json'}});
  if(!r.ok)throw Error('No se pudo comprobar la membresía');
  const rows=await r.json(),p=rows[0];if(!p)return {state:'inactive'};
  const active=p.role==='admin'||(p.membership_active===true&&(!p.membership_valid_until||Date.parse(p.membership_valid_until)>Date.now()));
  return {state:active?'active':'inactive'};
 }
 function accessScreen(state){
  let gate=document.getElementById('mcAccessGate');
  if(state==='active'){gate?.remove();document.body.classList.add('mc-access-ready');return}
  if(!gate){gate=document.createElement('div');gate.id='mcAccessGate';document.body.appendChild(gate)}
  document.body.classList.add('mc-access-ready');
  if(state==='guest'){
   gate.innerHTML=`<div class="mc-landing">
    <header class="mc-landing-header"><img src="mi-comicteca-logo.svg?v=20261110-joined" alt="MI COMICTECA"><nav><a href="#mc-features">Funciones</a><a href="#mc-how">Cómo funciona</a><a href="#mc-plan">Membresía</a></nav><button class="btn mc-landing-login" data-mc-account>Entrar</button></header>
    <main>
     <section class="mc-hero"><div class="mc-hero-copy"><span class="mc-eyebrow">TU COLECCIÓN, ORGANIZADA</span><h1>Todos tus cómics.<br><em>Un universo: MI COMICTECA.</em></h1><p>Tu colección, por fin bajo control. Descubre qué números tienes y cuáles te faltan, evita compras duplicadas y organiza todos tus cómics desde un mismo lugar.</p><div class="mc-hero-actions"><button class="btn primary" data-mc-account>Crear mi cuenta</button><a class="mc-text-link" href="#mc-features">Descubrir MI COMICTECA ↓</a></div><div class="mc-hero-tags"><span>Control de números pendientes</span><span>Evita duplicados</span><span>Importación desde Excel</span></div></div><div class="mc-hero-art"><img src="mi-comicteca-logo.svg?v=20261110-joined" alt="Logotipo de MI COMICTECA"><div>Tu universo del cómic, en orden.</div></div></section>
     <section id="mc-features" class="mc-landing-section"><span class="mc-eyebrow">TODO EN UN MISMO SITIO</span><h2>Todo lo que necesitas para disfrutar de tu colección</h2><div class="mc-feature-grid">
      <article><span class="mc-feature-icon">▦</span><h3>Mi catálogo</h3><p>Registra tus ejemplares y consulta sus fichas con editorial, cabecera, volumen y número.</p></article>
      <article><span class="mc-feature-icon">▤</span><h3>Colecciones</h3><p>Organiza tus series por editorial y edición, y sigue qué números tienes.</p></article>
      <article><span class="mc-feature-icon">☆</span><h3>Lista de deseos</h3><p>Guarda los cómics que buscas para completar tus colecciones.</p></article>
      <article><span class="mc-feature-icon">▧</span><h3>Portadas</h3><p>Gestiona las imágenes asociadas a tus fichas y localiza las que faltan.</p></article>
      <article><span class="mc-feature-icon">✦</span><h3>Novedades editoriales</h3><p>Consulta los lanzamientos de las principales editoriales de los dos últimos meses y prepara fichas para tu colección o wishlist.</p></article>
      <article><span class="mc-feature-icon">◫</span><h3>Panel de control</h3><p>Consulta el estado de tu colección mediante resúmenes e indicadores.</p></article>
      <article><span class="mc-feature-icon">⇧</span><h3>Importación y copias</h3><p>Incorpora registros desde Excel, CSV o JSON y exporta tus datos.</p></article>
     </div></section>
     <section id="mc-how" class="mc-landing-section mc-how"><span class="mc-eyebrow">EMPEZAR ES SENCILLO</span><h2>Tu colección, paso a paso</h2><div class="mc-how-grid"><div><b>01</b><h3>Crea tu cuenta</h3><p>Regístrate con tu correo y accede a tu espacio personal.</p></div><div><b>02</b><h3>Activa tu membresía</h3><p>Contrata el acceso desde tu cuenta.</p></div><div><b>03</b><h3>Organiza tus cómics</h3><p>Añade fichas, importa tu colección y consulta tus series.</p></div></div></section>
     <section id="mc-plan" class="mc-landing-section mc-plan"><div><span class="mc-eyebrow">MI COMICTECA</span><h2>Tu colección merece su espacio. Tú tienes el control.</h2><p>Acceso mediante suscripción mensual. La membresía se activa tras la confirmación del pago.</p></div><div class="mc-plan-card"><span>Membresía mensual</span><strong>9,99 € <small>/ mes</small></strong><p>Gestión de colecciones, wishlist, novedades editoriales, importación, portadas y copias de seguridad.</p><button class="btn primary" data-mc-account>Crear cuenta y continuar</button></div></section>
    </main><footer class="mc-landing-footer"><img src="mi-comicteca-logo.svg?v=20261110-joined" alt=""><span>MI COMICTECA · Tu colección, a tu manera.</span></footer>
   </div>`;
   gate.querySelectorAll('[data-mc-account]').forEach(b=>b.addEventListener('click',show));
   return;
  }
  const title=state==='inactive'?'Tu colección está lista para empezar':'Estamos verificando tu acceso';
  const desc=state==='inactive'?'Activa tu membresía para acceder a tu colección y comenzar a organizar tus cómics.':'No podemos comprobar tu acceso ahora mismo. Inténtalo de nuevo desde tu cuenta.';
  gate.innerHTML='<div class="mc-gate-simple"><img src="mi-comicteca-logo.svg?v=20261110-joined" alt="MI COMICTECA"><h1>'+title+'</h1><p>'+desc+'</p><button class="btn primary" data-mc-account>Cuenta y membresía</button></div>';
  gate.querySelector('[data-mc-account]').onclick=show;
 }

 async function verifyAccess(){
  if(new URLSearchParams(location.search).get('modo')==='prueba-importacion')return;
  accessScreen('checking');
  try{const e=await entitlement();accessScreen(e.state)}catch(err){console.warn('Membership check:',err);accessScreen('error')}
 }
 document.addEventListener('DOMContentLoaded',()=>{addButton();verifyAccess();const q=new URLSearchParams(location.search).get('checkout');if(q==='success')setTimeout(async()=>{try{const e=await entitlement();if(e.state==='active'){accessScreen('active');await show();document.querySelector('#cbState').textContent='Pago confirmado por Stripe. Tu membresía MI COMICTECA está activa. Pulsa Cerrar para empezar.'}else{await show();document.querySelector('#cbState').textContent='Stripe ha devuelto el proceso de pago. Estamos verificando la activación de tu membresía. No vuelvas a pagar; actualiza la página en unos instantes.'}}catch(_){await show();document.querySelector('#cbState').textContent='Estamos comprobando la confirmación del pago. No vuelvas a pagar; actualiza la página en unos instantes.'}},300);if(q==='cancelled')setTimeout(()=>{show();document.querySelector('#cbState').textContent='Checkout cancelado. No se ha realizado ningún cobro.'},300)});
 window.CommercialBilling={show,signIn,signUp,currentUser,refreshSession,checkout};
})();