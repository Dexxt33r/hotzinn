# MYLENA — do zero ao site vendendo (runbook)

Guia único pra subir tudo: banco, login, PIX, conteúdo privado e deploy.

```
Site/
├── .env                    ← segredos de servidor (NÃO comitar)
├── .env.example            ← template
├── .gitignore
├── setup.ps1               ← preenche config, aplica secrets, faz deploy
├── index.html              ← landing + chat
├── membros.html            ← área de membros
├── js/config.js            ← URL + anon key do Supabase
├── js/auth.js              ← login + modal PIX + polling
├── js/members.js           ← lista conteúdo comprado
├── css/style.css
├── sql/schema.sql          ← tabelas, RLS, bucket, RPCs
├── sql/migration_nexus.sql ← colunas + RPCs do PIX
└── supabase/
    ├── .env                ← env local das functions
    └── functions/
        ├── nexus-checkout/index.ts
        ├── nexus-webhook/index.ts
        └── nexus-status/index.ts
```

---

## 0. Pré-requisitos

| Ferramenta | Instalação | Verifica |
|---|---|---|
| Node 18+ | nodejs.org | `node -v` |
| Supabase CLI | `npm i -g supabase` | `supabase -v` |
| Python (servidor local) | python.org | `python --version` |
| Conta Supabase | supabase.com | — |
| Conta NexusPag aprovada | nexuspag.com | — |

---

## 1. Criar o projeto Supabase

1. supabase.com → **New project**.
2. Anote em **Settings → API**:
   - **Project URL** → `https://xxxx.supabase.co`
   - **anon public key** → vai pro front
   - **service_role key** → **só** nas functions (nunca no front)

---

## 2. Rodar o SQL

**SQL Editor** → New query → cole e rode, nesta ordem:

1. `sql/schema.sql` — tabelas, RLS, bucket `privado`, `grant_entitlement`/`revoke_entitlement`
2. `sql/migration_nexus.sql` — `reference`, `pix_qr`, `pix_code`, `expires_at`, `paid_at`, `begin_purchase`, `confirm_purchase`, `fail_purchase`
3. `sql/migration_promo.sql` — preços da campanha (Completo R$ 42,20 / cheio R$ 64,00), Provadinha 7 dias

Confere que os 3 planos existem:

```sql
select id, name, price_cents from public.products order by sort;
-- provadinha | 1990
-- completo   | 4990
-- semlimites | 8990
```

Ajuste preço quando quiser:

```sql
update public.products set price_cents = 2990 where id = 'provadinha';
```

---

## 3. Preencher a config do site

### Opção A — automático (recomendado)

```powershell
cd "C:\Users\Administrator\Desktop\Projetos ON\hot\Site"
.\setup.ps1 -SupabaseUrl "https://xxxx.supabase.co" -AnonKey "eyJhbGciOi..." -AppUrl "https://seudominio.com"
```

Isso escreve `js/config.js`, ajusta `APP_URL` no `.env` e atualiza o cache-bust.

### Opção B — manual

Edite `js/config.js`:

```js
window.MYLENA_CONFIG = {
  SUPABASE_URL: 'https://xxxx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOi...',
  FUNCTIONS_BASE: ''
};
```

> Sem isso o site funciona, mas o botão "Entrar" fica oculto e os planos caem no chat.

---

## 4. Secrets + deploy das functions

```powershell
cd "C:\Users\Administrator\Desktop\Projetos ON\hot\Site"
supabase login
supabase link --project-ref xxxx

# aplica .env inteiro como secrets
supabase secrets set --env-file .env

# deploy
supabase functions deploy nexus-checkout
supabase functions deploy nexus-status
supabase functions deploy nexus-webhook --no-verify-jwt
```

### Secrets esperados

| Nome | Onde pega |
|---|---|
| `NEXUS_API_KEY` | painel NexusPag → API |
| `NEXUS_WEBHOOK_SECRET` | painel NexusPag → Integrações → Webhooks |
| `NEXUS_BASE_URL` | fixo `https://nexuspag.com` |
| `APP_URL` | seu domínio final |

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` o runtime injeta sozinho.

Conferir:

```bash
supabase secrets list
```

---

## 5. Webhook na NexusPag

Dashboard → **Integrações → Webhooks**:

- **URL:** `https://xxxx.supabase.co/functions/v1/nexus-webhook`
- **Evento:** `payment.confirmed`
- **Gere o webhook_secret** e salve em `NEXUS_WEBHOOK_SECRET`

