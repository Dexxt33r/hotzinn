-- Atualiza apenas o catálogo dos 3 produtos previstos pelo site.
insert into public.products(id,name,description,price_cents,currency,sort,compare_price_cents)
values
('provadinha','Provadinha 7 dias','10 fotos + 2 vídeos curtos. Acesso por 7 dias.',1990,'BRL',1,null),
('completo','Privadinho Completo','320+ mídias, vídeos longos, vitalício. Promoção de hoje.',4220,'BRL',2,6400),
('semlimites','Sem Limites','Tudo do completo + custom + chamadas + VIP.',8990,'BRL',3,null)
on conflict(id) do update set name=excluded.name,description=excluded.description,
 price_cents=excluded.price_cents,compare_price_cents=excluded.compare_price_cents,sort=excluded.sort;
