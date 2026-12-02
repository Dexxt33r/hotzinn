
create extension if not exists pgcrypto;

create table if not exists public.products (
 id text primary key, name text not null, description text,
 price_cents integer not null check(price_cents>=0),
 compare_price_cents integer, currency text not null default 'BRL',
 stripe_price_id text, active boolean not null default true,
 sort integer not null default 0, created_at timestamptz not null default now()
);
insert into public.products(id,name,description,price_cents,compare_price_cents,currency,sort)
values
('provadinha','Provadinha 7 dias','10 fotos + 2 vídeos curtos. Acesso por 7 dias.',1990,null,'BRL',1),
('completo','Privadinho Completo','320+ mídias, vídeos longos, vitalício. Promoção de hoje.',4220,6400,'BRL',2),
('semlimites','Sem Limites','Tudo do completo + custom + chamadas + VIP.',8990,null,'BRL',3)
on conflict(id) do update set name=excluded.name,description=excluded.description,
 price_cents=excluded.price_cents,compare_price_cents=excluded.compare_price_cents,
 currency=excluded.currency,sort=excluded.sort;

create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 email text, name text, created_at timestamptz not null default now()
);
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.profiles(id,email,name)
 values(new.id,new.email,coalesce(new.raw_user_meta_data->>'name',split_part(new.email,'@',1)))
 on conflict(id) do nothing;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
 for each row execute function public.handle_new_user();

create table if not exists public.purchases (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 product_id text not null references public.products(id),
 provider text not null, provider_payment_id text not null unique,
 amount_cents integer, currency text default 'BRL',
 status text not null default 'pending', raw jsonb,
 created_at timestamptz not null default now()
);
alter table public.purchases add column if not exists reference text;
alter table public.purchases add column if not exists pix_qr text;
alter table public.purchases add column if not exists pix_code text;
alter table public.purchases add column if not exists expires_at timestamptz;
alter table public.purchases add column if not exists paid_at timestamptz;
create index if not exists purchases_user_idx on public.purchases(user_id);
create unique index if not exists purchases_reference_key on public.purchases(reference) where reference is not null;
create index if not exists purchases_pending_idx on public.purchases(user_id,status) where status='pending';

create table if not exists public.entitlements (
 user_id uuid not null references auth.users(id) on delete cascade,
 product_id text not null references public.products(id),
 source_purchase uuid references public.purchases(id) on delete set null,
 granted_at timestamptz not null default now(), expires_at timestamptz,
 primary key(user_id,product_id)
);
create index if not exists entitlements_user_idx on public.entitlements(user_id);

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.purchases enable row level security;
alter table public.entitlements enable row level security;

drop policy if exists "profiles select own" on public.profiles;
create policy "profiles select own" on public.profiles for select to authenticated using((select auth.uid())=id);
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update to authenticated
 using((select auth.uid())=id) with check((select auth.uid())=id);
drop policy if exists "products read active" on public.products;
create policy "products read active" on public.products for select to anon,authenticated using(active=true);
drop policy if exists "purchases select own" on public.purchases;
create policy "purchases select own" on public.purchases for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "entitlements select own" on public.entitlements;
create policy "entitlements select own" on public.entitlements for select to authenticated
 using((select auth.uid())=user_id and (expires_at is null or expires_at>now()));

grant usage on schema public to anon,authenticated,service_role;
grant select on public.products to anon,authenticated;
grant select,update on public.profiles to authenticated;
grant select on public.purchases,public.entitlements to authenticated;
grant all on public.products,public.profiles,public.purchases,public.entitlements to service_role;
alter default privileges in schema public grant select on tables to anon,authenticated;

insert into storage.buckets(id,name,public) values('privado','privado',false)
on conflict(id) do update set public=false;
drop policy if exists "privado read entitled" on storage.objects;
create policy "privado read entitled" on storage.objects for select to authenticated
 using(bucket_id='privado' and exists(
  select 1 from public.entitlements e where e.user_id=(select auth.uid())
   and (e.expires_at is null or e.expires_at>now())
   and e.product_id=(storage.foldername(name))[1]
 ));
drop policy if exists "privado write service" on storage.objects;
create policy "privado write service" on storage.objects for insert to service_role with check(bucket_id='privado');

