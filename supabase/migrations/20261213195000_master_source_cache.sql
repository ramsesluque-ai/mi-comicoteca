-- Only public bibliography retrieved from external catalogues. Never store user records.
create table public.mc_master_source_cache (
  lookup text primary key check(length(lookup) between 1 and 600),
  payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=524288),
  refreshed timestamptz not null default now(),
  expires timestamptz not null
);
create index mc_master_source_expiry on public.mc_master_source_cache(expires);
create table public.mc_master_source_gate (
  provider text primary key,
  next_request timestamptz not null default '-infinity'
);
insert into public.mc_master_source_gate(provider) values ('gcd'),('gcd-image');
alter table public.mc_master_source_cache enable row level security;
alter table public.mc_master_source_gate enable row level security;
revoke all on public.mc_master_source_cache,public.mc_master_source_gate from public,anon,authenticated;
grant select,insert,update,delete on public.mc_master_source_cache,public.mc_master_source_gate to service_role;

-- Serialize admission, not the network request. Cache hits bypass provider cooldowns.
create function public.mc_master_read(p_key text,p_source text,p_pause int default 0)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 item public.mc_master_source_cache%rowtype;
 gate timestamptz;
 t timestamptz:=clock_timestamp();
begin
 if p_source not in ('gcd','gcd-image') or left(p_key,length(p_source)+1)<>p_source||':' or length(p_key)>600 then
   raise exception 'invalid provider';
 end if;
 if p_pause>0 then
   update public.mc_master_source_gate set next_request=greatest(next_request,t+make_interval(secs=>least(p_pause,86400))) where provider=p_source;
 end if;
 select * into item from public.mc_master_source_cache where lookup=p_key;
 if found and item.expires>t then return jsonb_build_object('hit',item.payload); end if;
 select next_request into strict gate from public.mc_master_source_gate where provider=p_source for update;
 t:=clock_timestamp();
 if gate>t then
   return jsonb_build_object('retry',ceil(extract(epoch from gate-t))::int,'hit',item.payload);
 end if;
 update public.mc_master_source_gate set next_request=t+interval '3 seconds' where provider=p_source;
 return jsonb_build_object('fetch',true,'fallback',item.payload);
end $$;
revoke all on function public.mc_master_read(text,text,int) from public,anon,authenticated;
grant execute on function public.mc_master_read(text,text,int) to service_role;
