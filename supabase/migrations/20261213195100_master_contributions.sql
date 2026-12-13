-- Private enrolment. No user ID, source row ID or collection fields in the readable catalogue.
create table public.mc_master_contributors(uid uuid primary key references auth.users(id) on delete cascade);
alter table public.mc_master_contributors enable row level security;
revoke all on public.mc_master_contributors from public,anon,authenticated;
create table public.mc_master_editions (
 edition_key text primary key, publisher text not null, book jsonb not null
);
alter table public.mc_master_editions enable row level security;
revoke all on public.mc_master_editions from public,anon,authenticated;
grant select on public.mc_master_editions to authenticated;
create policy read_catalog on public.mc_master_editions for select to authenticated using(true);
create index mc_master_editions_pub on public.mc_master_editions(publisher);

create function public.mc_master_book(r jsonb, allow_new boolean default false)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
 pub text:=trim(r->>'publisher');
 title text:=trim(coalesce(nullif(r->>'catalogHeader',''),r->>'series'));
 nr text:=trim(coalesce(nullif(r->>'issueNr',''),r->>'issue'));
 gid text:=coalesce(nullif(r->>'masterSourceId',''),r->>'masterReconciledId','');
 code text:=regexp_replace(upper(coalesce(nullif(r->>'isbn',''),r->>'barcode','')),'[^0-9X]','','g');
 val text;
 k text;
 data jsonb;
 checksum int;
begin
 if coalesce(pub,'')='' or coalesce(title,'')='' or coalesce(nr,'')='' or length(pub)>120 or length(title)>240 or length(nr)>40 then return null; end if;
 if gid!~'^gcd_[1-9][0-9]{0,8}$' then gid:=''; end if;
 if gid='' and r->>'source' like 'GCD%' and r->>'sourceId' ~ '^[1-9][0-9]{0,8}$' then gid:='gcd_'||(r->>'sourceId'); end if;
 if code ~ '^97[89][0-9]{10}$' then
   select sum(substr(code,i,1)::int * case when i%2=0 then 3 else 1 end) % 10 into checksum from generate_series(1,13) i;
 elsif code ~ '^[0-9]{9}[0-9X]$' then
   select sum((case when substr(code,i,1)='X' then 10 else substr(code,i,1)::int end)*(11-i))%11 into checksum from generate_series(1,10) i;
 end if;
 if checksum is distinct from 0 then code:=''; end if;
 if gid='' and code='' and not (allow_new and coalesce(r->>'startYear','') ~ '^(18|19|20)[0-9]{2}$' and nr ~ '^[0-9]{1,6}[a-zA-Z]?$') then return null; end if;
 data:=jsonb_build_object('publisher',pub,'catalogHeader',title,'series',title,'issueNr',nr);
 if gid<>'' then data:=data||jsonb_build_object('gcdId',substr(gid,5),'sourceId',substr(gid,5)); end if;
 if code<>'' then data:=data||jsonb_build_object('isbn',code); end if;
 foreach k in array array['volume','stage','startYear','title','subtitle','publicationDate','pages','format','edition','writer','artist','cover_artist','inker','colorist','translator','unspecified'] loop
   val:=case when jsonb_typeof(r->k) in ('string','number') then trim(r->>k) end;
   if k in ('writer','artist','cover_artist','inker','colorist','translator','unspecified') and jsonb_typeof(r->'authors'->k)='string' then val:=coalesce(nullif(trim(r->'authors'->>k),''),val); end if;
   if length(val) between 1 and 400 and val!~*'(https?://|data:|<|>)' then data:=data||jsonb_build_object(k,val); end if;
 end loop;
 if (pub||title||nr)~*'(https?://|data:|<|>)' then return null; end if;
 return data||jsonb_build_object('id',coalesce(nullif(gid,''),case when code<>'' then 'isbn_'||code end,
   'edition_'||md5(lower(jsonb_build_array(pub,title,nr,data->>'startYear',data->>'volume',data->>'stage',data->>'edition')::text))));
end $$;
revoke all on function public.mc_master_book(jsonb,boolean) from public,anon,authenticated;
create function public.mc_master_contribute() returns trigger language plpgsql security definer set search_path='' as $$
declare b jsonb; fresh boolean:=tg_op='INSERT';
begin
 if new.status is distinct from 'owned' or new.metadata->>'kind' is distinct from 'comics' or new.metadata->>'deleted'='true' or
 not exists(select 1 from public.mc_master_contributors where uid=new.user_id) then return new; end if;
 if tg_op='UPDATE' then fresh:=old.status is distinct from 'owned'; end if;
 b:=public.mc_master_book(new.metadata->'record',fresh);
 if b is not null then
   insert into public.mc_master_editions as e values(b->>'id',lower(b->>'publisher'),b)
   on conflict(edition_key) do update set book=excluded.book||e.book
   where e.publisher=excluded.publisher and e.book->>'issueNr'=excluded.book->>'issueNr' and (excluded.book||e.book)<>e.book;
 end if;
 return new;
exception when others then
 raise warning 'master contribution deferred, SQLSTATE %',sqlstate;
 return new;
end $$;
revoke all on function public.mc_master_contribute() from public,anon,authenticated;
create trigger mc_master_contribute after insert or update of metadata,status on public.user_comics
 for each row execute function public.mc_master_contribute();
