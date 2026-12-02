// ============================================================
// Edge Function: checkout
// Cria uma sessão de pagamento (Stripe Checkout) para o usuário logado.
// Deploy: supabase functions deploy checkout --no-verify-jwt=false
// Secrets: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_ANON_KEY,
//          SUPABASE_SERVICE_ROLE_KEY, APP_URL
// ============================================================

// @ts-nocheck
import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "missing auth" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY")!;
    const appUrl = Deno.env.get("APP_URL") ?? "http://localhost:7777";

    // cliente com o JWT do usuário
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "unauthorized" }, 401);
    const user = userData.user;

    const body = await req.json().catch(() => ({}));
    const productId = String(body.product_id ?? "");
    const origin = String(body.origin ?? appUrl).replace(/\/$/, "");

    // busca produto com service role (preço confiável, nunca vem do cliente)
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: product, error: prodErr } = await admin
      .from("products")
      .select("id, name, description, price_cents, currency, stripe_price_id, active")
      .eq("id", productId)
      .maybeSingle();

    if (prodErr) return json({ error: prodErr.message }, 500);
    if (!product || !product.active) return json({ error: "produto inválido" }, 400);

    // já tem acesso? não cobra de novo
    const { data: ent } = await admin
      .from("entitlements")
      .select("product_id, expires_at")
      .eq("user_id", user.id)
      .eq("product_id", productId)
      .maybeSingle();

    if (ent && (!ent.expires_at || new Date(ent.expires_at) > new Date())) {
      return json({ url: `${origin}/membros.html?ja_tem=1` });
    }

    const stripe = new Stripe(stripeKey, {
      apiVersion: "2024-06-20",
      httpClient: Stripe.createFetchHttpClient(),
    });

    const lineItem = product.stripe_price_id
      ? { price: product.stripe_price_id, quantity: 1 }
      : {
          quantity: 1,
          price_data: {
            currency: (product.currency ?? "BRL").toLowerCase(),
            unit_amount: product.price_cents,
            product_data: {
              name: product.name,
              description: product.description ?? undefined,
            },
          },
        };

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [lineItem],
      customer_email: user.email ?? undefined,
      client_reference_id: user.id,
      metadata: { user_id: user.id, product_id: product.id },
      payment_intent_data: {
        metadata: { user_id: user.id, product_id: product.id },
      },
      success_url: `${origin}/membros.html?pago=1`,
      cancel_url: `${origin}/index.html#planos`,
    } as any);

    return json({ url: session.url });
  } catch (err) {
    console.error("checkout error", err);
    return json({ error: String((err as Error)?.message ?? err) }, 500);
  }
});
