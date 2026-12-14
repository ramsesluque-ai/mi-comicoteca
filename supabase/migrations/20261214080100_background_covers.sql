create table public.mc_cover_jobs(
 comic uuid primary key references public.user_comics(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 fingerprint text not null,
 source_key text not null,
 state text not null default 'waiting' check(state in ('waiting','fetching','done','review','cancelled')),
 attempts integer not null default 0,
 due timestamptz not null default now(), req bigint,
 touched timestamptz not null default now()
);
create index mc_cover_jobs_due on public.mc_cover_jobs(due) where state in ('waiting','fetching');
create index mc_cover_jobs_owner on public.mc_cover_jobs(owner_id,state);
alter table public.mc_cover_jobs enable row level security;
revoke all on public.mc_cover_jobs from public,anon,authenticated;

create function public.mc_job_fingerprint(r jsonb) returns text language sql immutable set search_path='' as $$
 select md5(jsonb_build_array(r->'id',r->'publisher',r->'catalogHeader',r->'series',r->'volume',r->'stage',r->'startYear',
 r->'issueNr',r->'issue',r->'edition',r->'publicationDate',r->'isbn',r->'barcode',r->'masterReconciledId',
 r->'masterSourceId',r->'sourceId',r->'gcdId',r->'coverRejectedAt',r->'coverRejectedSourceUrl')::text);
$$;
create function public.mc_job_open(c public.user_comics) returns boolean language sql stable set search_path='' as $$
 select c.id is not null and c.metadata->>'kind'='comics' and c.metadata->>'deleted' is distinct from 'true'
 and c.metadata->'record'->>'deleted' is distinct from 'true' and c.status in ('owned','wishlist')
 and not coalesce(c.cover_locked,false) and coalesce(c.custom_cover_path,'')=''
 and not exists(select 1 from unnest(array['coverUrl','cover_url','coverKey','coverSourceUrl','coverSha256']) k
 where coalesce(c.metadata->'record'->>k,'')<>'')
 and coalesce(c.metadata->'record'->>'coverSyncPending','false')<>'true'
 and exists(select 1 from public.profiles p where p.id=c.user_id and (p.role='admin' or
 (p.membership_active and (p.membership_valid_until is null or p.membership_valid_until>now()))));
$$;
revoke all on function public.mc_job_open(public.user_comics),public.mc_job_fingerprint(jsonb) from public,anon,authenticated;

create function public.mc_cover_queue(p_action text,p_items jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); item jsonb; c public.user_comics; r jsonb; gid text; code text; k text; f text; accepted text[]:='{}'; n int; due_at timestamptz;
begin
 if u is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>250 then raise exception 'Invalid request'; end if;
 if p_action='list' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',c1.metadata->'record'->>'id','state',j.state,'due',j.due))
    from public.mc_cover_jobs j join public.user_comics c1 on c1.id=j.comic and c1.user_id=u
    where j.owner_id=u and (j.state in ('waiting','fetching') or j.touched>now()-interval '7 days')),'[]'::jsonb);
 end if;
 if p_action not in ('add','cancel') or p_action is null then raise exception 'Unknown operation'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,391));
 select count(*) into n from public.mc_cover_jobs where owner_id=u and state in ('waiting','fetching');
 for item in select value from jsonb_array_elements(p_items) loop
   select * into c from public.user_comics where user_id=u and local_id='comics:'||(item->>'id');
   if not found then continue; end if;
   r:=c.metadata->'record';
   if p_action='cancel' then
     update public.mc_cover_jobs set state='cancelled',req=null,touched=now() where owner_id=u and comic=c.id and state in ('waiting','fetching');
     if found then accepted:=array_append(accepted,r->>'id'); end if;
     continue;
   end if;
   if public.mc_job_open(c) is not true or (r->>'id') is distinct from (item->>'id') then continue; end if;
   if exists(select from unnest(array['publisher','catalogHeader','volume','stage','startYear','issueNr','edition','isbn','barcode']) field
     where trim(coalesce(r->>field,''))<>trim(coalesce(item->>field,''))) then continue; end if;
   gid:=coalesce(nullif(r->>'masterReconciledId',''),nullif(r->>'masterSourceId',''),'');
   if gid~'^gcd_[1-9][0-9]{0,8}$' then gid:=substr(gid,5);
   elsif r->>'source' like 'GCD%' and r->>'sourceId'~'^[1-9][0-9]{0,8}$' then gid:=r->>'sourceId';
   else gid:=null; end if;
   code:=public.mc_master_book(r)->>'isbn';
   if gid is null and code is null then
     select case when count(*)=1 then min(book->>'gcdId') end into gid from public.mc_master_editions
      where publisher=lower(r->>'publisher') and lower(book->>'catalogHeader')=lower(r->>'catalogHeader')
       and book->>'issueNr'=r->>'issueNr' and book->>'startYear'=r->>'startYear' and coalesce(r->>'startYear','')<>''
       and coalesce(book->>'volume','')=coalesce(r->>'volume','') and coalesce(book->>'stage','')=coalesce(r->>'stage','')
       and coalesce(book->>'edition','')=coalesce(r->>'edition','');
   end if;
   if gid is not null then k:='gcd:issue/'||gid||'/';
   elsif code is not null then k:='isbn:'||code; else continue; end if;
   f:=public.mc_job_fingerprint(r);
   if exists(select from public.mc_cover_jobs where comic=c.id and owner_id=u and state in ('waiting','fetching') and fingerprint=f) then
      accepted:=array_append(accepted,r->>'id');continue;
   end if;
   if n>=500 then continue; end if;
   due_at:=now();
   if gid is not null and not exists(select from public.mc_master_source_cache where lookup=k and payload->>'cover'<>'') then
     select greatest(now(),next_request) into due_at from public.mc_master_source_gate where provider='gcd';
   end if;
   insert into public.mc_cover_jobs(comic,owner_id,fingerprint,source_key,due) values(c.id,u,f,k,due_at)
   on conflict(comic) do update set fingerprint=f,source_key=k,state='waiting',attempts=0,due=due_at,req=null,touched=now()
    where mc_cover_jobs.owner_id=u;
   if found then accepted:=array_append(accepted,r->>'id');n:=n+1;end if;
 end loop;
 return to_jsonb(accepted);
end $$;
revoke all on function public.mc_cover_queue(text,jsonb) from public,anon;
grant execute on function public.mc_cover_queue(text,jsonb) to authenticated;

