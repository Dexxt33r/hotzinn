-- Migration already applied to the linked Supabase project (20261202183201).
-- Keep this file in Git so the repository migration history matches production.
create index if not exists entitlements_product_id_idx on public.entitlements(product_id);
create index if not exists entitlements_source_purchase_idx on public.entitlements(source_purchase);
create index if not exists purchases_product_id_idx on public.purchases(product_id);
