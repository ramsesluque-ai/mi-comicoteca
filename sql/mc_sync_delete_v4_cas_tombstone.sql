-- CAS tombstones for MI COMICTECA V4. No hard deletes and no Storage mutations.
-- Scope monotonic updated_at handling to user_comics; do not alter shared set_updated_at().
create or replace function public.mc_user_comics_updated_at_monotonic()
returns trigger
language plpgsql
set search_path=''
as $trigger$
begin
  if new.updated_at is null or new.updated_at <= old.updated_at then
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end;
$trigger$;

revoke all on function public.mc_user_comics_updated_at_monotonic() from public, anon, authenticated;

drop trigger if exists trg_user_comics_updated_at on public.user_comics;
create trigger trg_user_comics_updated_at
before update on public.user_comics
for each row execute function public.mc_user_comics_updated_at_monotonic();

create or replace function public.mc_sync_delete_v4(
  p_local_id text,
  p_expected_updated_at timestamptz
) returns jsonb
language plpgsql
security invoker
set search_path=''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_row record;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if p_local_id is null
     or p_local_id !~ '^comics:[A-Za-z0-9_.:-]{1,180}$'
     or p_expected_updated_at is null then
    raise exception 'Valid comic ID and baseline version required' using errcode='22023';
  end if;

  update public.user_comics
     set metadata=jsonb_set(
           jsonb_set(coalesce(metadata,'{}'::jsonb),'{deleted}','true'::jsonb,true),
           '{deletedAt}',to_jsonb(clock_timestamp()),true
         ),
         updated_at=greatest(clock_timestamp(),updated_at + interval '1 microsecond')
   where user_id=v_uid
     and local_id=p_local_id
     and updated_at=p_expected_updated_at
     and metadata->>'kind'='comics'
     and coalesce(metadata->>'deleted','false')<>'true'
   returning local_id,updated_at into v_row;

  if v_row is null then
    return jsonb_build_object('state','conflict');
  end if;

  if v_row.updated_at <= p_expected_updated_at then
    raise exception 'CAS version did not advance; check trg_user_comics_updated_at'
      using errcode='40001';
  end if;

  return jsonb_build_object(
    'state','deleted',
    'local_id',v_row.local_id,
    'updated_at',v_row.updated_at
  );
end;
$function$;

revoke all on function public.mc_sync_delete_v4(text,timestamptz) from public, anon;
grant execute on function public.mc_sync_delete_v4(text,timestamptz) to authenticated;
