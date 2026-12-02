// ============================================================
// Edge Function: payment-webhook  (Stripe)
// Recebe eventos do Stripe, grava a compra e libera o acesso.
// Deploy: supabase functions deploy payment-webhook --no-verify-jwt
// Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET,
//          SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// No Stripe: Developers > Webhooks > Add endpoint
//   URL: https://<ref>.supabase.co/functions/v1/payment-webhook
//   Eventos: checkout.session.completed, charge.refunded
// ============================================================

// @ts-nocheck
import Stripe from "https://esm.sh/stripe@14.21.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2024-06-20",
  httpClient: Stripe.createFetchHttpClient(),
});

const cryptoProvider = Stripe.createSubtleCryptoProvider();

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405 });
  }

  const signature = req.headers.get("stripe-signature");
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
  const raw = await req.text();

  let event: any;
  try {
    event = await stripe.webhooks.constructEventAsync(
      raw,
      signature!,
      secret,
      undefined,
      cryptoProvider,
    );
  } catch (err) {
    console.error("assinatura inválida", err);
    return new Response("invalid signature", { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const s = event.data.object;
      const userId = s.metadata?.user_id ?? s.client_reference_id;
      const productId = s.metadata?.product_id;

      if (!userId || !productId) {
        console.error("sessão sem metadata", s.id);
        return new Response("missing metadata", { status: 200 });
      }

      const paid = s.payment_status === "paid" || s.status === "complete";

      const { data: purchase, error: pErr } = await admin
        .from("purchases")
        .upsert(
          {
            user_id: userId,
            product_id: productId,
            provider: "stripe",
            provider_payment_id: s.id,
            amount_cents: s.amount_total ?? 0,
            currency: (s.currency ?? "brl").toUpperCase(),
            status: paid ? "paid" : "failed",
            raw: s,
          },
          { onConflict: "provider_payment_id" },
        )
        .select()
        .single();

      if (pErr) throw pErr;

      if (paid) {
        const expires = productId === "provadinha"
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          : null;

        const { error: gErr } = await admin.rpc("grant_entitlement", {
          p_user_id: userId,
          p_product_id: productId,
          p_purchase_id: purchase.id,
          p_expires_at: expires,
        });
        if (gErr) throw gErr;
      }
    }

    if (event.type === "charge.refunded") {
      const charge = event.data.object;
      const paymentIntent = charge.payment_intent;

      // acha a compra pela sessão ligada ao payment_intent
      const sessions = await stripe.checkout.sessions.list({
        payment_intent: paymentIntent,
        limit: 1,
      });
      const s = sessions.data[0];

      if (s) {
        const userId = s.metadata?.user_id ?? s.client_reference_id;
        const productId = s.metadata?.product_id;

        await admin
          .from("purchases")
          .update({ status: "refunded" })
          .eq("provider_payment_id", s.id);

        if (userId && productId) {
          await admin.rpc("revoke_entitlement", {
            p_user_id: userId,
            p_product_id: productId,
          });
        }
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("erro processando evento", err);
    // 500 faz o Stripe reenviar
    return new Response(JSON.stringify({ error: String((err as Error)?.message ?? err) }), {
      status: 500,
    });
  }
});
