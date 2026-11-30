ALTER TABLE public.news_articles
DROP CONSTRAINT IF EXISTS news_articles_publication_status_check;

ALTER TABLE public.news_articles
ADD CONSTRAINT news_articles_publication_status_check
CHECK (publication_status IN ('disabled', 'published'));

CREATE INDEX IF NOT EXISTS news_articles_public_published_idx
ON public.news_articles (created_at DESC)
WHERE publication_status = 'published'
AND editorial_status = 'approved_not_published';
