'use strict';
// Personal grades only. No conversion to certified grades or automatic price multiplier.
window.MCGrades=(()=>{
 const levels=[['Impecable',[10,9.9,9.8]],['Casi nuevo',[9.6,9.4,9.2,9]],['Excelente',[8.5,8,7.5]],['Muy bueno',[7,6.5,6,5.5]],['Bueno',[5,4.5,4,3.5]],['Regular',[3,2.5,2,1.8]],['Malo',[1.5,1,.5]]];
 const options=levels.flatMap(([label,notes])=>notes.map(n=>n.toLocaleString('es-ES')+' · '+label));
 function field(current=''){
  const values=[['','Sin evaluar'],...options.map(s=>[s,s])];
  if(current&&!options.includes(current))values.push([current,String(current)]);
  return sel('condition','Estado físico · nota personal',current,values).replace('<label>','<label for="m_condition">');
 }
 function bulk(){
  return '<select id="mc-bulk-value"><option value="">Elige una nota personal…</option>'+options.map(v=>'<option>'+v+'</option>').join('')+'<option value="__clear">Sin evaluar</option></select>';
 }
 function estimate(raw){
  const values=raw.trim().split(/[;\n]+/).map(s=>s.trim()).filter(Boolean);
  if(values.some(s=>!/^\d{1,8}([.,]\d{1,2})?$/.test(s)||Number(s.replace(',','.'))<=0))return {error:'Usa importes positivos en euros, sin símbolo ni separador de miles.'};
  const cents=values.map(s=>Math.round(Number(s.replace(',','.'))*100)).sort((a,b)=>a-b);
  const n=cents.length;
  if(n<3)return {error:'Añade al menos tres ventas comparables.'};
  return {n,min:cents[0],max:cents[n-1],median:Math.round((cents[(n-1)>>1]+cents[n>>1])/2)};
 }
 function panel(){
  return '<details class="field span4" id="mcCompareSales" style="display:block"><summary style="cursor:pointer">Estimar valor con ventas comparables</summary>'+
   '<p>Usa ventas cerradas recientes de la misma edición, país, año, número, variante y conservación. Comprueba el personaje y los hitos de la historia. Excluye lotes, envíos y ejemplares certificados si el tuyo no lo está.</p>'+
   '<label for="mcSalePrices">Precios finales en euros, separados por punto y coma</label>'+
   '<input id="mcSalePrices" autocomplete="off" placeholder="12,50; 15; 16,90" maxlength="1600">'+
   '<p role="status" id="mcSaleSummary"></p><button type="button" class="btn sm" id="mcUseMedian" disabled>Usar mediana</button>'+
   '<small>Solo se guarda el importe al guardar la ficha. Las ventas se introducen a mano.</small></details>';
 }
 function bind(){
  const price=document.getElementById('m_estimated'),grade=document.getElementById('m_condition'),input=document.getElementById('mcSalePrices'),out=document.getElementById('mcSaleSummary'),use=document.getElementById('mcUseMedian');
  if(!price||!grade||!input||!out||!use)return;
  function refresh(){
   const a=estimate(input.value);
   use.disabled=!grade.value||!!a.error;
   out.textContent=!grade.value?'Elige primero el estado físico.':a.error||a.n+' ventas · De '+money(a.min/100)+' a '+money(a.max/100)+' · Mediana '+money(a.median/100);
  }
  input.oninput=refresh;
  grade.addEventListener('change',()=>{input.value='';refresh();if(price.value)out.textContent+=' Revisa la estimación anterior al cambiar la nota.'});
  use.onclick=()=>{
   const a=estimate(input.value);
   if(a.error||!grade.value)return;
   if(price.value&&!confirm('¿Sustituir la estimación anterior por '+money(a.median/100)+'?'))return;
   price.value=(a.median/100).toFixed(2);
   price.dispatchEvent(new Event('input',{bubbles:true}));
   out.textContent='Valor estimado actualizado. Guarda la ficha para conservarlo.';
  };
  refresh();
 }
 return {field,bulk,estimate,panel,bind};
})();
