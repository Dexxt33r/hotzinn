// ============================================================
// Edge Function: nexus-checkout
// Cria cobrança PIX na NexusPag para o usuário logado.
// Deploy: supabase functions deploy nexus-checkout
// Secrets: NEXUS_API_KEY, NEXUS_WEBHOOK_SECRET, SUPABASE_URL,
//          SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
//          APP_URL (opcional), NEXUS_BASE_URL (opcional)
// ============================================================

// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const APP_ORIGIN = "https://mylenahhpriv.vercel.app";
const CORS = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const NEXUS_BASE = (Deno.env.get("NEXUS_BASE_URL") ?? "https://nexuspag.com").replace(/\/$/, "");
const NEXUS_KEY = Deno.env.get("NEXUS_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const APP_URL = APP_ORIGIN;

const admin = createClient(
  SUPABASE_URL,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function json(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", ...extraHeaders },
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* POST com retry exponencial + jitter. Só repete em 429/5xx/rede.
   É seguro repetir porque o external_id é idempotente na NexusPag. */
async function nexusFetch(path: string, init: RequestInit, attempts = 4) {
  let lastErr: unknown;

  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${NEXUS_BASE}${path}`, {
        ...init,
        headers: {
          "x-api-key": NEXUS_KEY,
          "Content-Type": "application/json",
          ...(init.headers ?? {}),
        },
      });

      const text = await res.text();
      let data: any = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }

      if (res.ok) return data;

      const retriable = res.status === 429 || res.status >= 500;
      const err = new Error(
        `NexusPag ${res.status}: ${data?.message ?? data?.error ?? text ?? "erro"}`,
      );
      (err as any).status = res.status;
      (err as any).body = data;

      if (!retriable) throw err;

      const retryAfter = Number(res.headers.get("retry-after"));
      const base = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : Math.min(8000, 400 * 2 ** i);
      const wait = base + Math.floor(Math.random() * 250);

      lastErr = err;
      console.warn(`[nexus] ${res.status} — retry ${i + 1}/${attempts} em ${wait}ms`);
      await sleep(wait);
      continue;
    } catch (err: any) {
      if (err?.status && err.status < 500 && err.status !== 429) throw err;
      lastErr = err;
      if (i === attempts - 1) break;
      const wait = Math.min(8000, 400 * 2 ** i) + Math.floor(Math.random() * 250);
      await sleep(wait);
    }
  }

  throw lastErr ?? new Error("NexusPag indisponível");
}

function cleanName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const s = value.trim();
  if (!s) return undefined;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) return s.split("@")[0].replace(/[._-]+/g, " ");
  return s.slice(0, 120);
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (origin && origin !== APP_ORIGIN) return new Response("origin not allowed", { status: 403 });
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  try {
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return json({ error: "content-type inválido" }, 415);
    }
    const declaredLength = Number(req.headers.get("content-length") ?? 0);
    if (declaredLength > 4096) return json({ error: "requisição muito grande" }, 413);
    if (!NEXUS_KEY || !SUPABASE_URL || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || !Deno.env.get("SUPABASE_ANON_KEY")) {
      console.error("[nexus-checkout] server configuration incomplete");
      return json({ error: "checkout temporarily unavailable" }, 503);
    }
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "missing auth" }, 401);

    const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "unauthorized" }, 401);
    const user = userData.user;

    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 4096) {
      return json({ error: "requisição muito grande" }, 413);
    }
    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return json({ error: "JSON inválido" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "corpo inválido" }, 400);
    }
    const productId = typeof body.product_id === "string" ? body.product_id : "";
    if (!/^[a-z0-9_-]{1,64}$/.test(productId)) {
      return json({ error: "produto inválido" }, 400);
    }

    // preço sempre do banco
    const { data: product, error: prodErr } = await admin
      .from("products")
      .select("id, name, description, price_cents, currency, active")
      .eq("id", productId)
      .maybeSingle();

    if (prodErr) return json({ error: prodErr.message }, 500);
    if (!product || !product.active) return json({ error: "produto inválido" }, 400);

    // já tem acesso?
    const { data: ent } = await admin
      .from("entitlements")
      .select("product_id, expires_at")
      .eq("user_id", user.id)
      .eq("product_id", productId)
      .maybeSingle();

    if (ent && (!ent.expires_at || new Date(ent.expires_at) > new Date())) {
      return json({ already: true, url: `${APP_URL || ""}/membros.html` });
    }

    // Limite atômico por usuário: 5 tentativas a cada 10 minutos.
    // Falha fechada se o banco não conseguir aplicar o controle.
    const { data: limitRows, error: limitErr } = await admin.rpc("consume_checkout_rate_limit", {
      p_user_id: user.id,
      p_limit: 5,
      p_window_seconds: 600,
    });
    if (limitErr) {
      console.error("[nexus-checkout] rate limit unavailable:", limitErr.message);
      return json({ error: "checkout temporariamente indisponível" }, 503);
    }
    const limit = Array.isArray(limitRows) ? limitRows[0] : limitRows;
    if (!limit?.allowed) {
      const retryAfter = Math.max(1, Math.ceil((new Date(limit?.reset_at ?? Date.now() + 600000).getTime() - Date.now()) / 1000));
      return json({ error: "muitas tentativas. Aguarde alguns minutos." }, 429, {
        "Retry-After": String(retryAfter),
      });
    }

    // dados do comprador (completos já existentes)
    const { data: profile } = await admin
      .from("profiles")
      .select("name, email")
      .eq("id", user.id)
      .maybeSingle();

    const reference = `ml-${user.id.slice(0, 8)}-${crypto.randomUUID()}`;
    const amountReais = Math.round(product.price_cents) / 100;

    // grava a intenção ANTES de chamar a API (idempotência + webhook órfão)
    const { error: insErr } = await admin.from("purchases").insert({
      user_id: user.id,
      product_id: product.id,
      provider: "nexuspag",
      provider_payment_id: reference,
      reference,
      amount_cents: product.price_cents,
      currency: product.currency ?? "BRL",
      status: "pending",
    });

    if (insErr) return json({ error: insErr.message }, 500);

    const webhookUrl = `${SUPABASE_URL}/functions/v1/nexus-webhook`;

    const data = await nexusFetch("/api/pix/create", {
      method: "POST",
      body: JSON.stringify({
        amount: amountReais,
        description: `Mylena — ${product.name}`,
        external_id: reference,
        webhook_url: webhookUrl,
        expiration: 1800,
        customer: {
          id: user.id,
          name: cleanName(profile?.name) ?? cleanName(user.email) ?? "Cliente",
          nickname: user.email ? user.email.split("@")[0].slice(0, 64) : undefined,
        },
        product: { id: product.id, name: product.name },
        reuse_pending: true,
      }),
    }, 4);

    const tx = data?.transaction;
    if (!tx?.pix_copia_cola) {
      console.error("[nexus] resposta sem QR", data);
      return json({ error: "Não recebi o QR da NexusPag." }, 502);
    }

    // idempotência: se a Nexus devolveu um PIX reaproveitado, ajusta a referência
    const realRef = String(tx.external_id ?? reference);
    if (realRef !== reference) {
      await admin.from("purchases").update({
        reference: realRef,
        provider_payment_id: realRef,
      }).eq("reference", reference);

      await admin.from("purchases").delete().eq("reference", reference);
    }

    await admin
      .from("purchases")
      .update({
        pix_qr: tx.qr_code_base64 ?? null,
        pix_code: tx.pix_copia_cola,
        expires_at: tx.expires_at ?? null,
      })
      .eq("reference", realRef);

    return json({
      reference: realRef,
      transaction_id: tx.id ?? null,
      amount: tx.amount ?? amountReais,
      qr_image: tx.qr_code_base64 ?? null,
      copy_paste: tx.pix_copia_cola,
      expires_at: tx.expires_at ?? null,
      reused: !!tx.reused,
      product: { id: product.id, name: product.name },
    });
  } catch (err: any) {
    console.error("[nexus-checkout]", err);
    return json(
      { error: err?.message ?? "Erro ao criar PIX", code: err?.body?.code ?? null },
      err?.status && err.status >= 400 && err.status < 600 ? err.status : 500,
    );
  }
});
