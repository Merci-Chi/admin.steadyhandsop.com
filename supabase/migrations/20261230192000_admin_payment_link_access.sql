-- New administrator-generated checkout requests must not be modified by
-- older broad Square staff policies. Existing source records are unaffected.
create policy admin_payment_link_admin_only on public.square
as restrictive for all to authenticated
using (
  source <> 'admin_payment_link' or exists (
    select 1 from public.team_permissions p
    where p.user_id = (select auth.uid()) and p.role = 'ADMIN' and p.active is true
  )
)
with check (
  source <> 'admin_payment_link' or exists (
    select 1 from public.team_permissions p
    where p.user_id = (select auth.uid()) and p.role = 'ADMIN' and p.active is true
  )
);
