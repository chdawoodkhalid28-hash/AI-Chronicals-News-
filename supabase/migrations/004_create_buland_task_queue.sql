CREATE TABLE IF NOT EXISTS public.buland_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_type text NOT NULL CHECK (task_type IN ('database_health_check')),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 8192),
  result jsonb,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 5),
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_until timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS buland_tasks_claim_idx
  ON public.buland_tasks (available_at, created_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS buland_tasks_lease_idx
  ON public.buland_tasks (locked_until)
  WHERE status = 'running';

ALTER TABLE public.buland_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buland_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.buland_tasks TO service_role;

CREATE OR REPLACE FUNCTION public.claim_buland_task(
  p_worker_id text,
  p_lease_seconds integer DEFAULT 90
)
RETURNS SETOF public.buland_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) < 8 OR length(p_worker_id) > 120 THEN
    RAISE EXCEPTION 'invalid worker id' USING ERRCODE = '22023';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds < 15 OR p_lease_seconds > 300 THEN
    RAISE EXCEPTION 'invalid lease duration' USING ERRCODE = '22023';
  END IF;

  UPDATE public.buland_tasks AS t
  SET status = 'failed',
      last_error = COALESCE(t.last_error, 'Worker lease expired after the final attempt'),
      locked_at = NULL,
      locked_until = NULL,
      locked_by = NULL,
      updated_at = now(),
      finished_at = now()
  WHERE t.status = 'running'
    AND t.locked_until < now()
    AND t.attempts >= t.max_attempts;

  RETURN QUERY
  WITH candidate AS (
    SELECT t.id
    FROM public.buland_tasks AS t
    WHERE (
      (t.status = 'queued' AND t.available_at <= now())
      OR
      (t.status = 'running' AND t.locked_until < now())
    )
    AND t.attempts < t.max_attempts
    ORDER BY t.available_at ASC, t.created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.buland_tasks AS t
  SET status = 'running',
      attempts = t.attempts + 1,
      locked_at = now(),
      locked_until = now() + make_interval(secs => p_lease_seconds),
      locked_by = p_worker_id,
      updated_at = now(),
      last_error = NULL
  FROM candidate
  WHERE t.id = candidate.id
  RETURNING t.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_buland_task(
  p_task_id uuid,
  p_worker_id text,
  p_succeeded boolean,
  p_result jsonb DEFAULT NULL,
  p_error text DEFAULT NULL,
  p_retry boolean DEFAULT false
)
RETURNS SETOF public.buland_tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_worker_id IS NULL OR length(p_worker_id) < 8 OR length(p_worker_id) > 120 THEN
    RAISE EXCEPTION 'invalid worker id' USING ERRCODE = '22023';
  END IF;
  IF p_result IS NOT NULL AND pg_column_size(p_result) > 32768 THEN
    RAISE EXCEPTION 'task result too large' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  UPDATE public.buland_tasks AS t
  SET status = CASE
        WHEN p_succeeded THEN 'succeeded'
        WHEN p_retry AND t.attempts < t.max_attempts THEN 'queued'
        ELSE 'failed'
      END,
      result = CASE WHEN p_succeeded THEN COALESCE(p_result, '{}'::jsonb) ELSE NULL END,
      last_error = CASE WHEN p_succeeded THEN NULL ELSE left(COALESCE(p_error, 'Task failed'), 1000) END,
      available_at = CASE
        WHEN NOT p_succeeded AND p_retry AND t.attempts < t.max_attempts
        THEN now() + make_interval(secs => LEAST(300, 5 * power(2, GREATEST(t.attempts - 1, 0))::integer))
        ELSE t.available_at
      END,
      locked_at = NULL,
      locked_until = NULL,
      locked_by = NULL,
      updated_at = now(),
      finished_at = CASE
        WHEN p_succeeded OR NOT (p_retry AND t.attempts < t.max_attempts) THEN now()
        ELSE NULL
      END
  WHERE t.id = p_task_id
    AND t.status = 'running'
    AND t.locked_by = p_worker_id
  RETURNING t.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_buland_task(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_buland_task(uuid, text, boolean, jsonb, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_buland_task(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_buland_task(uuid, text, boolean, jsonb, text, boolean) TO service_role;
