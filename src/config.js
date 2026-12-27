export const EMBED_MODEL = "@cf/baai/bge-m3";
export const MATCH_COUNT = 5; // closest facts that decide the topics
export const TOPIC_COUNT = 2; // topics whose facts are all given to the model
export const FOLLOWUP_QUESTIONS = 2; // earlier questions joined to the current one for the second search
export const MAX_MESSAGE_CHARS = 500;
export const MAX_HISTORY_MESSAGES = 6;
export const MAX_HISTORY_CHARS = 1000;
export const MAX_SAVED_ANSWER_CHARS = 2000;
export const MAX_OUTPUT_TOKENS = 800;

export const ADMIN_USER_ID = "a788402d-aa1c-4745-adda-2e020c3e5801"; // Supabase Auth user allowed on /admin
export const ADMIN_QUESTION_LIMIT = 200;

// Cloudflare gives 10,000 free neurons a day; the gap covers embeddings and answers already in flight.
export const DAILY_NEURON_LIMIT = 9500;
export const NEURONS_IF_UNKNOWN = 30; // charged when a reply ends without reporting its usage

const REQUIRED_SECRETS = ["SUPABASE_URL", "SUPABASE_SECRET_KEY"];
const REQUIRED_BINDINGS = ["AI", "IP_LIMITER", "DAILY_CAP"];

// Names of missing secrets/bindings, so a misconfigured deploy fails loudly on the first request.
export function missingConfig(env) {
  return [...REQUIRED_SECRETS, ...REQUIRED_BINDINGS].filter((key) => !env[key]);
}

export const allowedOrigins = (env) =>
  (env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean);
