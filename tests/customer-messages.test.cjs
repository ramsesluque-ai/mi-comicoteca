const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=file=>fs.readFileSync(file,'utf8');
test('Editor de portada sin indicadores de infraestructura',()=>{
 const js=source('app41.js');
 assert.match(js,/data-local-cover-import/);
 assert.doesNotMatch(js,/data-cover-status|Ficha en la nube|showSyncStatus/);
});
test('Errores de acceso con indicaciones para el usuario',()=>{
 const js=source('commercial-billing.js');
 const format=vm.runInNewContext('('+js.slice(js.indexOf('function accountMessage('),js.indexOf('async function signIn(')).trim()+')');
 assert.equal(format(new Error('HTTP 503 Supabase'),'Reintentar'),'Reintentar');
 assert.match(format(new Error('Invalid login credentials')),/contraseña/);
});
test('Los avisos conservan las confirmaciones y ocultan errores internos',()=>{
 const js=source('app1.js'),node={classList:{remove(){},add(){}}};
 const show=vm.runInNewContext('('+js.slice(js.indexOf('function toast('),js.indexOf('function busy(')).trim()+')',{$:()=>node,setTimeout(){}});
 show('Ficha guardada.');assert.equal(node.textContent,'Ficha guardada.');
 show('HTTP 503: Supabase');assert.doesNotMatch(node.textContent,/503|Supabase/);
});
