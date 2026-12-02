// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const APP_ORIGIN = "https://mylenahhpriv.vercel.app";
const CORS = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...CORS, "Content-Type": "application/json" },
  });
}
Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (origin && origin !== APP_ORIGIN) return new Response("origin not allowed", { status: 403 });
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
    const contentType = req.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) return json({ error: "content-type inválido" }, 415);
    const declaredLength = Number(req.headers.get("content-length") ?? 0);
    if (declaredLength > 2048) return json({ error: "requisição muito grande" }, 413);
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 2048) return json({ error: "requisição muito grande" }, 413);
    let body: any;
    try { body = JSON.parse(rawBody); } catch { return json({ error: "JSON inválido" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "corpo inválido" }, 400);
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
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