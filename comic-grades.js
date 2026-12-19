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
 function panel(){
  return `<section class="field span4" id="mcCompareSales" style="display:block;border:1px solid #71869b66;border-radius:12px;padding:12px">
  <strong>Valoración por ventas</strong>
  <div id="mcSaleSummary" role="status" style="margin:6px 0;line-height:1.55"></div>
  <details><summary style="cursor:pointer">Revisar edición y añadir ventas</summary>
  <p id="mcSaleContext"></p><a id="mcEditionRef" target="_blank" rel="noopener noreferrer" hidden>Consultar fuente de la edición ↗</a>
  <label id="mcYearLabel" for="mcIssueYear">Si solo sabes el año de publicación del número, indícalo aquí
  <input id="mcIssueYear" inputmode="numeric" maxlength="4" placeholder="AAAA"></label>
  <label for="mcSaleKey">Hito o rareza documentada (opcional)</label>
  <input id="mcSaleKey" maxlength="160" placeholder="Primera aparición, tirada limitada, variante…">
  <p>Compara ventas individuales en euros de los últimos 365 días. Comprueba país, año, tirada, personaje y variante. Excluye envíos, lotes y anuncios sin vender. El año y los hitos ayudan a identificar el ejemplar y no añaden una prima fija.</p>
  <a id="mcSaleSearch" target="_blank" rel="noopener noreferrer">Vendidos en eBay España ↗</a> · <a href="https://www.todocoleccion.net/orientaprecios" target="_blank" rel="noopener noreferrer">Orientaprecios de todocoleccion ↗</a>
  <div style="margin-top:12px"><label for="mcSaleFile">Importar ventas de este número en euros (CSV o TSV)</label>
  <a download="ventas.csv" href="data:text/csv;charset=utf-8,fecha%3Bprecio_eur%3Breferencia%0D%0A">Descargar plantilla</a>
  <input id="mcSaleFile" type="file" accept=".csv,.tsv"><small id="mcSaleInfo" role="status">Usa DD/MM/AAAA y una referencia distinta por venta. Revisa las ventas antes de confirmar.</small></div>
  <label for="mcSalePrices" style="display:block;margin-top:12px">Una venta por línea · fecha, precio y referencia única, separados por punto y coma o tabulador</label>
  <textarea id="mcSalePrices" rows="4" maxlength="8000" placeholder="AAAA-MM-DD; 12,50; tienda y nº de venta"></textarea>
  <label style="display:flex;gap:8px;align-items:center"><input id="mcSaleConfirm" style="width:auto" type="checkbox">He comprobado que son ventas cerradas de la misma edición, variante y conservación.</label>
  <p><button type="button" class="btn sm" id="mcUseMedian" disabled>Copiar mediana al valor estimado</button></p>
  <small>Referencias aportadas por ti. Guarda la ficha para conservarlas. El valor estimado manual solo se modifica si copias la mediana.</small>
  </details></section>`;
 }
 let collect;
 function changes(original){
  const value=collect?.();
  if(!value)return {};
  if(!value.raw&&!value.note&&!original?.marketSales)return {};
  return {marketSales:value};
 }
 function bind(original={}){
  const el=id=>document.getElementById(id);
  const price=el('m_estimated'),input=el('mcSalePrices'),out=el('mcSaleSummary'),use=el('mcUseMedian'),confirmSales=el('mcSaleConfirm'),note=el('mcSaleKey');
  if(!price||!input||!out||!use||!confirmSales)return;
  const saved=original.marketSales||{};
  const partial=el('mcIssueYear');
  const previous=original.publicationDate||original.publication_date||'';
  if(/^\d{4}(-\d{2})?$/.test(previous))partial.value=previous.slice(0,4);
  function read(){
   const x={...original};
   for(const key of keys)if(el('m_'+key))x[key]=el('m_'+key).value;
   if(!x.publicationDate)x.publicationDate=partial.value;
   x.issue=x.issueNr;
   return x;
  }
  let key=saved.key||fingerprint(read());
  input.value=saved.raw||'';note.value=saved.note||'';
  confirmSales.checked=!!saved.confirmed&&key===fingerprint(read());
  collect=()=>input.isConnected?{raw:input.value.trim(),note:note.value.trim(),key,confirmed:confirmSales.checked&&key===fingerprint(read())}:null;
  function refresh(){
   el('mcYearLabel').hidden=!!el('m_publicationDate')?.value;
   const x=read();
   if(key!==fingerprint(x))confirmSales.checked=false;
   x.marketSales=collect();
   const a=analyze(x),r=a.result;
   use.disabled=!r;
   const context=[header(x),issue(x)&&'nº '+issue(x),x.publisher,year(x),x.volume,x.edition,x.character,x.condition].filter(Boolean).join(' · ');
   el('mcSaleContext').textContent=context+(x.character?'':' · Personaje sin indicar (opcional)');
   const source=evidence(x),ref=el('mcEditionRef');
   ref.hidden=!source;if(source)ref.href=source;else ref.removeAttribute('href');
   const link=el('mcSaleSearch');
   link.hidden=!header(x)||!issue(x);
   link.href='https://www.ebay.es/sch/i.html?LH_Sold=1&LH_Complete=1&_nkw='+encodeURIComponent([header(x),issue(x),x.publisher,year(x),x.volume,x.edition].filter(Boolean).join(' '));
   out.textContent=[r?'Mediana '+money(r.median/100)+' · '+r.n+' ventas de '+money(r.min/100)+' a '+money(r.max/100)+'.':a.messages.join(' '),...a.warnings].join(' ');
   return r;
  }
  const file=el('mcSaleFile'),info=el('mcSaleInfo');
  if(file)file.onchange=async()=>{
   const f=file.files[0];if(!f)return;
   const before=fingerprint(read());
   try{
    if(f.size>64000)throw Error('El archivo supera 64 KB.');
    const lines=saleFile(await f.text());
    if(!input.isConnected||before!==fingerprint(read()))throw Error('El ejemplar ha cambiado. Vuelve a importar las ventas.');
    const raw=[input.value.trim(),lines].filter(Boolean).join('\n');
    if(raw.length>input.maxLength)throw Error('El archivo contiene demasiadas ventas para una ficha.');
    const check=analyze({...read(),marketSales:{raw,key:before,confirmed:false}});
    if(check.warnings.length)throw Error(check.warnings.join(' ')+' No se ha añadido ninguna fila. Revisa las referencias y fechas.');
    input.value=raw;input.dispatchEvent(new Event('input',{bubbles:true}));
    info.textContent=lines.split('\n').length+' filas añadidas. Verifica edición y estado, confirma las ventas y guarda la ficha.';
   }catch(e){info.textContent=e.message}
   finally{file.value=''}
  };
  partial.oninput=refresh;
  input.oninput=()=>{confirmSales.checked=false;key=fingerprint(read());refresh()};
  confirmSales.onchange=()=>{if(confirmSales.checked)key=fingerprint(read());refresh()};
  for(const k of keys)for(const type of ['input','change'])el('m_'+k)?.addEventListener(type,refresh);
  use.onclick=()=>{
   const r=refresh();if(!r)return;
   if(price.value&&!confirm('¿Sustituir la estimación anterior por '+money(r.median/100)+'?'))return;
   price.value=(r.median/100).toFixed(2);
   price.dispatchEvent(new Event('input',{bubbles:true}));
  };
  refresh();
 }
 return {saleFile,evidence,field,bulk,estimate,panel,bind,changes,analyze,missing,overview,report,fingerprint};
})();
