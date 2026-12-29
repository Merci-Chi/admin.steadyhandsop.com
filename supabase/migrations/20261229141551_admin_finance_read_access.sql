-- An active admin may read all recorded manual payments, but clients retain their own-only policy.
alter table public.portal_manual_payments enable row level security;
grant select on public.portal_manual_payments to authenticated;
create policy admin_finance_manual_read on public.portal_manual_payments for select to authenticated
 using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));

-- The private receipt worker metadata is accessible only via the authenticated admin Edge Function.
grant usage on schema sh_receipts to service_role;
grant select (payment_id,state,accepted_at,attempts) on sh_receipts.jobs to service_role;
create or replace function public.sh_admin_finance_receipt_states()
returns table(payment_id text,state text,accepted_at timestamptz,attempts integer)
language sql stable security invoker set search_path='' as $$
 select j.payment_id,j.state,j.accepted_at,j.attempts from sh_receipts.jobs j
$$;
revoke all on function public.sh_admin_finance_receipt_states() from public,anon,authenticated;
grant execute on function public.sh_admin_finance_receipt_states() to service_role;
