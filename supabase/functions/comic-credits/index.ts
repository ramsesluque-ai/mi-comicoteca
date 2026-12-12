const headers = {
  'Access-Control-Allow-Origin': 'https://micomicteca.es',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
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
  try {
    // The gateway verifies JWTs. Require a real account as well.
    const user = await fetch(Deno.env.get('SUPABASE_URL')+'/auth/v1/user', {
      headers: {apikey:Deno.env.get('SUPABASE_ANON_KEY')!,Authorization:req.headers.get('authorization')||''},
      signal:AbortSignal.timeout(3000)
    });
    if (!user.ok || !(await user.json()).id) return error(401);
    const r = await fetch('https://www.comics.org/api/'+path+'?format=json', {
      headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(5500)
    });
    if (!r.ok) return error(r.status===429?429:502);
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
      return Response.json({id,story_set,cover:typeof j.cover==='string'?j.cover:''},{headers});
    }
    return Response.json({results:(Array.isArray(j)?j:j.results||[]).slice(0,20).map(pick)},{headers});
  }catch{return error(502)}
});
