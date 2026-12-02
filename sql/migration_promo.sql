-- ============================================================
-- MYLENA — campanha: Completo em hiper promoção (só hoje)
-- Rode depois de schema.sql e migration_nexus.sql.
-- Idempotente.
-- ============================================================

-- preço "de" (riscado) pra vitrine
alter table public.products
  add column if not exists compare_price_cents integer;

-- ---------- Provadinha: teste de 7 dias, pouco conteúdo ----------
update public.products
   set name = 'Provadinha 7 dias',
       description = '10 fotos + 2 vídeos curtos. Acesso por 7 dias.',
       price_cents = 1990,
       compare_price_cents = null,
       sort = 1,
       active = true
 where id = 'provadinha';

-- ---------- Completo: 64,00 normal / 42,20 só hoje ----------
update public.products
   set name = 'Privadinho Completo',
       description = '320+ mídias, vídeos longos, vitalício. Promoção de hoje.',
       price_cents = 4220,            -- cobrado no PIX hoje
       compare_price_cents = 6400,    -- preço cheio (riscado)
       sort = 2,
       active = true
 where id = 'completo';

-- ---------- Sem Limites ----------
update public.products
   set name = 'Sem Limites',
       description = 'Tudo do completo + custom + chamadas + VIP.',
       price_cents = 8990,
       compare_price_cents = null,
       sort = 3,
       active = true
 where id = 'semlimites';

-- garante que existe (caso o schema tenha sido rodado antes)
insert into public.products (id, name, description, price_cents, currency, sort, compare_price_cents)
values
  ('provadinha', 'Provadinha 7 dias',    '10 fotos + 2 vídeos curtos. Acesso por 7 dias.',      1990, 'BRL', 1, null),
  ('completo',   'Privadinho Completo',  '320+ mídias, vídeos longos, vitalício. Promoção de hoje.', 4220, 'BRL', 2, 6400),
  ('semlimites', 'Sem Limites',          'Tudo do completo + custom + chamadas + VIP.',         8990, 'BRL', 3, null)
on conflict (id) do update
  set name = excluded.name,
      description = excluded.description,
      price_cents = excluded.price_cents,
      compare_price_cents = excluded.compare_price_cents,
      sort = excluded.sort;

-- conferir
-- select id, name, price_cents, compare_price_cents from public.products order by sort;

-- ============================================================
-- VIRADA DA PROMOÇÃO (rodar amanhã, ou agendar)
-- volta o Completo pro preço cheio de R$ 64,00
-- ============================================================
-- update public.products
--    set price_cents = 6400,
--        compare_price_cents = null,
--        description = '320+ mídias, vídeos longos, vitalício.'
--  where id = 'completo';