A function valida `X-Webhook-Signature` = `HMAC-SHA256(secret, "<t>.<body>")`, janela de 5 min, comparação em tempo constante.

> Se o secret não bater, o webhook responde `401` e a compra não é confirmada. Teste primeiro com o script abaixo.

---

## 6. Conteúdo privado (bucket)

Bucket `privado`, uma pasta por plano:

```
privado/
├── provadinha/    10 fotos + 2 vídeos
├── completo/      tudo (os 100 vídeos da pasta hot2\1)
└── semlimites/    tudo + extras
```

**O nome da pasta é o `product_id`.** Quem compra `completo` vê `privado/completo/`.
Se o vídeo não estiver na pasta certa, a área de membros mostra "Nada aqui ainda".

### Upload em lote (script pronto)

Do pasto `Site\tools`:

```powershell
# 1. conferir o que falta no bucket (não envia nada)
.\upload-conteudo.ps1 -SupabaseUrl "https://xxxx.supabase.co" `
  -ServiceKey "<service_role key>" `
  -Source "C:\Users\Administrator\Desktop\Projetos ON\hot\hot2\1" `
  -ProductId "completo" -Verify

# 2. enviar
.\upload-conteudo.ps1 -SupabaseUrl "https://xxxx.supabase.co" `
  -ServiceKey "<service_role key>" `
  -Source "C:\Users\Administrator\Desktop\Projetos ON\hot\hot2\1" `
  -ProductId "completo"

# 3. conferir de novo
.\upload-conteudo.ps1 ... -Verify
```

- Usa `service_role` só nesse script (nunca no front).
- Idempotente: arquivo já existente é pulado (`-Force` sobrescreve).
- 3 tentativas por arquivo, progresso a cada 5.
- Aceita `.mp4 .webm .mov .m4v .jpg .jpeg .png .webp .gif .avif`.
- `-DryRun` lista sem enviar.

### Upload pelo painel

**Storage → privado → completo → Upload**. Limite por arquivo do plano Free: 50 MB
(os arquivos da pasta `hot2\1` têm no máximo ~8,7 MB, então passam).

```bash
# CLI, alternativa
supabase storage cp -r "C:\...\hot2\1" ss:///privado/completo
```

### Player da área de membros

`js/player.js` — player próprio, sem player de terceiro:

- controles: play/pause, seek com buffer, tempo, volume, velocidade (0.75×–2×), fullscreen
- teclado: espaço/k, ←/→ 5s, ↑/↓ volume, `m` mudo, `f` fullscreen, `n`/`p` próximo/anterior, `esc` fecha
- double-click / double-tap = ±10s
- playlist lateral quando a pasta tem mais de um vídeo
- capa gerada do próprio vídeo (carrega só quando o card entra na tela)
- busca por nome dentro de cada plano

**Anti-print / anti-vazamento (o que dá pra fazer no navegador):**

| Camada | Efeito |
|---|---|
| marca d'água com e-mail + data/hora | todo frame sai identificado; muda de posição a cada 9s |
| `controlsList="nodownload"` + `disablePictureInPicture` | sem botão de baixar, sem PiP |
| bloqueio de menu de contexto e drag | dificulta "salvar vídeo como" |
| URL assinada com validade de 3h | link vazado morre rápido |
| bucket privado + RLS por entitlement | sem login válido, nem listar |

Screenshot de sistema (Print Screen, celular) **não é bloqueável por web**. A marca d'água é o
dissuasor real: quem vaza, vaza com o próprio e-mail no frame. Para bloqueio nativo de verdade
só com DRM (Widevine/PlayReady via Mux, Bunny Stream ou Cloudflare Stream) — Supabase Storage
não faz DRM.

---

## 7. Rodar local

Na raiz `hot`:

```powershell
python -m http.server 7777
```

Abrir: `http://127.0.0.1:7777/Site/`

Login funciona contra o Supabase de produção. O PIX também — só o `APP_URL` precisa estar certo pra voltar em `membros.html`.

### Servir functions local (opcional)

```bash
cd Site/supabase
supabase functions serve --env-file .env
```

Nesse modo, aponte o front pras functions locais em `js/config.js`:

