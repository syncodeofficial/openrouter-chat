import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchFreeModels } from "@/lib/openrouter";

export const runtime = "nodejs";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  // Role determines which models are offered.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  const role = profile?.role ?? "member";

  const { data: roleRows } = await supabase
    .from("role_models")
    .select("model_id")
    .eq("role", role);
  const roleAllow = new Set((roleRows ?? []).map((r) => r.model_id));

  try {
    let models = await fetchFreeModels();
    // Empty allowlist for the role => all free models.
    if (roleAllow.size > 0) models = models.filter((m) => roleAllow.has(m.id));
    return NextResponse.json({ models });
  } catch {
    return NextResponse.json({ error: "Couldn't load models." }, { status: 502 });
  }
}
