-- Add private video asset support and source-credit metadata.
-- Safe to apply repeatedly; no existing media objects are changed.
alter table public.media_assets
  add column if not exists source_credit text not null default '',
  add column if not exists ai_generated boolean not null default false;

alter table public.media_assets
  drop constraint if exists media_assets_media_type_check;

alter table public.media_assets
  add constraint media_assets_media_type_check
  check (media_type in ('image','video','document','other'));

alter table public.media_assets
  drop constraint if exists media_assets_source_credit_check;

alter table public.media_assets
  add constraint media_assets_source_credit_check
  check (char_length(source_credit) <= 500);

create index if not exists media_assets_article_created_idx
  on public.media_assets(article_id, created_at desc);
