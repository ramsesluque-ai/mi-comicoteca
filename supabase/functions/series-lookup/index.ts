import {parseHTML} from 'npm:linkedom@0.18.12';
import {parse,sourceURL} from './parse.js';
import './rules.js';
const rules=(globalThis as any).mcSeriesRules;
const headers={'Access-Control-Allow-Origin':'https://micomicteca.es','Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'private, no-store'};
const reply=(status:number,data:unknown={})=>Response.json(data,{headers,status});
const env=(key:string)=>Deno.env.get(key)!;
const endpoint=env('SUPABASE_URL');
const secret=env('SUPABASE_SERVICE_ROLE_KEY');
const cacheURL=endpoint+'/rest/v1/mc_master_source_cache';
const dbHeaders={apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'};
async function read(rule:any,n:string,extra=false){
 const url=sourceURL(rule,n,extra);
 if(!url)return;
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(7000)});
 if(res.status===404){await res.body?.cancel();return}
 if(!res.ok||!res.body||!res.headers.get('content-type')?.includes('html')){
  await res.body?.cancel();throw Error('Source unavailable');
 }
 const buf=new Uint8Array(1000000);let i=0;
 for await(const part of res.body){
  if(i+part.length>buf.length)throw Error('Limit');
  buf.set(part,i);i+=part.length;
 }
 let body;
 try{body=new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,i))}
 catch{body=new TextDecoder('windows-1252').decode(buf.subarray(0,i))}
 return parse(parseHTML(body).document,rule,n,extra);
}
const pending=new Map<string,Promise<any>>();
async function obtain(rule:any,n:string,key:string){
 const response=await fetch(cacheURL+'?select=payload,expires&lookup=eq.'+encodeURIComponent(key),{headers:dbHeaders,signal:AbortSignal.timeout(3500)});
 if(!response.ok)throw Error('Cache unavailable');
 const [row]=await response.json();
 if(row&&Date.parse(row.expires)>Date.now())return row.payload;
 try{
  const [main,other]=await Promise.allSettled([read(rule,n),read(rule,n,true)]);
  const d=main.status==='fulfilled'?main.value:null;
  if(!d){
   if(row?.payload)return row.payload;
   if(main.status==='rejected')throw Error('Unavailable');
   return {};
  }
  const b=other.status==='fulfilled'?other.value:null;
  if(b?.publicationDate&&d.publicationDate===b.publicationDate){
   let changed=false;
   for(const k of ['writer','artist','inker','colorist','pages','coverUrl'])if(!d[k]&&b[k]){d[k]=b[k];changed=true}
   if(changed)d.secondary=b.sourceUrl;
  }
  const value={id:key,data:d};
  const save=await fetch(cacheURL+'?on_conflict=lookup',{method:'POST',headers:{...dbHeaders,Prefer:'resolution=merge-duplicates'},body:JSON.stringify({lookup:key,payload:value,refreshed:new Date(),expires:new Date(Date.now()+(other.status==='rejected'?3600000:2592000000))}),signal:AbortSignal.timeout(2500)}).catch(()=>null);
  await save?.body?.cancel();
  return value;
 }catch(e){if(row?.payload)return row.payload;throw e}
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='GET')return reply(405);
 const q=new URL(req.url).searchParams,id=q.get('series')||'',n=q.get('issue')||'';
 if(!Object.hasOwn(rules,id)||!(/^[1-9]\d{0,2}$/).test(n))return reply(400);
 try{
  const user=await fetch(endpoint+'/auth/v1/user',{headers:{apikey:env('SUPABASE_ANON_KEY'),Authorization:req.headers.get('authorization')||''},signal:AbortSignal.timeout(3500)});
  if(!user.ok||!(await user.json())?.id)return reply(401);
  const key='es-v1:'+id+':'+n;
  if(!pending.has(key))pending.set(key,obtain(rules[id],n,key).finally(()=>pending.delete(key)));
  return reply(200,await pending.get(key));
 }catch{return reply(503)}
});