```js
FUNCTIONS_BASE: 'http://localhost:54321/functions/v1'
```

---

## 8. Deploy do site

Qualquer host estático serve. Netlify/Cloudflare Pages: arrasta a pasta `Site`.

Depois de publicar:

1. Atualize `APP_URL` no `.env` e rode `supabase secrets set --env-file .env`.
2. Atualize o webhook na NexusPag pro domínio final.
3. Em Supabase → Authentication → URL Configuration:
   - **Site URL:** `https://seudominio.com`
   - **Redirect URLs:** `https://seudominio.com/**`

---

## 9. Teste de ponta a ponta

1. Abre o site → passa o gate 18+.
2. Chat → CTA → planos.
3. Clica num plano → modal de login → cria conta.
4. Modal PIX abre com QR + copia-e-cola + contador.
5. Paga (ou simula o webhook, abaixo).
6. Em até 3s: check verde → redireciona pra `membros.html?pago=1`.
7. Conteúdo aparece. Recarrega a home: galeria já desbloqueada.

### Simular o webhook (sem pagar)

```bash
node -e "const c=require('crypto');const s=process.env.NEXUS_WEBHOOK_SECRET;const t=Math.floor(Date.now()/1000);const b=JSON.stringify({event:'payment.confirmed',status:'paid',external_id:'SEU_REFERENCE',amount:19.9,transaction_id:'tx_teste',paid_at:new Date().toISOString()});const v=c.createHmac('sha256',s).update(t+'.'+b).digest('hex');console.log('curl -X POST https://xxxx.supabase.co/functions/v1/nexus-webhook -H \"Content-Type: application/json\" -H \"X-Webhook-Event: payment.confirmed\" -H \"X-Webhook-Signature: t='+t+',v1='+v+'\" -d ' + JSON.stringify(b))"
```

Pega o `SEU_REFERENCE` no banco:

```sql
select reference, status from public.purchases order by created_at desc limit 5;
```

---

## 10. Diagnóstico

| Sintoma | Causa provável | Correção |
|---|---|---|
| Botão "Entrar" não aparece | `config.js` vazio | preencher URL + anon key |
| Login: "E-mail ou senha incorretos" | senha < 6 ou e-mail não confirmado | criar conta nova / confirmar e-mail |
| Modal PIX: "Não deu pra gerar o PIX" | secret `NEXUS_API_KEY` errado | `supabase secrets set NEXUS_API_KEY=...` |
| PIX gerado mas nunca confirma | webhook não configurado ou secret errado | conferir URL + `NEXUS_WEBHOOK_SECRET` |
| Webhook responde 401 | assinatura inválida | secret diferente do painel |
| Webhook responde 500 | erro no banco | ver logs: `supabase functions logs nexus-webhook` |
| Pago mas `membros.html` vazio | entitlement não criado | conferir `select * from entitlements` |
| `relation "purchases.reference" does not exist` | migração não rodada | rodar `migration_nexus.sql` |
| Conteúdo 403 no membros | pasta errada no bucket | nome da pasta = `product_id` |

Logs:

```bash
supabase functions logs nexus-checkout
supabase functions logs nexus-webhook
supabase functions logs nexus-status
```

---

## 11. Segurança — o que já está resolvido

- `service_role` só existe nas Edge Functions, nunca no navegador.
- Preço sempre lido do banco, nunca aceito do cliente.
- Webhook valida HMAC-SHA256 com janela de tempo e comparação constante.
- `confirm_purchase` é idempotente: pagamento duplicado não duplica acesso.
- RLS ativo: usuário só vê as próprias compras, entitlements e perfil.
- Bucket privado, sem listagem pública; leitura só com entitlement válido.
- Referência do pedido é única no banco (`purchases_reference_key`).

---

## 12. Variáveis — referência rápida

| Variável | Vai pro front? | Onde vive |
|---|---|---|
| `SUPABASE_URL` | sim | `js/config.js` |
| `SUPABASE_ANON_KEY` | sim | `js/config.js` |
| `SUPABASE_SERVICE_ROLE_KEY` | **não** | secret da function |
| `NEXUS_API_KEY` | **não** | secret / `.env` |
| `NEXUS_WEBHOOK_SECRET` | **não** | secret / `.env` |
| `NEXUS_BASE_URL` | não | secret / `.env` |
| `APP_URL` | não | secret / `.env` |
