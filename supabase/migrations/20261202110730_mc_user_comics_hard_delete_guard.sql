-- Prevent authenticated clients from bypassing the versioned CAS tombstone workflow.
-- V4 deletion is an UPDATE to metadata.deleted via mc_sync_delete_v4, never a hard DELETE.
drop policy if exists user_comics_delete_own on public.user_comics;
revoke delete on table public.user_comics from public, anon, authenticated;
