// Embeds knowledge.json with bge-m3 and syncs it into Supabase documents_v2.
// Upserts every item, then deletes rows whose id is no longer in the file.
import { readFile } from "node:fs/promises";

const EMBED_MODEL = "@cf/baai/bge-m3";
const BATCH = 20;

async function loadEnv() {
  const env = { ...process.env };
  const text = await readFile(new URL("../.dev.vars", import.meta.url), "utf8").catch(() => "");
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  const missing = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing in .dev.vars: ${missing.join(", ")}`);
  return env;
}

async function embed(env, texts) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${EMBED_MODEL}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: texts }),
  });
  const body = await res.json();
  if (!res.ok || !body.success) throw new Error(`embed failed (${res.status}): ${JSON.stringify(body.errors)}`);
  return body.result.data;
}

async function supabase(env, path, init = {}) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  if (!res.ok) throw new Error(`supabase ${path} failed (${res.status}): ${await res.text()}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

const env = await loadEnv();
const knowledge = JSON.parse(await readFile(new URL("../knowledge.json", import.meta.url), "utf8"));

const ids = new Set();
for (const k of knowledge) {
  if (!k.id || !k.content) throw new Error(`Item without id/content: ${JSON.stringify(k).slice(0, 80)}`);
  if (ids.has(k.id)) throw new Error(`Duplicate id: ${k.id}`);
  ids.add(k.id);
}

for (let i = 0; i < knowledge.length; i += BATCH) {
  const chunk = knowledge.slice(i, i + BATCH);
  const vectors = await embed(env, chunk.map((k) => k.content));
  const rows = chunk.map((k, j) => ({
    id: k.id,
    content: k.content,
    embedding: vectors[j],
    type: k.type || null,
    group: k.group || null,
    tags: k.tags || [],
    priority: k.priority || 2,
  }));
  await supabase(env, "documents_v2?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
  });
  console.log(`upserted ${i + chunk.length}/${knowledge.length}`);
}

const existing = await supabase(env, "documents_v2?select=id");
const stale = existing.map((r) => r.id).filter((id) => !ids.has(id));
if (stale.length) {
  const list = stale.map((id) => `"${id}"`).join(",");
  await supabase(env, `documents_v2?id=in.(${encodeURIComponent(list)})`, { method: "DELETE" });
}
console.log(`done: ${knowledge.length} items, removed ${stale.length} stale`);
