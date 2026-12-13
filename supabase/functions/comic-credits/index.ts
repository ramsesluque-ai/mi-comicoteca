const headers = {
  'Access-Control-Allow-Origin': 'https://micomicteca.es',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Expose-Headers':'Retry-After, X-Master-Cache',
  'Cache-Control': 'private, max-age=86400'
};
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, {headers});
  const error = (status: number) => new Response(null, {status, headers: {...headers,'Cache-Control':'no-store'}});
  if (req.method !== 'GET') return error(405);
  const q = new URL(req.url).searchParams;
  const id = q.get('id') || '', series = q.get('series') || '', issue = q.get('issue') || '';
  let path = '';
  if (/^[1-9]\d{0,8}$/.test(id)) path = 'issue/'+id+'/';
  else if (/^[\p{L}\p{N}][\p{L}\p{N} .,:¡!¿?&'()–-]{0,119}$/u.test(series) && /^\d{1,6}[a-z]?$/i.test(issue))
    path = 'series/name/'+encodeURIComponent(series)+'/issue/'+issue+'/';
  else return error(400);
  const image=q.get('image')==='1';
  if(image&&!path.startsWith('issue/'))return error(400);
  const provider=image?'gcd-image':'gcd';
  const key=provider+':'+path;
  const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  async function db(route:string,body?:object){
    const res=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/'+route,{
      method:body?'POST':'GET',headers:{apikey:secret,Authorization:'Bearer '+secret,
        'Content-Type':'application/json',Prefer:'resolution=merge-duplicates'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(4000)
    });
    if(!res.ok)throw Error('Master unavailable');
    const data=await res.text();
    return data?JSON.parse(data):null;
  }
  const gate=(pause=0)=>db('rpc/mc_master_read',{p_key:key,p_source:provider,p_pause:pause});
  const reply=(data:unknown,state:string)=>Response.json(data,{headers:{...headers,'X-Master-Cache':state}});
  const wait=(seconds:number)=>new Response(null,{status:429,headers:{...headers,'Cache-Control':'no-store','Retry-After':String(seconds),'X-Master-Cache':'limited'}});
  let fallback:unknown=null;
  async function save(data:object){
    const refreshed=new Date();
    const expires=new Date(+refreshed+(path.startsWith('issue/')?30:1)*86400000);
    try{await db('mc_master_source_cache?on_conflict=lookup',{lookup:key,payload:data,refreshed,expires})}
    catch{console.warn('Master cache write unavailable')}
    return reply(data,'fresh');
  }
  try {
    // The gateway verifies JWTs. Require a real account as well.
    const user = await fetch(Deno.env.get('SUPABASE_URL')+'/auth/v1/user', {
      headers: {apikey:Deno.env.get('SUPABASE_ANON_KEY')!,Authorization:req.headers.get('authorization')||''},
      signal:AbortSignal.timeout(3000)
    });
    if (!user.ok || !(await user.json()).id) return error(401);
    const check=await gate();
    if(check.hit)return reply(check.hit,'hit');
    if(check.retry)return wait(check.retry);
    if(!check.fetch)return error(503);
    fallback=check.fallback;
    let url='https://www.comics.org/api/'+path+'?format=json';
    if(image){
      const rows=await db('mc_master_source_cache?select=payload&lookup=eq.'+encodeURIComponent('gcd:'+path));
      url=rows?.[0]?.payload?.cover||'';
      if(!/^https:\/\/files\d*\.comics\.org\/img\/gcd\/covers_by_id\/\d+\/w400\/\d+\.jpe?g$/i.test(url))return error(404);
    }
    const r = await fetch(url, {
      headers:{Accept:image?'image/jpeg':'application/json'},redirect:'error',signal:AbortSignal.timeout(9000)
    });
    if(r.status===429){
      const retry=r.headers.get('Retry-After')||'';
      const seconds=Math.min(86400,Math.max(1,Number(retry)||Math.ceil((Date.parse(retry)-Date.now())/1000)||300));
      const blocked=await gate(seconds);
      return fallback?reply(fallback,'stale'):wait(blocked.retry||seconds);
    }
    if(!r.ok)return fallback?reply(fallback,'stale'):error(502);
    if(image){
      if(!r.headers.get('content-type')?.startsWith('image/jpeg')||Number(r.headers.get('content-length'))>240000)return error(422);
      const bytes=new Uint8Array(await r.arrayBuffer());
      if(bytes.length>240000||bytes.length<512||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)return error(422);
      let binary='';
      for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return await save({url,jpeg:btoa(binary)});
    }
    const j=await r.json();
    const pick=(d:Record<string,unknown>)=>({
      api_url:d.api_url,series_name:d.series_name,number:d.number,volume:d.volume,
      indicia_publisher:d.indicia_publisher,title:d.title,publication_date:d.publication_date,
      page_count:d.page_count,isbn:d.isbn
    });
    if(path.startsWith('issue/')){
      const story_set=(Array.isArray(j.story_set)?j.story_set:[]).map((s:Record<string,unknown>)=>({
        type:s.type,script:s.script,pencils:s.pencils,inks:s.inks,colors:s.colors,translator:s.translator
      }));
      if(j.api_url&&!String(j.api_url).startsWith('https://www.comics.org/api/issue/'+id+'/'))return error(502);
      return await save({id,story_set,cover:typeof j.cover==='string'?j.cover:''});
    }
    return await save({results:(Array.isArray(j)?j:j.results||[]).slice(0,20).map(pick)});
  }catch{return fallback?reply(fallback,'stale'):error(502)}
});
