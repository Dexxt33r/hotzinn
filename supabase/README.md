# Supabase — login + pagamentos

Tudo que precisa pra ligar login, compras e área de membros.

## 1. Criar o projeto

1. [supabase.com](https://supabase.com) → New project.
2. Guarde: **Project URL**, **anon key** e **service_role key** (Settings → API).

## 2. Banco

SQL Editor → cole e rode `sql/schema.sql` inteiro.

Isso cria: `products`, `profiles`, `purchases`, `entitlements`, RLS, bucket privado `privado`, trigger de perfil e as funções `grant_entitlement` / `revoke_entitlement`.

Os 3 planos (`provadinha`, `completo`, `semlimites`) já entram semeados com preço.

## 3. Ligar no site

`js/config.js`:

```js
window.MYLENA_CONFIG = {
  SUPABASE_URL: 'https://xxxxxxxx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOi...'
};
```

Só isso. `auth.js` e `members.js` já leem daqui.

## 4. Funções (Edge Functions)

Instale a CLI e faça login:

```bash
npm i -g supabase
supabase login
supabase link --project-ref SEU_REF
```

Deploy:

```bash
supabase functions deploy checkout
supabase functions deploy payment-webhook --no-verify-jwt
supabase functions deploy kiwify-webhook --no-verify-jwt
```

### Secrets

```bash
supabase secrets set \
  STRIPE_SECRET_KEY=sk_live_xxx \
  STRIPE_WEBHOOK_SECRET=whsec_xxx \
  APP_URL=https://seudominio.com
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já existem no runtime.

## 5. Provedor de pagamento

### Opção A — Stripe (cartão internacional + Pix via Stripe)

1. Stripe Dashboard → Developers → Webhooks → Add endpoint:
   `https://SEU_REF.supabase.co/functions/v1/payment-webhook`
   Eventos: `checkout.session.completed`, `charge.refunded`.
2. Copie o `whsec_...` para `STRIPE_WEBHOOK_SECRET`.
3. Opcional: crie os Prices no Stripe e cole o `price_...` em `products.stripe_price_id`.
   Sem isso, a função cria o preço na hora com `price_cents`.

### Opção B — Kiwify / Cakto / PerfectPay (Pix + cartão BR)

1. Crie um produto por plano.
2. Preencha `KIWIFY_PRODUCT_MAP` em `supabase/functions/kiwify-webhook/index.ts`:
   ```ts
   const KIWIFY_PRODUCT_MAP = {
     "id_do_produto_na_kiwify": "completo",
   };
   ```
3. Secret:
   ```bash
   supabase secrets set KIWIFY_WEBHOOK_TOKEN=um_token_longo_aleatorio
   ```
4. Webhook na Kiwify:
   `https://SEU_REF.supabase.co/functions/v1/kiwify-webhook?token=SEU_TOKEN`
5. O comprador precisa usar **o mesmo e-mail da conta no site**.

## 6. Conteúdo privado

Bucket `privado`, uma pasta por produto:

```
privado/
├── provadinha/   10 fotos + 2 vídeos
├── completo/     tudo
└── semlimites/   tudo + extras
```

O `members.js` lista a pasta, gera URL assinada de 6h e mostra imagem/vídeo.

Política de storage já garante: só lê quem tem entitlement válido do produto.

## 7. Fluxo completo

1. Visitante clica em "Quero tudo".
2. Não logado → abre modal de login/cadastro.
3. Logado → `checkout` cria a sessão e redireciona pro pagamento.
4. Pagamento aprovado → webhook grava `purchases` + chama `grant_entitlement`.
5. Volta pro site em `membros.html?pago=1` → conteúdo liberado.
6. Na home, `auth.js` desbloqueia a galeria automaticamente se houver entitlement.

## 8. Teste local

```bash
supabase functions serve checkout --env-file .env.local
```

No Stripe use o cartão `4242 4242 4242 4242`, validade futura, CVC qualquer.

## 9. Segurança

- `service_role` nunca vai pro front — só nas functions.
- Preço sempre lido do banco, nunca do cliente.
- Webhook valida assinatura (Stripe) ou token (Kiwify).
- RLS ativo: usuário só vê o que é dele.
- Bucket privado, sem listagem pública.

## Dados que preciso de você

| Dado | Onde pegar | Vai pro front? |
|---|---|---|
| `SUPABASE_URL` | Settings → API | sim |
| `SUPABASE_ANON_KEY` | Settings → API | sim |
| `SUPABASE_SERVICE_ROLE_KEY` | Settings → API | não (secret) |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys | não |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Webhooks | não |
| `KIWIFY_WEBHOOK_TOKEN` | você inventa | não |
| `APP_URL` | seu domínio final | não |
| Provedor escolhido | Stripe ou Kiwify/Cakto | — |
| IDs dos produtos na Kiwify | painel Kiwify | não |

Com esses valores em mãos eu preencho e o site fica 100% operacional.

---

## NexusPag (PIX) — fluxo ativo

O checkout agora usa PIX da NexusPag.

### 1. Rodar a migração

SQL Editor → cole e rode `sql/migration_nexus.sql` (depois do `schema.sql`).

### 2. Secrets

```bash
supabase secrets set \
  NEXUS_API_KEY=nxp_live_... \
  NEXUS_WEBHOOK_SECRET=... \
  APP_URL=https://seudominio.com
```

### 3. Deploy

```bash
supabase functions deploy nexus-checkout
supabase functions deploy nexus-status
supabase functions deploy nexus-webhook --no-verify-jwt
```

### 4. Webhook na NexusPag

Dashboard → Integrações → Webhooks:

- URL: `https://SEU_REF.supabase.co/functions/v1/nexus-webhook`
- Evento: `payment.confirmed`
- Gere o `webhook_secret` e salve em `NEXUS_WEBHOOK_SECRET`

A função valida `X-Webhook-Signature` (HMAC-SHA256 de `<t>.<body>`) com janela de 5 min,
confirma a compra via RPC `confirm_purchase` e libera o entitlement. Idempotente por `reference`.

### 5. Fluxo

1. Logado clica no plano → `nexus-checkout` cria PIX e devolve QR + copia-e-cola.
2. Modal PIX abre com QR, botão copiar e contador.
3. Front polla `nexus-status` a cada 3s.
4. Pagou → webhook confirma → poll vê `paid` → libera galeria e vai pra `membros.html`.
5. PIX vale 30 min; `reuse_pending` devolve o mesmo QR se clicar de novo.

### 6. Teste rápido da assinatura

```bash
# gera a assinatura pra testar o webhook local
node -e "const c=require('crypto');const t=Math.floor(Date.now()/1000);const b=JSON.stringify({event:'payment.confirmed',status:'paid',external_id:'teste',amount:19.9,transaction_id:'tx1'});const s=c.createHmac('sha256','SEU_SECRET').update(t+'.'+b).digest('hex');console.log('t='+t+',v1='+s);console.log(b)"
```
