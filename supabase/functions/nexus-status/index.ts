// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, "Content-Type": "application/json" },
  });
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "missing auth" }, 401);
    const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "unauthorized" }, 401);
    const user = userData.user;
    const body = await req.json().catch(() => ({}));
    const reference = String(body.reference ?? "").trim();
    if (!reference || reference.length > 200) return json({ error: "reference obrigatória ou inválida" }, 400);
    const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });
    const { data, error } = await admin.from("purchases")
      .select("reference, status, product_id, amount_cents, expires_at, paid_at")
      .eq("reference", reference).eq("user_id", user.id).maybeSingle();
    if (error) return json({ error: "não foi possível consultar o pedido" }, 500);
    if (!data) return json({ error: "pedido não encontrado" }, 404);
    return json({
      reference: data.reference, status: data.status, product_id: data.product_id,
      amount_cents: data.amount_cents, expires_at: data.expires_at,
      paid_at: data.paid_at, paid: data.status === "paid",
    });
  } catch (err) {
    console.error("[nexus-status]", err);
    return json({ error: "erro interno" }, 500);
  }
});