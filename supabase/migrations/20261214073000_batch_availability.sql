-- Read-only preflight for up to 250 public GCD issue IDs.
-- A batch never transmits any collection rows, user IDs, notes or personal images.
create function public.mc_master_batch_cache(issue_ids text[])
returns jsonb language sql stable security definer set search_path='' as $$
 with wanted as (
   select distinct v from unnest(issue_ids[1:250]) v where v ~ '^[1-9][0-9]{0,8}$'
 ), hits as (
   select w.v, c.payload
   from wanted w join public.mc_master_source_cache c on c.lookup='gcd:issue/'||w.v||'/'
   where c.payload->>'id'=w.v and (c.expires>now() or exists(
    select 1 from public.mc_master_source_gate where provider='gcd' and next_request>now()))
 )
 select jsonb_build_object(
   'hits',coalesce((select jsonb_object_agg(v,payload) from hits),'{}'::jsonb),
   'wait_ms',coalesce((select greatest(0,ceil(extract(epoch from next_request-now())*1000)) from public.mc_master_source_gate where provider='gcd'),0)
 );
$$;
revoke all on function public.mc_master_batch_cache(text[]) from public,anon;
grant execute on function public.mc_master_batch_cache(text[]) to authenticated;
