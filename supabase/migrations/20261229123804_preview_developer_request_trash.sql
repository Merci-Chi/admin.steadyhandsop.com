-- Keep customer submissions and their original status intact.
-- The existing active-ADMIN SELECT/UPDATE RLS policies continue to protect the table.
alter table public.preview_developer_requests
  add column if not exists deleted_at timestamptz;
grant update(deleted_at) on public.preview_developer_requests to authenticated;
create index if not exists preview_dev_active_status_created_idx
  on public.preview_developer_requests(status, created_at desc, id)
  where deleted_at is null;
