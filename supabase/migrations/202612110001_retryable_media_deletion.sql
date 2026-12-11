-- Retryable media deletion markers. Existing assets remain intact.
-- The API records intent before deleting private Blob bytes, then records completion
-- before removing metadata. Failed steps can be retried without losing the audit row.
alter table public.media_assets
  add column if not exists deletion_pending boolean not null default false,
  add column if not exists blob_deleted_at timestamptz;

create index if not exists media_assets_deletion_pending_idx
  on public.media_assets(deletion_pending)
  where deletion_pending = true;
