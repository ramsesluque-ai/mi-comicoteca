insert into public.mc_master_source_gate(provider) values('openlibrary') on conflict do nothing;
create function public.mc_run_cover_jobs() returns integer language plpgsql security invoker set search_path='' as $$
declare j public.mc_cover_jobs; c public.user_comics; res net._http_response; obj jsonb; story jsonb;
 r jsonb; provider_name text; addr text; url text; rid bigint; identifier text; cutoff timestamptz;
 retry text; delay integer; processed int:=0; allowed boolean; public_data jsonb;
begin
 if not pg_try_advisory_xact_lock(89343731) then return 0; end if;

 for j in select * from public.mc_cover_jobs where state in ('waiting','fetching') and due<=now()
   order by (state='fetching') desc,due,comic limit 50 for update skip locked loop
  begin
   processed:=processed+1;
   select * into c from public.user_comics where id=j.comic and user_id=j.owner_id;
   r:=c.metadata->'record';
   if public.mc_job_open(c) is not true or public.mc_job_fingerprint(r) is distinct from j.fingerprint then
     update public.mc_cover_jobs set state='cancelled',req=null,touched=now() where comic=j.comic;continue;
   end if;
   provider_name:=case when j.source_key like 'gcd:issue/%' then 'gcd' else 'openlibrary' end;
   identifier:=split_part(split_part(j.source_key,':',2),'/',case when provider_name='gcd' then 2 else 1 end);
   url:=null; obj:=null;public_data:=null;
   if j.state='waiting' then
     select payload->>'cover' into url from public.mc_master_source_cache where lookup=j.source_key and
       (provider_name<>'gcd' or payload->>'id'=identifier);
     if coalesce(url,'')='' then
       select next_request into strict cutoff from public.mc_master_source_gate where provider=provider_name for update;
       if cutoff>now() then
         update public.mc_cover_jobs set due=cutoff where comic=j.comic;continue;
       end if;
       if provider_name='gcd' and identifier~'^[1-9][0-9]{0,8}$' then
         addr:='https://www.comics.org/api/issue/'||identifier||'/?format=json';
       elsif provider_name='openlibrary' and identifier~'^([0-9]{9}[0-9X]|[0-9]{13})$' then
         addr:='https://openlibrary.org/isbn/'||identifier||'.json';
       else raise exception 'unknown edition';end if;
       update public.mc_master_source_gate set next_request=now()+interval '5 seconds' where provider=provider_name;
       rid:=net.http_get(url:=addr,headers:='{"Accept":"application/json"}'::jsonb,timeout_milliseconds:=15000);
       update public.mc_cover_jobs set state='fetching',req=rid,attempts=attempts+1,touched=now(),due=now()+interval '18 seconds' where comic=j.comic;
       continue;
     end if;
   else
     select * into res from net._http_response where id=j.req;
     if not found and j.touched>now()-interval '2 minutes' then
       update public.mc_cover_jobs set due=now()+interval '20 seconds' where comic=j.comic;continue;
     end if;
     if res.status_code=429 then
       retry:=coalesce(res.headers->>'retry-after',res.headers->>'Retry-After','');
       delay:=case when retry~'^[0-9]{1,8}$' then greatest(60,retry::integer) else 900 end;
       if retry like '%,%GMT' then
         begin delay:=greatest(60,ceil(extract(epoch from retry::timestamptz-now()))::integer);exception when others then delay:=900;end;
       end if;
       update public.mc_master_source_gate set next_request=greatest(next_request,now()+make_interval(secs=>delay)) where provider=provider_name returning next_request into cutoff;
       update public.mc_cover_jobs set state=case when attempts>=12 then 'review' else 'waiting' end,due=cutoff,req=null,touched=now() where comic=j.comic;
       continue;
     end if;
     if res.status_code is distinct from 200 and res.status_code is distinct from 404 then raise exception 'unavailable'; end if;
     if res.status_code=200 then
       obj:=res.content::jsonb;
       if provider_name='gcd' and split_part(obj->>'api_url','?',1)='https://www.comics.org/api/issue/'||identifier||'/' then
         url:=obj->>'cover';
         select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('type',v->'type','script',v->'script',
          'pencils',v->'pencils','inks',v->'inks','colors',v->'colors','translator',v->'translator'))),'[]'::jsonb)
          into story from jsonb_array_elements(coalesce(nullif(obj->'story_set','null'::jsonb),'[]'::jsonb)) v;
         public_data:=jsonb_build_object('id',identifier,'cover',url,'story_set',story);
       elsif provider_name='openlibrary' and ((obj->'isbn_13')?identifier or (obj->'isbn_10')?identifier) and
         obj->'covers'->>0 ~ '^[1-9][0-9]{0,11}$' then
         url:='https://covers.openlibrary.org/b/id/'||(obj->'covers'->>0)||'-L.jpg?default=false';
         public_data:=jsonb_build_object('cover',url);
       end if;
     end if;
   end if;
   allowed:=case when provider_name='gcd' then url ~ '^https://files[0-9]*\.comics\.org/img/gcd/covers_by_id/[0-9]+/w400/[0-9]+\.jpg$'
      else url ~ '^https://covers\.openlibrary\.org/b/id/[0-9]+-L\.jpg\?default=false$' end;
   if allowed is not true or url=r->>'coverRejectedSourceUrl' then
     update public.mc_cover_jobs set state='review',req=null,touched=now() where comic=j.comic;continue;
   end if;
   if public_data is not null and octet_length(public_data::text)<524288 then
     insert into public.mc_master_source_cache(lookup,payload,expires) values(j.source_key,public_data,now()+interval '30 days')
      on conflict (lookup) do update set payload=excluded.payload,refreshed=now(),expires=excluded.expires;
   end if;
   update public.user_comics t set metadata=jsonb_set(t.metadata,'{record}',r||jsonb_build_object(
      'coverUrl',url,'coverUrls',jsonb_build_array(url),'coverSourceUrl',url,'coverRemotePending',true,'coverSyncPending',false))
    where t.user_id=j.owner_id and t.id=j.comic and t.updated_at=c.updated_at and t.metadata=c.metadata and public.mc_job_open(t);
   if found then
    update public.mc_cover_jobs set state='done',req=null,touched=now() where comic=j.comic;
   else
    update public.mc_cover_jobs set state='waiting',req=null,due=now()+interval '1 minute',touched=now() where comic=j.comic;
   end if;
  exception when others then
   raise warning 'cover job retry (%)',sqlstate;
   update public.mc_cover_jobs set state=case when attempts>=11 then 'review' else 'waiting' end,
    attempts=attempts+case when state='waiting' then 1 else 0 end,req=null,
    due=now()+make_interval(mins=>least(240,2^least(attempts,8)::integer)::int),touched=now() where comic=j.comic;
  end;
 end loop;
 return processed;
end $$;
revoke all on function public.mc_run_cover_jobs() from public,anon,authenticated;
