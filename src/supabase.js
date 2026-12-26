import { MATCH_COUNT, TOPIC_COUNT } from "./config.js";

// Supabase over PostgREST with fetch (no SDK, keeps the Worker small).
async function request(env, path, init = {}) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!res.ok) throw new Error(`supabase ${path.split("?")[0]} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

// A real query: Supabase only counts DB activity (not connections) toward keeping a free project awake.
export const pingDatabase = (env) => request(env, "documents_v2?select=id&limit=1");

export const searchKnowledge = (env, embedding, followupEmbedding) =>
  request(env, "rpc/search_knowledge", {
    method: "POST",
    body: JSON.stringify({
      query_embedding: embedding,
      followup_embedding: followupEmbedding ?? null,
      match_count: MATCH_COUNT,
      topic_count: TOPIC_COUNT,
    }),
  });
