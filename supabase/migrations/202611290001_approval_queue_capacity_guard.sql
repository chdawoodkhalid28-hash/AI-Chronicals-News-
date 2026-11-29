-- Enforce the approval queue cap atomically, including concurrent inserts.
-- Existing-record upserts remain valid even when the queue is full.
create or replace function public.enforce_approval_queue_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(8421, 20);

  if not exists (
    select 1 from public.approval_queue where id = new.id
  ) and (
    select count(*) from public.approval_queue
  ) >= 20 then
    raise exception 'Approval queue is full (maximum 20 records)'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_approval_queue_capacity() from public, anon, authenticated;
grant execute on function public.enforce_approval_queue_capacity() to service_role;

drop trigger if exists approval_queue_capacity_guard on public.approval_queue;
create trigger approval_queue_capacity_guard
before insert on public.approval_queue
for each row execute function public.enforce_approval_queue_capacity();

notify pgrst, 'reload schema';
