// OpenRouter constants + shared helpers. Server-side only.

export const OPENROUTER_BASE = "https://openrouter.ai/api/v1";

export const SYSTEM_PROMPT =
  process.env.SYSTEM_PROMPT ??
  "You are a helpful assistant running inside a private, self-hosted workspace. " +
    "Match your response length and format to the question: short questions get short, " +
    "plain-prose answers. Only use tables, headers, or extensive structure when the " +
    "question is genuinely complex or the person asks for that level of detail.";

type ORModel = {
  id: string;
  name?: string;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
};

export function isFree(m: ORModel): boolean {
  if (m.id.endsWith(":free")) return true;
  const p = m.pricing;
  return !!p && Number(p.prompt) === 0 && Number(p.completion) === 0;
}

// Live list of free models, shaped for the UI.
export async function fetchFreeModels(): Promise<
  { id: string; name: string; context: number | null }[]
> {
  const res = await fetch(`${OPENROUTER_BASE}/models`, {
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}` },
    next: { revalidate: 300 },
  });
  if (!res.ok) throw new Error("models fetch failed");
  const data = (await res.json()) as { data: ORModel[] };
  return data.data
    .filter(isFree)
    .map((m) => ({ id: m.id, name: m.name ?? m.id, context: m.context_length ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Just the set of free model IDs, for allowlist checks.
export async function freeModelIds(): Promise<Set<string>> {
  try {
    const models = await fetchFreeModels();
    return new Set(models.map((m) => m.id));
  } catch {
    return new Set();
  }
}
