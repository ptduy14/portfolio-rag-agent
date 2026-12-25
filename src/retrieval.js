import { EMBED_MODEL, MATCH_COUNT } from "./config.js";
import { matchDocuments } from "./supabase.js";

export async function retrieve(env, query) {
  const { data } = await env.AI.run(EMBED_MODEL, { text: [query] });
  return matchDocuments(env, data[0], MATCH_COUNT);
}
