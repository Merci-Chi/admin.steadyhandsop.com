-- Keep the existing admin-only table and RLS; add recoverable deletion.
alter table public.admin_expenses
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid;

create index if not exists admin_expenses_active_date
  on public.admin_expenses(expense_date desc,id) where deleted_at is null;

-- Audit timestamps and deletion actor come from the database, not a client clock.
create or replace function public.sh_admin_expense_audit_update()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := clock_timestamp();
  if new.deleted_at is null then
    new.deleted_by := null;
  elsif old.deleted_at is null then
    new.deleted_at := clock_timestamp();
    new.deleted_by := auth.uid();
  else
    new.deleted_at := old.deleted_at;
    new.deleted_by := old.deleted_by;
  end if;
  return new;
end $$;
revoke all on function public.sh_admin_expense_audit_update() from public,anon,authenticated;
create or replace trigger admin_expense_audit_update
before update on public.admin_expenses
for each row execute function public.sh_admin_expense_audit_update();
