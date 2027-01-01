create table public.admin_social_prospects (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('instagram','facebook')),
  handle text not null check (handle = lower(handle) and handle ~ '^[a-z0-9_][a-z0-9_.-]{0,99}$'),
  name text not null default '' check (char_length(name)<=120),
  category text not null default 'Other' check (char_length(category)<=80),
  status text not null default 'new' check (status in ('new','followed','contacted','skipped')),
  notes text not null default '' check (char_length(notes)<=2000),
  created_at timestamptz not null default now(),
  unique(platform,handle)
);
alter table public.admin_social_prospects enable row level security;
revoke all on public.admin_social_prospects from anon, authenticated;
grant select, insert, update on public.admin_social_prospects to authenticated;
create policy "Active admins read prospects" on public.admin_social_prospects for select to authenticated
using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN'));
create policy "Active admins add prospects" on public.admin_social_prospects for insert to authenticated
with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN'));
create policy "Active admins update prospects" on public.admin_social_prospects for update to authenticated
using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN'))
with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and upper(p.role)='ADMIN'));

insert into public.admin_social_prospects (platform,handle,category) values
('instagram','cleanedbyherllc','Cleaning & Landscaping'),
('instagram','maliscleaningco','Cleaning & Landscaping'),
('instagram','happyhomesrg','Cleaning & Landscaping'),
('instagram','panefreecleaning','Cleaning & Landscaping'),
('instagram','viplandscapinglv','Cleaning & Landscaping'),
('instagram','advantagelandscape','Cleaning & Landscaping'),
('instagram','scottslandscapinglv','Cleaning & Landscaping'),
('instagram','hairbyjenniferbailey','Beauty & Wellness'),
('instagram','from_roots_to_royalty','Beauty & Wellness'),
('instagram','ill_be_hair_4_you_always','Beauty & Wellness'),
('instagram','modesalonlv','Beauty & Wellness'),
('instagram','nailsby_yanna','Beauty & Wellness'),
('instagram','hairbyyazzilozano','Beauty & Wellness'),
('instagram','beautybykyrsta','Beauty & Wellness'),
('instagram','xioaesthetics','Beauty & Wellness'),
('instagram','itsjewelsxesthetics','Beauty & Wellness'),
('instagram','milaaestheticslv','Beauty & Wellness'),
('instagram','alro_details','Auto & Detailing'),
('instagram','413mobiledetailing','Auto & Detailing'),
('instagram','luckydaydetail','Auto & Detailing'),
('instagram','spotfree4melv','Auto & Detailing'),
('instagram','keepitclean_lv','Auto & Detailing'),
('instagram','ultraglodetailing','Auto & Detailing'),
('instagram','holeshotdetail','Auto & Detailing'),
('instagram','mobileautospalv','Auto & Detailing'),
('instagram','jamiesbakerylv','Food & Baking'),
('instagram','desoogoodbakingco','Food & Baking'),
('instagram','paintedsugarbakery','Food & Baking'),
('instagram','maryscakeslv','Food & Baking'),
('instagram','honeybearbakerylv','Food & Baking'),
('instagram','desertlilysbakery','Food & Baking'),
('instagram','empanada.factorylv','Food & Baking'),
('instagram','empanadas_702','Food & Baking'),
('instagram','nobl_vegas','Food & Baking'),
('instagram','taco.avelv','Food & Baking'),
('instagram','luxeballoonslv','Shops & Events'),
('instagram','laurenslavishparties_rentals','Shops & Events'),
('instagram','slideintovegas','Shops & Events'),
('instagram','forthelove.lv','Shops & Events'),
('instagram','sunlightlovershop','Shops & Events'),
('instagram','thegoodwolflv','Shops & Events'),
('instagram','thewritersblocklv','Shops & Events'),
('instagram','msmercantilelv','Shops & Events'),
('instagram','maisonfleuriecom','Shops & Events'),
('instagram','dotyoriginals','Shops & Events'),
('instagram','mystical_spray_artist','Shops & Events'),
('instagram','togethernplay','Shops & Events'),
('instagram','xsqisitsana','Shops & Events'),
('instagram','beaddroplv','Shops & Events'),
('instagram','candccraftingstudio','Shops & Events')
on conflict(platform,handle) do nothing;
