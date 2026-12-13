-- Return only public bibliographic fields and validated provider references.
create function public.mc_master_catalog(pub text default '',code text default '',cursor_key text default '')
returns jsonb language sql stable security definer set search_path='' as $$
 select case when pub='' and code='' then
 (select coalesce(jsonb_agg(p),'[]'::jsonb) from (select min(book->>'publisher') p from public.mc_master_editions group by publisher) names)
 else (select coalesce(jsonb_agg(b order by k),'[]'::jsonb) from (
 select e.edition_key k,e.book||case when c.payload->>'cover' ~ '^https://files[0-9]*\.comics\.org/img/gcd/covers_by_id/[0-9]+/w400/[0-9]+\.jpg$'
 then jsonb_build_object('coverUrl',c.payload->>'cover') else '{}'::jsonb end b
 from public.mc_master_editions e left join public.mc_master_source_cache c on c.lookup='gcd:issue/'||(e.book->>'gcdId')||'/'
 where e.edition_key>cursor_key and ((pub<>'' and e.publisher=lower(pub)) or (code<>'' and e.book->>'isbn'=code))
 order by e.edition_key limit 500) records) end;
$$;
revoke all on function public.mc_master_catalog(text,text,text) from public,anon;
grant execute on function public.mc_master_catalog(text,text,text) to authenticated;
