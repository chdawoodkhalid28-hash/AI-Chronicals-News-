-- Enable automatic website publication immediately after explicit admin approval.
-- Editorial verification and admin approval remain mandatory. Video generation/publication stays disabled.
alter table public.news_articles
  drop constraint if exists news_articles_publication_status_check;
alter table public.news_articles
  add constraint news_articles_publication_status_check
  check (publication_status in ('disabled', 'published'));

create index if not exists news_articles_public_published_idx
  on public.news_articles(created_at desc)
  where publication_status = 'published' and editorial_status = 'approved_not_published';
