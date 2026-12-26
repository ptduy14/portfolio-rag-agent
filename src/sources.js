// Works out which topics an answer really used, by matching the wording of the facts given to the model.
// Product and technology names survive translation, so this also works for Vietnamese answers.
const COMMON = new Set("used using worked work such this that with from have include includes including system project technologies company limited".split(" "));

const wordsOf = (text) => text.match(/[\p{L}\d][\p{L}\d.+#-]*[\p{L}\d+#]/gu) || [];
const termsOf = (text) =>
  new Set(wordsOf(text).filter((w) => w.length > 3 || /\p{Lu}/u.test(w.slice(1))).map((w) => w.toLowerCase()).filter((w) => !COMMON.has(w)));

export function sourcesOf(docs, answer) {
  // A capitalised word after the first one: React.js, Solidity, COBOL...
  const isName = (term, text) => wordsOf(text).slice(1).some((w) => w.toLowerCase() === term && /\p{Lu}/u.test(w));
  const said = new Set(wordsOf(answer).map((w) => w.toLowerCase()));
  const core = termsOf(docs.filter((d) => d.role === "core").map((d) => d.content).join(" "));

  const topics = new Map();
  for (const doc of docs) {
    if (doc.role === "core") continue;
    const named = answer.toLowerCase().includes(doc.label.toLowerCase());
    const topic = topics.get(doc.label) || { label: doc.label, named, terms: new Set() };
    const own = [...termsOf(doc.content)].filter((t) => !core.has(t) && !doc.label.toLowerCase().includes(t));
    const matched = own.filter((t) => said.has(t));
    // One shared name is enough when the answer mentions the topic; otherwise most of the fact must be there.
    const mostOfFact = matched.length > 1 && matched.length >= own.length * 0.6;
    if (mostOfFact || (named && matched.some((t) => isName(t, doc.content)))) matched.forEach((t) => topic.terms.add(t));
    topics.set(doc.label, topic);
  }

  // Strongest topic first; the next ones count only if they explain something not covered yet.
  const covered = new Set();
  return [...topics.values()]
    .sort((a, b) => b.terms.size - a.terms.size || b.named - a.named)
    .filter(({ terms }) => {
      const adds = [...terms].some((t) => !covered.has(t));
      terms.forEach((t) => covered.add(t));
      return adds;
    })
    .map((t) => t.label);
}
