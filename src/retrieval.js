import { EMBED_MODEL, FOLLOWUP_QUESTIONS } from "./config.js";
import { isQuotaError } from "./rate-limit.js";
import { searchKnowledge } from "./supabase.js";

const LABELS = { profile: "about me", skill: "skills", personality: "work style" };

async function embed(env, text) {
  try {
    return await env.AI.run(EMBED_MODEL, { text });
  } catch (err) {
    if (isQuotaError(err)) throw err;
    console.warn("embedding failed, retrying once:", err.message);
    return env.AI.run(EMBED_MODEL, { text });
  }
}

// Returns the facts for one question, each labelled with the project, company or topic it belongs to.
export async function retrieve(env, message, history) {
  const asked = history.filter((m) => m.role === "user").slice(-FOLLOWUP_QUESTIONS).map((m) => m.content);
  const text = asked.length ? [message, [...asked, message].join("\n")] : [message];
  const { data } = await embed(env, text);
  const rows = await searchKnowledge(env, data[0], data[1]);
  return rows.map((r) => ({ ...r, label: LABELS[r.topic] || r.topic }));
}
