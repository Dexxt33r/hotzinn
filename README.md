# Site Mylena — privadinhos

> Runbook completo (banco, login, PIX, deploy, diagnóstico): **`SETUP.md`**
> Setup automático: `.\setup.ps1 -SupabaseUrl "..." -AnonKey "..." -Deploy -ProjectRef "..."`

Landing page de vendas com chat simulado que entrega as prévias e leva pro checkout.

## Estrutura

```
Site/
├── index.html          página completa
├── entrar.html         "já comprei" / login
├── membros.html        área de membros
├── css/style.css       visual (neon rosa/magenta, responsivo)
├── js/chat.js          roteiro do chat da Mylena + entrega das prévias
├── js/main.js          age gate, contadores, countdown, checkout, menu mobile
├── js/player.js        player custom da área de membros
├── js/members.js       grid de conteúdo + URLs assinadas + player
├── tools/upload-conteudo.ps1   upload/verificação do bucket privado
└── assets/
    ├── previas/p1..p8.png   prévias usadas no chat e na galeria
    └── videos/v1.mp4, v2.mp4 vídeos da galeria
```

## Área de membros

- `privado/<product_id>/` no Supabase Storage. Pasta do plano = `product_id` (`completo`, `provadinha`, `semlimites`).
- Player próprio (`js/player.js`): seek com buffer, velocidade, volume, fullscreen, teclado, double-tap ±10s, playlist, capa gerada do vídeo, busca por nome.
- Marca d'água por usuário (e-mail + data/hora) que muda de posição e bloqueio de download/PiP/menu de contexto.
- Upload em lote: `tools\upload-conteudo.ps1` (use `-Verify` pra conferir o que falta).

## Rodar local

```powershell
cd "C:\Users\Administrator\Desktop\Projetos ON\hot"
python -m http.server 7777
# abra http://127.0.0.1:7777/Site/
```

## Antes de publicar (obrigatório)

1. **Links de pagamento** — abra `js/main.js` e preencha:
   ```js
   var PLAN_LINKS = {
     provadinha: 'https://seu-checkout/...',
     completo:   'https://seu-checkout/...',
     semlimites: 'https://seu-checkout/...'
   };
   ```
   Sem link, o botão rola para o chat (fallback).

2. **Preços e textos dos planos** — direto no `index.html`, seção `#planos`.

3. **Mais conteúdo na galeria** — copie as imagens/vídeos para `assets/previas` e `assets/videos`,
   depois duplique um `<figure class="g-item locked">` na seção `#privados`.
   Vídeo novo: `<video src="assets/videos/v3.mp4" muted loop playsinline preload="none" poster="...">`.

4. **Prévia nova no chat** — adicione o arquivo em `assets/previas`, registre em `P` no `js/chat.js`
   e inclua um passo `{ t:'img', text:'...', src: P.p9, delay: 1400 }` no `SCRIPT`.

## Como o chat converte

- Começa a rodar quando a seção `#chat` entra na tela.
- Alterna mensagens da Mylena com escolhas prontas (botões) e digitação livre.
- Cada bloco entrega uma prévia diferente, aumentando o clima.
- Ao final, mostra o botão **"Quero ver meus privadinhos"**, que:
  - desbloqueia a galeria inteira (tira o blur e dá play nos vídeos mudos), e
  - leva o usuário para a seção de planos.

## Publicar

Qualquer host estático serve (Netlify, Vercel, Cloudflare Pages, Hostinger, VPS com nginx).
Publique a pasta `Site/` inteira — as pastas `assets/` precisam ir junto.

Domínio + SSL grátis: Netlify/Cloudflare Pages (arraste a pasta, pronto).

## Login + pagamentos (Supabase)

Estrutura adicionada:

```
Site/
├── js/config.js                     ← URL + anon key do Supabase
├── js/auth.js                       ← login/cadastro, modal, gate de conteúdo
├── js/members.js                    ← área de membros com URLs assinadas
├── membros.html                     ← página protegida
├── sql/schema.sql                   ← tabelas, RLS, bucket, funções
└── supabase/
    ├── README.md                    ← passo a passo completo
    └── functions/
        ├── checkout/index.ts        ← cria sessão Stripe
        ├── payment-webhook/index.ts ← Stripe: libera/revoga acesso
        └── kiwify-webhook/index.ts  ← Kiwify/Cakto: libera/revoga acesso
```

Passo a passo detalhado: `Site/supabase/README.md`.
Resumo: rode `sql/schema.sql`, preencha `js/config.js`, faça deploy das 3 functions,
configure os secrets e aponte o webhook do provedor.

Sem as chaves, o site continua funcionando normalmente: o botão "Entrar" fica oculto
e os planos caem no chat.
