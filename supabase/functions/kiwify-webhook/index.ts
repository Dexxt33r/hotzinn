// ============================================================
// Edge Function: kiwify-webhook
// Alternativa brasileira: Pix/cartão via Kiwify (ou Cakto/PerfectPay).
// Deploy: supabase functions deploy kiwify-webhook --no-verify-jwt
// Secrets: KIWIFY_WEBHOOK_TOKEN, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Config na Kiwify: Apps > Webhooks > URL
//   https://<ref>.supabase.co/functions/v1/kiwify-webhook
//   e adicione ?token=SEU_TOKEN no final da URL
//
// Mapeamento: crie um produto na Kiwify por plano e preencha
//   KIWIFY_PRODUCT_MAP abaixo com o product_id de cada oferta.
// O comprador precisa colocar o MESMO e-mail da conta no site.
// ============================================================

// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

// FILL: id do produto na Kiwify -> id do plano no seu banco
const KIWIFY_PRODUCT_MAP: Record<string, string> = {
  // "prod_kiwify_provadinha": "provadinha",
  // "prod_kiwify_completo":   "completo",
  // "prod_kiwify_semlimites": "semlimites",
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const url = new URL(req.url);
  const token = url.searchParams.get("token");
  if (!token || token !== Deno.env.get("KIWIFY_WEBHOOK_TOKEN")) {
    return new Response("unauthorized", { status: 401 });
  }

  const payload = await req.json().catch(() => null);
  if (!payload) return new Response("bad json", { status: 400 });

  const order = payload.order ?? payload;
  const status = String(order.order_status ?? order.status ?? "").toLowerCase();
  const email = String(order.Customer?.email ?? order.customer?.email ?? "").toLowerCase();
  const orderId = String(order.order_id ?? order.id ?? "");
  const kiwifyProduct = String(order.product_id ?? payload.product?.id ?? "");

  if (!email || !orderId) return new Response("missing fields", { status: 200 });

  // achar o usuário pelo e-mail
  const { data: list, error: uErr } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (uErr) return new Response(uErr.message, { status: 500 });

  const user = list.users.find((u: any) => (u.email ?? "").toLowerCase() === email);
  if (!user) {
    console.warn("comprador sem conta no site:", email);
    return new Response("user not found", { status: 200 });
  }

  const productId = KIWIFY_PRODUCT_MAP[kiwifyProduct];
  if (!productId) {
    console.warn("produto não mapeado:", kiwifyProduct);
    return new Response("unmapped product", { status: 200 });
  }

  const paid = status === "paid" || status === "approved";
  const refunded = status === "refunded" || status === "chargedback";

  const { data: purchase, error: pErr } = await admin
    .from("purchases")
    .upsert(
      {
        user_id: user.id,
        product_id: productId,
        provider: "kiwify",
        provider_payment_id: orderId,
        amount_cents: Math.round(Number(order.amount ?? order.total_price ?? 0)),
        currency: "BRL",
        status: paid ? "paid" : refunded ? "refunded" : "failed",
        raw: payload,
      },
      { onConflict: "provider_payment_id" },
    )
    .select()
    .single();

  if (pErr) return new Response(pErr.message, { status: 500 });

  if (paid) {
    const expires = productId === "provadinha"
      ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
      : null;

    const { error: gErr } = await admin.rpc("grant_entitlement", {
      p_user_id: user.id,
      p_product_id: productId,
      p_purchase_id: purchase.id,
      p_expires_at: expires,
    });
    if (gErr) return new Response(gErr.message, { status: 500 });
  }

  if (refunded) {
    await admin.rpc("revoke_entitlement", {
      p_user_id: user.id,
      p_product_id: productId,
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
