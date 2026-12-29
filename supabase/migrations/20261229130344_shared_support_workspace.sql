-- Preserve all existing email tickets and their references.
alter table public.sh_email_support_tickets
  add column app_key text not null default 'email'
    check(app_key in ('email','admin','website','portal','outreach','team','onboarding','training','demo','checkout')),
  add column deleted_at timestamptz,
  add column occurrence_count integer not null default 1 check(occurrence_count>=1),
  add column last_seen_at timestamptz;
alter table public.sh_email_support_tickets alter column last_seen_at set default now();
grant update(deleted_at) on public.sh_email_support_tickets to authenticated;
create index sh_support_active_status_idx on public.sh_email_support_tickets(status,created_at desc) where deleted_at is null;
create index sh_support_report_group_idx on public.sh_email_support_tickets(app_key,error_code,operation,reporter_user_id,last_seen_at desc) where deleted_at is null;
-- Only the trusted Edge Function can call this. No browser INSERT, DELETE,
-- or diagnostics modification grants. Explicit anonymous reports are capped.
create function public.sh_record_site_support(p_app text,p_operation text,p_error text,p_user uuid,p_manual boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_now timestamptz:=now();
  v_window timestamptz:=v_now-interval '15 minutes';
  v_reference uuid;
  v_code text;
  v_existing uuid;
  v_count bigint;
begin
  if p_app is null or p_app not in ('email','admin','website','portal','outreach','team','onboarding','training','demo','checkout')
    or p_operation is null or p_operation not in ('page','sign_in','form','payment','email','other')
    or p_error is null or p_error not in ('app_runtime','app_request','app_reported')
    or p_manual is null or (p_user is null and not p_manual)
    or (p_manual<>(p_error='app_reported')) then
    return jsonb_build_object('ok',false,'reason','invalid');
  end if;
  perform pg_advisory_xact_lock(842716310);
  select coalesce(sum(occurrence_count),0) into v_count
  from public.sh_email_support_tickets where error_code in ('app_runtime','app_request','app_reported')
  and last_seen_at>=v_window and reporter_user_id is not distinct from p_user;
  if v_count >= (case when p_user is null then 40 else 12 end) then
    return jsonb_build_object('ok',false,'reason','rate_limited');
  end if;
  select coalesce(sum(occurrence_count),0) into v_count
  from public.sh_email_support_tickets where error_code in ('app_runtime','app_request','app_reported') and last_seen_at>=v_window;
  if v_count>=240 then return jsonb_build_object('ok',false,'reason','rate_limited'); end if;
  select id,support_code into v_existing,v_code from public.sh_email_support_tickets
  where app_key=p_app and operation=p_operation and error_code=p_error
    and reporter_user_id is not distinct from p_user and status='open' and deleted_at is null and last_seen_at>=v_window
  order by last_seen_at desc limit 1 for update;
  if v_existing is not null then
    update public.sh_email_support_tickets set occurrence_count=occurrence_count+1,last_seen_at=v_now where id=v_existing;
  else
    v_reference:=gen_random_uuid();
    v_code:=upper(left(v_reference::text,8));
    insert into public.sh_email_support_tickets(reference,support_code,app_key,source,
      error_code,operation,reporter_user_id,priority,created_at,last_seen_at)
    values(v_reference,v_code,p_app,'reported',p_error,p_operation,p_user,
      case when p_manual then 'normal' when p_operation='payment' then 'high' else 'low' end,v_now,v_now);
  end if;
  return jsonb_build_object('ok',true,'support_code',v_code);
end;
$$;
revoke all on function public.sh_record_site_support(text,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.sh_record_site_support(text,text,text,uuid,boolean) to service_role;
