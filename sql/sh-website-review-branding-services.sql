-- Display original client branding and service details in public reviews.
begin;
alter table public.sh_website_reviews
 add column business_name text not null default '' check(length(business_name)<=200),
 add column logo_url text not null default '' check(length(logo_url)<=2048 and (logo_url='' or logo_url ~* '^https://[^[:space:]@/]+/[^[:space:]]+$')),
 add column services text[] not null default '{}' check(cardinality(services)<=20 and length(array_to_string(services,chr(10)))<=3000);
create function public.sh_save_website_review_details(
 p_id uuid,p_author text,p_reviewed_on date,p_rating integer,p_body text,p_sort_order integer,p_published boolean,p_client uuid,p_site_urls text[],
 p_business_name text,p_logo_url text,p_services text[]
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_services text[];
begin
  -- The original invoker function validates the active administrator, linked client,
  -- and selected website URLs before saving the review and association atomically.
  v_id := public.sh_save_website_review(p_id,p_author,p_reviewed_on,p_rating,p_body,p_sort_order,p_published,p_client,p_site_urls);
  select coalesce(array_agg(btrim(s) order by ord),'{}'::text[]) into v_services
    from unnest(coalesce(p_services,'{}'::text[])) with ordinality as x(s,ord) where nullif(btrim(s),'') is not null;
  if exists(select 1 from unnest(v_services) s where length(s)>200) then raise exception 'Each service must be 200 characters or less'; end if;
  update public.sh_website_reviews set business_name=btrim(coalesce(p_business_name,'')),logo_url=btrim(coalesce(p_logo_url,'')),services=v_services where id=v_id;
  if not found then raise exception 'Review not found'; end if;
  return v_id;
end $$;
revoke all on function public.sh_save_website_review_details(uuid,text,date,integer,text,integer,boolean,uuid,text[],text,text,text[]) from public,anon,authenticated;
grant execute on function public.sh_save_website_review_details(uuid,text,date,integer,text,integer,boolean,uuid,text[],text,text,text[]) to authenticated;
-- Use the existing client directory's exact website records. Do not guess private client associations.
do $$
declare x record; v_review uuid; v_client uuid; v_site text;
begin
 for x in select * from (values
('Vicenta Burgos','Alterations Casa Victoria','Alterations Casa Victoria','https://alterationscasavictoria.com','https://alterationscasavictoria.com/images/logo.webp',array['Professional website']::text[]),
('Destination Guide','Vacation Destinations FL','Vacation Destinations FL LLC','https://vacationdestinationfl.com','https://vacationdestinationfl.com/images/brand-logo.png',array['Professional website','Business administration site']::text[]),
('Don White','Desert Forest Landscape','Desert Forest Landscape','https://dflandscape.com','https://dflandscape.com/images/logo.webp',array['Professional website','Professional business emails','Business cards','State & city business licenses','EIN']::text[]),
('Edson Zuleta','iPhone Doctor Vegas','Iphone Doctor','https://iphonedoctorvegas.com','https://iphonedoctorvegas.com/assets/logo.png',array['Professional website']::text[]),
('123 Notary','123 Notary',null,null,'',array['Business letterhead template','Business cards','Tri-fold brochure design','Business email signature']::text[]),
('Vanessa Milhouse','',null,null,'',array['Startup business plan']::text[])
 ) as v(author,business_name,client_name,site_url,logo_url,services) loop
  select id into strict v_review from public.sh_website_reviews where author=x.author;
  update public.sh_website_reviews set business_name=x.business_name,logo_url=x.logo_url,services=x.services,updated_at=now() where id=v_review;
  if x.client_name is not null then
   select c.id,c.site_url into strict v_client,v_site from public.admin_client_records c where c.deleted_at is null and c.company_name=x.client_name and rtrim(c.site_url,'/')=rtrim(x.site_url,'/');
   update public.sh_website_reviews set site_urls=array[v_site] where id=v_review;
   insert into public.sh_website_review_clients(review_id,client_id) values(v_review,v_client) on conflict(review_id) do update set client_id=excluded.client_id;
  end if;
 end loop;
end $$;
commit;