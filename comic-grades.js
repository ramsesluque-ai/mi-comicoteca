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
 const clean=v=>/^(?:sin (?:datos|identificar|editorial|cabecera|número|especificar|fecha)|desconocid[oa]|n\/a|-1|[-—])$/i.test(String(v??'').trim())?'':String(v??'').trim();
 const norm=v=>clean(v).toLowerCase().replace(/\s+/g,' ');
 const header=x=>clean(x.catalogHeader)||clean(x.series);
 const issue=x=>clean(x.issueNr)||clean(x.issue);
 const year=x=>/^(18\d\d|19\d\d|20\d\d)(?:-|$)/.exec(clean(x.publicationDate))?.[1]||'';
 const keys=['publisher','catalogHeader','series','issueNr','volume','stage','startYear','publicationDate','edition','format','isbn','condition','character','variant','barcode'];
 function fingerprint(x){
  return JSON.stringify([x.publisher,header(x),issue(x),x.volume,x.stage,x.startYear,year(x),x.edition,x.format,x.isbn,x.condition,x.variant,x.barcode].map(norm));
 }
 function evidence(x){
  const e=x.editionEvidence;
  if(!e||!Array.isArray(e.series)||e.series.length!==5||!year(x)||e.year!==year(x)||e.number!==issue(x)||x.variant||x.variantOf)return '';
  const group=[x.publisher,header(x),x.volume,x.stage,x.startYear];
  if(!group.every((s,i)=>norm(s)===norm(e.series[i])))return '';
  return /^https:\/\/(?:proyectodc\.com\/serie\.php\?item=\d+|www\.tebeosfera\.com\/numeros\/[\w.-]+\.html|fichas\.universomarvel\.com\/esp\/[\w.-]+\.html|marvex\.es\/public\/comic\/es\/[\w/-]+)$/.test(e.source)?e.source:'';
 }
 function missing(x){
  const m=[];
  if(!clean(x.publisher))m.push('editorial');
  if(!header(x))m.push('cabecera');
  if(!issue(x))m.push('número');
  if(!year(x)||+year(x)>new Date().getFullYear())m.push('año de publicación del número');
  if(!evidence(x)&&![x.edition,x.volume,x.stage].some(clean)&&!(/\bvol(?:umen)?\.?\s*(?:[1-9]\d*|[ivxl]+)\b/i.test(header(x)))&&!/^([0-9]{9}[0-9X]|97[89]\d{10})$/i.test(clean(x.isbn).replace(/[ -]/g,'')))m.push('edición, volumen, etapa o ISBN');
  if(!options.includes(x.condition))m.push('nota de estado físico');
  return m;
 }
 const today=()=>new Date().toISOString().slice(0,10);
 function saleFile(text){
  const rows=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(v=>v.trim());
  const header=rows.shift()?.trim().toLowerCase();
  if(!['fecha;precio_eur;referencia','fecha\tprecio_eur\treferencia'].includes(header)||!rows.length)throw Error('Usa las tres columnas de la plantilla y al menos una venta.');
  const sep=header.includes(';')?';':'\t';
  return rows.map((row,i)=>{
   const cells=row.split(sep).map(v=>v.trim().replace(/^"([^"]*)"$/,'$1'));
   if(cells.length!==3||cells.some(v=>!v||/[;\t"]/.test(v)))throw Error('Revisa las columnas de la fila '+(i+2)+'.');
   const [day,amount,id]=cells;
   return [day.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/,'$3-$2-$1'),amount.replace(/\s*€$/,''),id].join(';');
  }).join('\n');
 }
 function analyze(x,asOf=today()){
  const m=missing(x),entry=x.marketSales||{},same=entry.key===fingerprint(x),seen=new Set(),sales=[],warnings=[];
  const raw=String(entry.raw||'').trim();
  const cutoff=Date.parse(asOf)-365*86400000;
  if(raw&&!same)warnings.push('La edición o el estado han cambiado. Revisa las ventas y vuelve a confirmarlas.');
  let invalid=0,expired=0,duplicate=0;
  if(same&&raw)for(const line of raw.split(/\r?\n/)){
   if(!line.trim())continue;
   const [date,price,ref,...extra]=line.split(/[;\t]/).map(s=>s.trim());
   const d=Date.parse(date);
   if(extra.length||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==date||date>asOf||!/^\d{1,8}([.,]\d{1,2})?$/.test(price)||Number(price.replace(',','.'))<=0||!ref||ref.length<3){invalid++;continue}
   if(d<cutoff){expired++;continue}
   const id=norm(ref).replace(/[?#].*$/,'').replace(/\/$/,'');
   if(!id){invalid++;continue}
   if(seen.has(id)){duplicate++;continue}
   seen.add(id);sales.push({date,price,id});
  }
  if(invalid)warnings.push(invalid+' con fecha, precio o referencia inválidos.');
  if(expired)warnings.push(expired+' fuera de los últimos 365 días.');
  if(duplicate)warnings.push(duplicate+' repetidas.');
  const need=Math.max(0,3-sales.length);
  const confirmed=same&&entry.confirmed===true;
  const result=!m.length&&!need&&confirmed?estimate(sales.map(r=>r.price).join(';')):null;
  const messages=[];
  if(m.length)messages.push('Completa '+m.join(' · ')+'.');
  if(need)messages.push(need===1?'Falta 1 venta comparable.':'Faltan '+need+' ventas comparables.');
  if(raw&&!confirmed)messages.push('Confirma que las ventas corresponden a este ejemplar.');
  if(result&&result.max>result.min*2)warnings.push('Precios muy dispersos. Revisa las referencias.');
  return {m,need,confirmed,warnings,result,messages,sales};
 }
 function report(x){
  const a=analyze(x),r=a.result;
  return r?'Mediana '+money(r.median/100)+' · '+r.n+' ventas'+(a.warnings.length?' · Revisar':''):a.messages.join(' ');
 }
 function overview(rows){
  const owned=rows.filter(x=>x?.status==='In Collection');
  if(!owned.length)return 'Sin ejemplares en propiedad.';
  const reasons=new Map(),add=k=>reasons.set(k,(reasons.get(k)||0)+1);
  let total=0,n=0,warn=0;
  for(const x of owned){
   const a=analyze(x);
   for(const k of a.m)add(k);
   if(a.need)add('ventas insuficientes');
   else if(!a.confirmed)add('ventas sin confirmar');
   if(a.result){n++;total+=a.result.median;if(a.warnings.length)warn++}
  }
  const lines=[n+' de '+owned.length+' con valoración por ventas'];
  if(n)lines.push((n===owned.length?'Suma individual ':'Subtotal parcial ')+money(total/100));
  if(reasons.size)lines.push('Pendientes por motivo — '+[...reasons].map(([k,v])=>k+' ('+v+')').join(' · '));
  if(warn)lines.push(warn+' con avisos');
  if(owned.length!==rows.length)lines.push('Solo se incluyen ejemplares en propiedad');
  return lines.join(' · ');
 }
 function price(x){
  if(x.estimated!=null&&String(x.estimated).trim())return x.estimated;
  const amount=x.marketSales?.confirmed&&analyze(x).result?.median;
  return amount?amount/100:'';
 }
 function bindPrice(original){
  const input=document.getElementById('m_estimated');
  if(!input)return;
  input.setAttribute('aria-label','Precio estimado (€)');
  // Keep the computed amount separate from the owner's saved override.
  function refresh(){
   const x={...original,estimated:''};
   for(const k of keys){
    const el=document.getElementById('m_'+k);
    if(el)x[k]=el.value;
   }
   if(!x.publicationDate&&/^\d{4}(-\d{2})?$/.test(original.publicationDate))x.publicationDate=original.publicationDate;
   x.issue=x.issueNr;
   const amount=price(x);
   input.placeholder=amount?amount.toLocaleString('es-ES',{minimumFractionDigits:2}):'Sin valorar';
  }
  if(original.marketSales?.confirmed)for(const k of keys){
   const el=document.getElementById('m_'+k);
   el?.addEventListener('input',refresh);
   el?.addEventListener('change',refresh);
  }
  refresh();
 }
 return {saleFile,evidence,field,bulk,estimate,price,bindPrice,analyze,missing,overview,report,fingerprint};
})();
