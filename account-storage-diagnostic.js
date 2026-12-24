'use strict';
/* Fail-visible diagnostic for the account-scoped IndexedDB selection.
 * Read-only: does not create, delete, migrate, or open another user's database.
 * Prevents a missing tab session from masquerading as a deleted collection.
 */
(function(){
 if(new URLSearchParams(location.search).get('modo')==='prueba-importacion')return;
 const SESSION='mc_supabase_session_v1';
 function account(){for(const s of [localStorage,sessionStorage]){try{const v=JSON.parse(s.getItem(SESSION)||'null');if(v?.user?.id&&v?.access_token)return v.user.id}catch(_){}}return null}
 async function inspect(){
  // Never cover the login/retry buttons with a second owner diagnostic.
  // Account recovery already reports its own error with safe login actions.
  if(window.MC_CATALOG_BOOT_PENDING===true||document.getElementById('mc-catalog-startup-status'))return;
  if(typeof DBN!=='string'||typeof allStore!=='function')return;
  const uid=account(),current=DBN;
  let count=null;try{count=(await allStore('comics')).length}catch(_){}
  if(uid&&current==='comicteca-user-'+uid&&count>0)return;
  let databases=[];
  try{if(typeof indexedDB.databases==='function')databases=(await indexedDB.databases()).map(x=>x.name).filter(x=>x?.startsWith('comicteca-'))}catch(_){}
  const other=databases.filter(n=>n!==current&&n.startsWith('comicteca-user-'));
  const ownerNeedsRecovery=uid==='0bcbe06d-263d-4ac1-a516-355d27d417f1'&&count===0;
  const suspicious=!uid||!current.startsWith('comicteca-user-')||(count===0&&other.length>0)||ownerNeedsRecovery;
  if(!suspicious)return;
  const old=document.getElementById('mc-storage-account-warning');if(old)old.remove();
  const el=document.createElement('aside');el.id='mc-storage-account-warning';el.setAttribute('role','alert');
  el.style.cssText='position:fixed;z-index:2147483640;top:8px;left:50%;transform:translateX(-50%);width:min(620px,calc(100vw - 24px));background:#422b13;color:#fff;border:2px solid #ffc66c;border-radius:10px;padding:12px 16px;font:14px/1.5 system-ui;box-shadow:0 5px 25px #0008';
  const title=document.createElement('strong');title.textContent='Comprueba tu cuenta';
  const message=document.createElement('p');message.style.margin='6px 0';
  message.textContent=!uid?'Inicia sesión para ver tu colección.':ownerNeedsRecovery?'No se muestran tus fichas. Guarda una copia antes de intentar recuperarlas.':'Comprueba que has iniciado sesión con la cuenta correcta antes de recuperar tu colección.';
  const close=document.createElement('button');close.textContent='Cerrar aviso';close.style.cssText='display:block;margin-top:8px;padding:5px 10px';close.onclick=()=>el.remove();
  el.append(title,message);
  if(ownerNeedsRecovery){
   const link=document.createElement('a');
   link.href=location.pathname+'?recuperar=coleccion';
   link.textContent='Abrir recuperación segura (respaldo antes de restaurar)';
   link.style.cssText='display:inline-block;padding:8px 10px;margin-top:9px;color:#001e2d;background:#8ce5ff;border-radius:6px;font-weight:700;text-decoration:none';
   el.append(link);
  }
  el.append(close);document.body.appendChild(el);
 }
 document.addEventListener('DOMContentLoaded',()=>setTimeout(()=>inspect().catch(e=>console.warn('Storage account diagnostic',e)),1000));
})();
