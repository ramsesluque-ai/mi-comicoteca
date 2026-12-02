-- Non-exposed, append-only landing area for immutable Maestro source snapshots.
-- This migration does not read or modify user_comics, existing master tables,
-- subscription data, or any storage object.
create schema if not exists mc_master_stage;
revoke all on schema mc_master_stage from public, anon, authenticated, service_role;
create table if not exists mc_master_stage.snapshots(
 source_commit text primary key check(source_commit ~ '^[0-9a-f]{40}$'),
 index_issue_count integer not null check(index_issue_count>=0),
 index_publisher_count integer not null check(index_publisher_count>=0),
 index_series_count integer not null check(index_series_count>=0),
 created_at timestamptz not null default now()
);
create table if not exists mc_master_stage.expected_files(
 source_commit text not null references mc_master_stage.snapshots(source_commit),
 source_path text not null check(source_path like 'master-data/%'),
 blob_sha text not null check(blob_sha ~ '^[0-9a-f]{40}$'),
 expected_bytes bigint not null check(expected_bytes>=0),
 source_kind text not null check(source_kind in ('publisher','index','manual','archive','cover_overrides')),
 primary key(source_commit,source_path),
 unique(source_commit,source_path,blob_sha,expected_bytes,source_kind)
);
create table if not exists mc_master_stage.loaded_files(
 source_commit text not null,
 source_path text not null,
 blob_sha text not null,
 expected_bytes bigint not null,
 source_kind text not null,
 source_text text not null,
 row_count integer not null check(row_count>=0),
 loaded_at timestamptz not null default now(),
 primary key(source_commit,source_path),
 foreign key(source_commit,source_path,blob_sha,expected_bytes,source_kind)
 references mc_master_stage.expected_files(source_commit,source_path,blob_sha,expected_bytes,source_kind),
 check(octet_length(convert_to(source_text,'UTF8'))=expected_bytes),
 check(encode(extensions.digest(convert_to('blob '||expected_bytes::text,'UTF8')||decode('00','hex')||convert_to(source_text,'UTF8'),'sha1'),'hex')=blob_sha),
 check(case source_kind
 when 'publisher' then jsonb_typeof(source_text::jsonb)='array' and jsonb_array_length(source_text::jsonb)=row_count
 when 'manual' then jsonb_typeof(source_text::jsonb->'items')='array' and jsonb_array_length(source_text::jsonb->'items')=row_count
 when 'archive' then jsonb_typeof(source_text::jsonb->'items')='array' and jsonb_array_length(source_text::jsonb->'items')=row_count
 when 'index' then jsonb_typeof(source_text::jsonb->'publishers')='array' and jsonb_array_length(source_text::jsonb->'publishers')=row_count
 when 'cover_overrides' then jsonb_typeof(source_text::jsonb)='object'
 else false end)
);
alter table mc_master_stage.snapshots enable row level security;
alter table mc_master_stage.expected_files enable row level security;
alter table mc_master_stage.loaded_files enable row level security;
revoke all on all tables in schema mc_master_stage from public, anon, authenticated, service_role;
-- Do not grant any browser-facing rights. Certification is a separate operation.
create or replace view mc_master_stage.progress with (security_invoker=true) as
select s.source_commit,s.index_issue_count,s.index_publisher_count,s.index_series_count,
 count(e.source_path) as expected_files,
 count(l.source_path) as verified_files,
 coalesce(sum(l.row_count) filter(where l.source_kind='publisher'),0) as verified_publisher_rows,
 coalesce(sum(l.row_count) filter(where l.source_kind='manual'),0) as verified_manual_rows,
 coalesce(sum(l.row_count) filter(where l.source_kind='archive'),0) as verified_archive_rows,
 coalesce(sum(l.expected_bytes),0) as verified_source_bytes
from mc_master_stage.snapshots s
left join mc_master_stage.expected_files e on e.source_commit=s.source_commit
left join mc_master_stage.loaded_files l on l.source_commit=e.source_commit and l.source_path=e.source_path
group by s.source_commit,s.index_issue_count,s.index_publisher_count,s.index_series_count;
revoke all on mc_master_stage.progress from public, anon, authenticated, service_role;;
