'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const sql=fs.readFileSync('sql/mc_sync_delete_v4_cas_tombstone.sql','utf8');
const migration=fs.readFileSync('supabase/migrations/20261202095822_mc_sync_delete_v4_cas_tombstone.sql','utf8');
test('deployed tombstone is authenticated, invoker-scoped and owner-bound',()=>{
 assert.equal(sql,migration,'SQL copy must match the applied migration');
 assert.doesNotMatch(sql,/REVIEW ONLY: NOT DEPLOYED/);
 assert.match(sql,/security invoker/i);
 assert.match(sql,/auth\.uid\(\)/i);
 assert.match(sql,/where user_id=v_uid[\s\S]*?local_id=p_local_id/i);
 assert.match(sql,/revoke all on function public\.mc_sync_delete_v4\(text,timestamptz\) from public, anon/i);
 assert.match(sql,/grant execute on function public\.mc_sync_delete_v4\(text,timestamptz\) to authenticated/i);
});
test('tombstone requires CAS and never hard-deletes records or covers',()=>{
 assert.match(sql,/updated_at=p_expected_updated_at/i);
 assert.match(sql,/coalesce\(metadata->>'deleted','false'\)<>'true'/i);
 assert.match(sql,/jsonb_set\(\s*jsonb_set/i);
 assert.match(sql,/updated_at=greatest\(clock_timestamp\(\),updated_at \+ interval '1 microsecond'\)/i);
 assert.doesNotMatch(sql,/\bdelete\s+from\b/i);
 assert.doesNotMatch(sql,/\btruncate\b/i);
 assert.doesNotMatch(sql,/storage\.objects/i);
});
test('conflict does not report a successful deletion',()=>{
 assert.match(sql,/if v_row is null then[\s\S]*?return jsonb_build_object\('state','conflict'\)/i);
 assert.match(sql,/return jsonb_build_object\(\s*'state','deleted'/i);
});
test('trigger-overridden timestamp must fail closed and roll back',()=>{
 assert.match(sql,/v_row\.updated_at <= p_expected_updated_at/);
 assert.match(sql,/raise exception 'CAS version did not advance/);
 assert.match(sql,/errcode='40001'/);
 assert.match(sql,/trg_user_comics_updated_at/);
});
test('scoped user_comics trigger preserves monotonic explicit CAS versions',()=>{
 assert.match(sql,/create or replace function public\.mc_user_comics_updated_at_monotonic\(\)/i);
 assert.match(sql,/new\.updated_at <= old\.updated_at/i);
 assert.match(sql,/greatest\(clock_timestamp\(\), old\.updated_at \+ interval '1 microsecond'\)/i);
 assert.match(sql,/create trigger trg_user_comics_updated_at[\s\S]*?on public\.user_comics/i);
 assert.doesNotMatch(sql,/create or replace function public\.set_updated_at\(/i);
});

const hardDeleteSql=fs.readFileSync('sql/mc_user_comics_hard_delete_guard.sql','utf8');
const hardDeleteMigration=fs.readFileSync('supabase/migrations/20261202110730_mc_user_comics_hard_delete_guard.sql','utf8');

test('authenticated clients cannot bypass CAS tombstones with a hard DELETE',()=>{
 assert.equal(hardDeleteSql,hardDeleteMigration,'Hard-delete guard SQL copy must match the migration');
 assert.ok(hardDeleteSql.includes('drop policy if exists user_comics_delete_own on public.user_comics;'))
 assert.ok(hardDeleteSql.includes('revoke delete on table public.user_comics from public, anon, authenticated;'))
 assert.equal(hardDeleteSql.toLowerCase().includes('grant delete'),false);
});
