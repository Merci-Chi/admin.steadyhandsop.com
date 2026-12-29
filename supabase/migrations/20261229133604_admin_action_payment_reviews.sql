-- Administrative review is independent of a payment's original status.
-- Restoring a review retains the previous reviewer/time; no payment is edited.
create table if not exists public.admin_action_payment_reviews (
  payment_id uuid primary key references public.payments(id) on delete cascade,
  reviewed_at timestamptz not null default now(),
  reviewed_by uuid not null default auth.uid(),
  restored_at timestamptz,
  restored_by uuid,
  constraint admin_action_review_restore_pair check ((restored_at is null) = (restored_by is null))
);
alter table public.admin_action_payment_reviews enable row level security;
revoke all on table public.admin_action_payment_reviews from public, anon, authenticated;
grant select, insert, update on table public.admin_action_payment_reviews to authenticated;
grant select, insert, update on table public.admin_action_payment_reviews to service_role;
create policy admin_payment_reviews_read on public.admin_action_payment_reviews for select to authenticated
 using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'));
create policy admin_payment_reviews_insert on public.admin_action_payment_reviews for insert to authenticated
 with check (reviewed_by=(select auth.uid()) and restored_at is null and restored_by is null
 and exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN')
 and exists(select 1 from public.payments pay where pay.id=payment_id and upper(pay.status) in ('FAILED','DECLINED')));
create policy admin_payment_reviews_update on public.admin_action_payment_reviews for update to authenticated
 using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN'))
 with check (coalesce(restored_by,reviewed_by)=(select auth.uid())
 and exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active is true and upper(p.role)='ADMIN')
 and exists(select 1 from public.payments pay where pay.id=payment_id and upper(pay.status) in ('FAILED','DECLINED')));

create or replace function public.sh_admin_review_payment_attempts(p_ids uuid[],p_restore boolean default false)
returns integer language plpgsql security invoker set search_path='' as $$
declare actor uuid := auth.uid(); wanted integer; changed integer;
begin
 if actor is null or not exists(select 1 from public.team_permissions p where p.user_id=actor and p.active is true and upper(p.role)='ADMIN') then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 if p_ids is null or cardinality(p_ids)<1 or cardinality(p_ids)>1000 then raise exception 'Choose 1–1000 payment records'; end if;
 select count(distinct id) into wanted from unnest(p_ids) as t(id);
 if wanted<>cardinality(p_ids) then raise exception 'Duplicate or invalid payment reference'; end if;
 if (select count(*) from public.payments p where p.id=any(p_ids) and upper(p.status) in ('FAILED','DECLINED'))<>wanted then
  raise exception 'One or more attempts are no longer eligible; refresh the Action Center';
 end if;
 if p_restore then
  update public.admin_action_payment_reviews set restored_at=now(),restored_by=actor
   where payment_id=any(p_ids) and restored_at is null;
 else
  insert into public.admin_action_payment_reviews(payment_id,reviewed_by,reviewed_at)
   select id,actor,now() from unnest(p_ids) as t(id)
   on conflict (payment_id) do update set reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by,restored_at=null,restored_by=null
   where public.admin_action_payment_reviews.restored_at is not null;
 end if;
 get diagnostics changed = row_count;
 if changed<>wanted then raise exception 'Review state changed; refresh the Action Center'; end if;
 return changed;
end $$;
revoke all on function public.sh_admin_review_payment_attempts(uuid[],boolean) from public, anon;
grant execute on function public.sh_admin_review_payment_attempts(uuid[],boolean) to authenticated;
