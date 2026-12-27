import { refuseAdmin } from "./auth.js";
import { ADMIN_QUESTION_LIMIT } from "./config.js";
import { json, readJson } from "./http.js";
import { deleteQuestion, listQuestions, setQuestionStatus } from "./supabase.js";

const QUESTION_PATH = /^\/admin\/questions\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const STATUSES = ["new", "done"];

// Every /admin route goes through here, so none can skip the sign-in check.
export async function handleAdmin(request, env, pathname, cors) {
  const refused = await refuseAdmin(request, env);
  if (refused) return json({ error: refused.error }, refused.status, cors);

  if (pathname === "/admin/questions" && request.method === "GET") {
    const rows = await listQuestions(env, ADMIN_QUESTION_LIMIT + 1);
    const hasMore = rows.length > ADMIN_QUESTION_LIMIT;
    return json({ questions: rows.slice(0, ADMIN_QUESTION_LIMIT), hasMore }, 200, cors);
  }

  const id = pathname.match(QUESTION_PATH)?.[1];
  if (id && request.method === "PATCH") {
    const status = (await readJson(request))?.status;
    if (!STATUSES.includes(status)) return json({ error: "invalid_status" }, 400, cors);
    const [row] = await setQuestionStatus(env, id, status);
    return row ? json({ question: row }, 200, cors) : json({ error: "not_found" }, 404, cors);
  }
  if (id && request.method === "DELETE") {
    await deleteQuestion(env, id); // already gone counts as deleted
    return json({ status: "ok" }, 200, cors);
  }
  return json({ error: "not_found" }, 404, cors);
}
