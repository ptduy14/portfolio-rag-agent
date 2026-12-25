export const EMBED_MODEL = "@cf/baai/bge-m3";
export const MATCH_COUNT = 5;
export const MAX_MESSAGE_CHARS = 500;
export const MAX_HISTORY_MESSAGES = 6;
export const MAX_HISTORY_CHARS = 2000;
export const MAX_OUTPUT_TOKENS = 800;

const REQUIRED_SECRETS = ["SUPABASE_URL", "SUPABASE_SECRET_KEY"];
const REQUIRED_BINDINGS = ["AI", "IP_LIMITER", "DAILY_CAP"];

// Names of missing secrets/bindings, so a misconfigured deploy fails loudly on the first request.
export function missingConfig(env) {
  return [...REQUIRED_SECRETS, ...REQUIRED_BINDINGS].filter((key) => !env[key]);
}

export const allowedOrigins = (env) =>
  (env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
