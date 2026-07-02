import { createSupabaseServerClient } from "@/lib/supabase/server";
import { OPENROUTER_BASE, SYSTEM_PROMPT, freeModelIds } from "@/lib/openrouter";

export const runtime = "nodejs";

type Msg = { role: "user" | "assistant"; content: string };

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();

  // 1. Auth.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Not signed in." }, { status: 401 });

  // 2. Profile: role + per-user limits.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, daily_limit, rpm_limit")
    .eq("id", user.id)
    .single();
  const role = profile?.role ?? "member";
  const rpmLimit = profile?.rpm_limit ?? 15;
  const dailyLimit = profile?.daily_limit ?? 200;

  const nowMs = Date.now();

  // 3a. Per-minute rate limit (counts own usage rows — RLS-safe).
  const minuteAgo = new Date(nowMs - 60_000).toISOString();
  const { count: minuteCount } = await supabase
    .from("usage_log")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", minuteAgo);
  if ((minuteCount ?? 0) >= rpmLimit) {
    return Response.json({ error: "Rate limit reached. Wait a moment." }, { status: 429 });
  }

  // 3b. Daily limit.
  const dayAgo = new Date(nowMs - 86_400_000).toISOString();
  const { count: dayCount } = await supabase
    .from("usage_log")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", dayAgo);
  if ((dayCount ?? 0) >= dailyLimit) {
    return Response.json({ error: "Daily limit reached. Try again tomorrow." }, { status: 429 });
  }

  const { model, messages } = (await req.json()) as { model: string; messages: Msg[] };

  // 4. Model allowlist: free + role restriction.
  const freeIds = await freeModelIds();
  const { data: roleRows } = await supabase
    .from("role_models")
    .select("model_id")
    .eq("role", role);
  const roleAllow = new Set((roleRows ?? []).map((r) => r.model_id));
  const allowed =
    roleAllow.size > 0 ? roleAllow.has(model) : freeIds.has(model);
  if (!model || !allowed) {
    return Response.json({ error: "That model isn't available for your account." }, { status: 400 });
  }

  // 5. Log the request (drives rate limiting + audit).
  await supabase.from("usage_log").insert({ user_id: user.id, model_id: model });

  // 6. Proxy to OpenRouter, streaming. Key never leaves the server.
  const upstream = await fetch(`${OPENROUTER_BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}`,
      "Content-Type": "application/json",
      "HTTP-Referer": process.env.APP_URL ?? "http://localhost:3000",
      "X-Title": process.env.APP_NAME ?? "Private Chat",
    },
    body: JSON.stringify({
      model,
      stream: true,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
      // Free/quantized models occasionally degrade into repetition loops
      // (the same token or phrase repeated indefinitely). A frequency
      // penalty makes that much less likely without affecting normal answers.
      frequency_penalty: 0.3,
      presence_penalty: 0.1,
    }),
  });

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    return Response.json({ error: "Model provider error.", detail }, { status: 502 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
