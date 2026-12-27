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
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// A real query: Supabase only counts DB activity (not connections) toward keeping a free project awake.
export const pingDatabase = (env) => request(env, "documents_v2?select=id&limit=1");

// Inserts the row, or updates only the given columns when the id exists (saving and rating can arrive in any order).
export const saveQuestion = (env, row) =>
  request(env, "chat_questions?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row),
  });

const QUESTION_COLUMNS = "id,created_at,question,context,answer,result,rating,status";

// Unhandled questions first, newest first within each status.
export const listQuestions = (env, limit) =>
  request(env, `chat_questions?select=${QUESTION_COLUMNS}&order=status.desc,created_at.desc&limit=${limit}`);

export const setQuestionStatus = (env, id, status) =>
  request(env, `chat_questions?id=eq.${id}&select=${QUESTION_COLUMNS}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status }),
  });

export const deleteQuestion = (env, id) => request(env, `chat_questions?id=eq.${id}`, { method: "DELETE" });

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