create or replace function public.grant_entitlement(
 p_user_id uuid,p_product_id text,p_purchase_id uuid,p_expires_at timestamptz default null
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.entitlements(user_id,product_id,source_purchase,expires_at)
 values(p_user_id,p_product_id,p_purchase_id,p_expires_at)
 on conflict(user_id,product_id) do update set
  source_purchase=excluded.source_purchase,
  expires_at=case
   when public.entitlements.expires_at is null or excluded.expires_at is null then null
   else greatest(public.entitlements.expires_at,excluded.expires_at)
  end;
end; $$;
create or replace function public.revoke_entitlement(p_user_id uuid,p_product_id text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin delete from public.entitlements where user_id=p_user_id and product_id=p_product_id; end; $$;

create or replace function public.begin_purchase(
 p_user_id uuid,p_product_id text,p_reference text,p_amount_cents integer,p_currency text default 'BRL'
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid;
begin
 if p_amount_cents is null or p_amount_cents<=0 then raise exception 'invalid_amount'; end if;
 if not exists(select 1 from public.products where id=p_product_id and active) then raise exception 'invalid_product'; end if;
 insert into public.purchases(user_id,product_id,provider,provider_payment_id,reference,amount_cents,currency,status)
 values(p_user_id,p_product_id,'nexuspag',p_reference,p_reference,p_amount_cents,coalesce(p_currency,'BRL'),'pending')
 on conflict(provider_payment_id) do update set reference=excluded.reference
 where public.purchases.status='pending'
 returning id into v_id;
 if v_id is null then raise exception 'purchase_not_pending'; end if;
 return v_id;
end; $$;

create or replace function public.confirm_purchase(
 p_reference text,p_provider_payment_id text,p_amount_cents integer,p_paid_at timestamptz,
 p_expires_at timestamptz,p_raw jsonb default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_purchase public.purchases%rowtype; v_expires timestamptz;
begin
 select * into v_purchase from public.purchases
 where reference=p_reference or provider_payment_id=p_reference for update;
 if not found then return jsonb_build_object('ok',false,'reason','purchase_not_found'); end if;
 if v_purchase.status='paid' then
  return jsonb_build_object('ok',true,'already',true,'purchase_id',v_purchase.id,
   'user_id',v_purchase.user_id,'product_id',v_purchase.product_id);
 end if;
 if v_purchase.status<>'pending' then return jsonb_build_object('ok',false,'reason','purchase_not_pending'); end if;
 if p_amount_cents is null or p_amount_cents<=0 or p_amount_cents<>v_purchase.amount_cents then
  return jsonb_build_object('ok',false,'reason','amount_mismatch');
 end if;
 if coalesce(v_purchase.currency,'BRL')<>'BRL' then
  return jsonb_build_object('ok',false,'reason','currency_mismatch');
 end if;
 update public.purchases set status='paid',paid_at=coalesce(p_paid_at,now()),
  provider_payment_id=coalesce(nullif(p_provider_payment_id,''),provider_payment_id),
  amount_cents=p_amount_cents,pix_qr=null,raw=coalesce(p_raw,raw)
 where id=v_purchase.id;
 if v_purchase.product_id='provadinha' then v_expires:=coalesce(p_expires_at,now()+interval '7 days');
 else v_expires:=p_expires_at; end if;
 perform public.grant_entitlement(v_purchase.user_id,v_purchase.product_id,v_purchase.id,v_expires);
 return jsonb_build_object('ok',true,'already',false,'purchase_id',v_purchase.id,
  'user_id',v_purchase.user_id,'product_id',v_purchase.product_id,'expires_at',v_expires);
exception when unique_violation then
 return jsonb_build_object('ok',false,'reason','provider_payment_id_conflict');
end; $$;

create or replace function public.fail_purchase(p_reference text,p_status text default 'expired')
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_status not in ('expired','failed') then raise exception 'invalid_status'; end if;
 update public.purchases set status=p_status where reference=p_reference and status='pending';
end; $$;

revoke all on function public.handle_new_user() from public,anon,authenticated;
revoke all on function public.grant_entitlement(uuid,text,uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.revoke_entitlement(uuid,text) from public,anon,authenticated;
revoke all on function public.begin_purchase(uuid,text,text,integer,text) from public,anon,authenticated;
revoke all on function public.confirm_purchase(text,text,integer,timestamptz,timestamptz,jsonb) from public,anon,authenticated;
revoke all on function public.fail_purchase(text,text) from public,anon,authenticated;
grant execute on function public.grant_entitlement(uuid,text,uuid,timestamptz) to service_role;
grant execute on function public.revoke_entitlement(uuid,text) to service_role;
grant execute on function public.begin_purchase(uuid,text,text,integer,text) to service_role;
grant execute on function public.confirm_purchase(text,text,integer,timestamptz,timestamptz,jsonb) to service_role;
grant execute on function public.fail_purchase(text,text) to service_role;

insert into public.products(id,name,description,price_cents,currency,sort,compare_price_cents)
values
('provadinha','Provadinha 7 dias','10 fotos + 2 vídeos curtos. Acesso por 7 dias.',1990,'BRL',1,null),
('completo','Privadinho Completo','320+ mídias, vídeos longos, vitalício. Promoção de hoje.',4220,'BRL',2,6400),
('semlimites','Sem Limites','Tudo do completo + custom + chamadas + VIP.',8990,'BRL',3,null)
on conflict(id) do update set name=excluded.name,description=excluded.description,
 price_cents=excluded.price_cents,compare_price_cents=excluded.compare_price_cents,sort=excluded.sort;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.products to anon, authenticated;
grant select on public.profiles to authenticated;
grant update(name) on public.profiles to authenticated;
grant select on public.purchases, public.entitlements to authenticated;
grant all on public.products, public.profiles, public.purchases, public.entitlements to service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public grant all on tables to service_role;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.grant_entitlement(uuid,text,uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.revoke_entitlement(uuid,text) from public, anon, authenticated;
revoke all on function public.begin_purchase(uuid,text,text,integer,text) from public, anon, authenticated;
revoke all on function public.confirm_purchase(text,text,integer,timestamptz,timestamptz,jsonb) from public, anon, authenticated;
revoke all on function public.fail_purchase(text,text) from public, anon, authenticated;
grant execute on function public.grant_entitlement(uuid,text,uuid,timestamptz) to service_role;
grant execute on function public.revoke_entitlement(uuid,text) to service_role;
grant execute on function public.begin_purchase(uuid,text,text,integer,text) to service_role;
grant execute on function public.confirm_purchase(text,text,integer,timestamptz,timestamptz,jsonb) to service_role;
grant execute on function public.fail_purchase(text,text) to service_role;
