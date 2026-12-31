-- Google review display and private client associations.
begin;
create table public.sh_website_reviews (
  id uuid primary key default gen_random_uuid(),
  author text not null check (length(btrim(author)) between 1 and 200),
  reviewed_on date not null,
  rating smallint not null check (rating between 1 and 5),
  body text not null check (length(btrim(body)) between 1 and 16000),
  sort_order integer not null default 100 check (sort_order between 0 and 1000000),
  published boolean not null default true,
  site_urls text[] not null default '{}' check (cardinality(site_urls)<=20),
  updated_at timestamptz not null default now()
);
create table public.sh_website_review_clients (
  review_id uuid primary key references public.sh_website_reviews(id) on delete cascade,
  client_id uuid not null references public.admin_client_records(id) on delete cascade
);
create index sh_website_review_clients_client_idx on public.sh_website_review_clients(client_id);
alter table public.sh_website_reviews enable row level security;
alter table public.sh_website_review_clients enable row level security;
revoke all on public.sh_website_reviews,public.sh_website_review_clients from public,anon,authenticated;
grant select on public.sh_website_reviews to anon,authenticated;
grant insert,update,delete on public.sh_website_reviews to authenticated;
grant select,insert,update,delete on public.sh_website_review_clients to authenticated;
create policy sh_reviews_public_read on public.sh_website_reviews for select to anon,authenticated using (published);
create policy sh_reviews_admin on public.sh_website_reviews for all to authenticated using (
  exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN')
) with check (
  exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN')
);
create policy sh_review_clients_admin on public.sh_website_review_clients for all to authenticated using (
  exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN')
) with check (
  exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN')
);
create function public.sh_save_website_review(p_id uuid,p_author text,p_reviewed_on date,p_rating integer,p_body text,p_sort_order integer,p_published boolean,p_client uuid,p_site_urls text[])
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_url text; v_urls text[]:=coalesce(p_site_urls,'{}');
begin
  if not exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN') then raise exception 'Active administrator required'; end if;
  if p_client is null and cardinality(v_urls)>0 then raise exception 'Select a client before publishing website links'; end if;
  if p_client is not null and not exists(select 1 from public.admin_client_records c where c.id=p_client and c.deleted_at is null) then raise exception 'Client not found'; end if;
  foreach v_url in array v_urls loop
    if v_url is null or length(v_url)>2048 or v_url !~* '^(https?://)?[a-z0-9][a-z0-9.-]*\.[a-z]{2,}([:/?#][^[:space:]]*)?$' or not (
      exists(select 1 from public.admin_client_records c where c.id=p_client and c.deleted_at is null and btrim(c.site_url)=v_url)
      or exists(select 1 from public.admin_client_websites w where w.client_id=p_client and w.deleted_at is null and btrim(w.site_url)=v_url)
    ) then raise exception 'Website link must belong to the chosen active client'; end if;
  end loop;
  if p_id is null then
    insert into public.sh_website_reviews(author,reviewed_on,rating,body,sort_order,published,site_urls)
      values(btrim(p_author),p_reviewed_on,p_rating,btrim(p_body),p_sort_order,p_published,v_urls) returning id into v_id;
  else
    update public.sh_website_reviews set author=btrim(p_author),reviewed_on=p_reviewed_on,rating=p_rating,body=btrim(p_body),sort_order=p_sort_order,published=p_published,site_urls=v_urls,updated_at=now() where id=p_id returning id into v_id;
    if v_id is null then raise exception 'Review no longer exists'; end if;
  end if;
  if p_client is null then delete from public.sh_website_review_clients where review_id=v_id;
  else insert into public.sh_website_review_clients(review_id,client_id) values(v_id,p_client) on conflict(review_id) do update set client_id=excluded.client_id; end if;
  return v_id;
end $$;
revoke all on function public.sh_save_website_review(uuid,text,date,integer,text,integer,boolean,uuid,text[]) from public,anon,authenticated;
grant execute on function public.sh_save_website_review(uuid,text,date,integer,text,integer,boolean,uuid,text[]) to authenticated;
insert into public.sh_website_reviews(author,reviewed_on,rating,body,sort_order) values
('Destination Guide','2026-12-30',5,'Steady Hands has done so much for my website. They listen to what you need. Take your existing website or creating you a new one .your vision along side their vision and create you a wonderful product. Easy to work and very customer friendly .
I have spent thousands and thousands of dollars on my Website before  and never have had it as impeccable as it looks right now.
Everything is in one portal.You can see all of your reservations. You can see all of your emails.
Highly recommend I give Steady Hands  ⭐️⭐️⭐️⭐️⭐️
Vacation Destinations Florida',1),
('Vicenta Burgos','2026-12-29',5,'(Translated by Google) I''m happy with Kiara''s patience and work. She''s an excellent person, very reliable.

(Original)
Estoy contenta con la paciencia y el trabajo de kiara. Es una exelente persona, muy confiable.',2),
('Don White','2026-12-28',5,'I am far beyond satisfied with Steady Hands LLC!
Kiara has helped me far more than what I expected.
I love my website but what’s better than that is shes there to answer any questions at anytime. Shes gets results faster than I can explain a change on my page.
I recommend Steady Hands LLC 100%',3),
('Edson Zuleta','2026-12-28',5,'If there’s anyone who genuinely cares about you, it’s definitely this individual. Steady hands couldn’t be a more suitable name for a person who helps guide you and takes very good care of their clients.
Will continue to do business! Thanks for all of your help!',4),
('123 Notary','2026-12-28',5,'Excellent business. Kiara is the best. So many options for setting up your business. She''s prompt professional and has reasonable pricing.',5),
('Vanessa Milhouse','2026-12-27',5,'Steady Hands LLC is a wonderful help to anyone looking to start a business and could use some assistance with business services. I hope more people can experience the work they do to help out',6);
commit;