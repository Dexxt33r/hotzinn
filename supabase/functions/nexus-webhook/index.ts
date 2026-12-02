// ============================================================
// Edge Function: nexus-webhook
// Recebe payment.confirmed da NexusPag, valida HMAC-SHA256,
// confirma a compra e libera o acesso (idempotente).
//
// Deploy: supabase functions deploy nexus-webhook --no-verify-jwt
// Secrets:
//   NEXUS_WEBHOOK_SECRET   (Dashboard → Integrações → Webhooks → webhook_secret)
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//
// URL no painel NexusPag / webhook_url da cobrança:
//   https://<ref>.supabase.co/functions/v1/nexus-webhook
//
// Assinatura: X-Webhook-Signature: t=<unix>,v1=<hmac_hex>
//   HMAC-SHA256( secret, "<t>.<raw_body>" )
// ============================================================

// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SECRET = Deno.env.get("NEXUS_WEBHOOK_SECRET") ?? "";

// janela de tolerância do timestamp (segundos)
const TOLERANCE = 300;

const admin = createClient(
  SUPABASE_URL,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const enc = new TextEncoder();

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error("hex inválido");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// retorna { ok, reason }
async function verifySignature(header: string | null, rawBody: string) {
  if (!SECRET) return { ok: false, reason: "sem_secret" };
  if (!header) return { ok: false, reason: "sem_header" };

  let ts = "";
  let v1 = "";

  for (const part of header.split(",")) {
    const [k, ...rest] = part.split("=");
    const val = rest.join("=").trim();
    if (k.trim() === "t") ts = val;
    else if (k.trim() === "v1") v1 = val;
  }

  if (!ts || !v1) return { ok: false, reason: "header_malformado" };

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return { ok: false, reason: "timestamp_invalido" };

  // replay window
  if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > TOLERANCE) {
    return { ok: false, reason: "timestamp_fora_da_janela" };
  }

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(`${ts}.${rawBody}`),
  );

  let expected: Uint8Array;
  try {
    expected = hexToBytes(v1);
  } catch {
    return { ok: false, reason: "assinatura_malformada" };
  }

  const ok = timingSafeEqual(new Uint8Array(mac), expected);
  return ok ? { ok: true, reason: "ok" } : { ok: false, reason: "assinatura_invalida" };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* executa a RPC com retry em erro transitório (deadlock, conexão) */
async function callRpc<T = any>(fn: string, args: Record<string, unknown>, attempts = 3) {
  let lastErr: any;
  for (let i = 0; i < attempts; i++) {
    const { data, error } = await admin.rpc(fn, args);
    if (!error) return data as T;

    lastErr = error;
    const transient = /deadlock|timeout|connection|too many|serializ/i.test(
      error.message ?? "",
    );
    if (!transient) throw error;

    await sleep(150 * 2 ** i + Math.floor(Math.random() * 120));
  }
  throw lastErr;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405 });
  }

  const raw = await req.text();
  const sig = req.headers.get("x-webhook-signature");
  const eventName = req.headers.get("x-webhook-event") ?? "";

  // Health-check opcional do painel (sem corpo) — não processa nada
  if (!raw) return json({ received: true, empty: true });

  const check = await verifySignature(sig, raw);
  if (!check.ok) {
    console.warn(`[nexus-webhook] assinatura rejeitada: ${check.reason}`);
    // 401 faz o provedor parar de retentar com payload inválido
    return new Response(JSON.stringify({ error: check.reason }), { status: 401 });
  }

  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  try {
    // só nos interessa pagamento confirmado
    const isPayment =
      payload?.event === "payment.confirmed" ||
      eventName === "payment.confirmed";

    if (!isPayment) {
      return json({ received: true, ignored: payload?.event ?? eventName });
    }

    if (String(payload?.status ?? "").toLowerCase() !== "paid") {
      return json({ received: true, ignored: "status_nao_pago" });
    }

    // external_id pode vir "<ref>:0" (pix automático); a base é a referência
    const rawExternal = String(payload?.external_id ?? "");
    const reference = rawExternal.split(":")[0];
    const providerPaymentId = String(payload?.transaction_id ?? reference);

    if (!reference) {
      console.warn("[nexus-webhook] evento sem external_id", payload?.transaction_id);
      return json({ received: true, ignored: "sem_external_id" });
    }

    const amountCents = Math.round(Number(payload?.amount ?? 0) * 100);
    const paidAt = payload?.paid_at ? new Date(payload.paid_at) : new Date();

    // expiração de entitlement (provadinha = 7 dias; resto null/vitalício)
    const result = await callRpc<Record<string, any>>("confirm_purchase", {
      p_reference: reference,
      p_provider_payment_id: providerPaymentId,
      p_amount_cents: amountCents > 0 ? amountCents : null,
      p_paid_at: paidAt.toISOString(),
      p_expires_at: null, // deixa o banco decidir pela regra do produto
      p_raw: payload,
    });

    if (!result?.ok) {
      if (result?.reason === "purchase_not_found") {
        console.warn("[nexus-webhook] purchase not found:", reference);
        return json({ received: true, pending_intent: true, reference });
      }
      if (result?.reason === "amount_mismatch" || result?.reason === "currency_mismatch") {
        console.error("[nexus-webhook] payment rejected due to mismatch:", result.reason, reference);
        return json({ error: result.reason, reference }, 422);
      }
      return json({ error: result?.reason ?? "payment_not_confirmed" }, 409);
    }

    console.log(
      `[nexus-webhook] pago ${reference} user=${result.user_id} product=${result.product_id} already=${result.already}`,
    );

    return json({
      received: true,
      reference,
      purchase_id: result.purchase_id,
      product_id: result.product_id,
      already: result.already,
    });
  } catch (err) {
    console.error("[nexus-webhook] erro processando evento", err);
    // 500 → provedor retenta (8 tentativas, backoff exponencial)
    return new Response(
      JSON.stringify({ error: String((err as Error)?.message ?? err) }),
      { status: 500 },
    );
  }
});
