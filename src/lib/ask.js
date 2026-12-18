// "Ask your meetings": the client asks their own bot about past meetings, and gets an answer from the local
// archive (summaries + transcripts on this computer) through their own AI key. Nothing goes to Hookly.
const fs = require("fs");
const path = require("path");

const SYSTEM = `אתה העוזר של בעל עסק, ויש לך את הארכיון של הפגישות שלו. ענה בעברית, קצר וחד, רק על סמך הארכיון.
בכל עובדה ציין מאיזו פגישה (תאריך וכותרת). אם התשובה לא בארכיון, תגיד שלא מצאת, בלי לנחש.
כשמבקשים משימות פתוחות, החזר רשימה עם מי ועד מתי.`;

const STOP = new Set(["מה", "מי", "איך", "למה", "מתי", "של", "עם", "על", "את", "זה", "היה", "היו", "אני", "הוא", "היא", "אנחנו", "יש", "אין", "לא", "כן", "גם", "רק", "כל", "עוד", "שלי", "סיכמנו", "אמרנו", "פגישה", "בפגישה", "הפגישה"]);

function words(q) {
  return [...new Set(String(q).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
    .map((w) => w.replace(/^[והבלמשכ](?=\p{L}{3,})/u, ""))   // strip a Hebrew prefix letter
    .filter((w) => w.length >= 2 && !STOP.has(w)))];
}

// Every finished meeting in the folder, newest first.
function meetings(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).sort().reverse().map((n) => {
    const dir = path.join(root, n);
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8"));
      const s = JSON.parse(fs.readFileSync(path.join(dir, "summary.json"), "utf8"));
      const t = fs.existsSync(path.join(dir, "transcript.txt")) ? fs.readFileSync(path.join(dir, "transcript.txt"), "utf8") : "";
      return { date: String(meta.started_at || "").slice(0, 10), s, t };
    } catch { return null; }
  }).filter(Boolean);
}

// Summaries of all meetings (newest first, capped) + transcript lines that hit the question's words.
function context(list, question, cap = 90000) {
  const ws = words(question);
  const block = (m) => {
    const tasks = (m.s.tasks || []).map((t) => `${t.what}${t.who ? ` (${t.who})` : ""}${t.when ? ` עד ${t.when}` : ""}`);
    return `## ${m.date} · ${m.s.title || ""}\n${m.s.summary || ""}`
      + (m.s.decisions?.length ? `\nהחלטות: ${m.s.decisions.join(" | ")}` : "")
      + (tasks.length ? `\nמשימות: ${tasks.join(" | ")}` : "");
  };
  let out = "", used = 0;
  for (const m of list) { const b = block(m) + "\n\n"; if (used + b.length > cap) break; out += b; used += b.length; }
  const hits = [];
  if (ws.length) for (const m of list) for (const line of m.t.split("\n")) {
    const l = line.toLowerCase();
    if (ws.some((w) => l.includes(w))) hits.push(`[${m.date} · ${m.s.title || ""}] ${line}`);
    if (hits.length >= 60) break;
  }
  return out + (hits.length ? "## ציטוטים מהתמלולים\n" + hits.join("\n") : "");
}

async function answer({ root, question, complete, ai }) {
  const list = meetings(root);
  if (!list.length) return "עוד אין פגישות מסוכמות בארכיון.";
  const today = new Date().toISOString().slice(0, 10);
  return complete(ai, SYSTEM + "\n\nהיום: " + today + "\n\n# הארכיון\n" + context(list, question), question);
}

const HELP = "אפשר לשאול אותי על כל פגישה שהוקלטה. לדוגמה:\n• מה סיכמנו עם דנה?\n• אילו משימות פתוחות יש לי מהשבוע?\n• מתי דיברנו לאחרונה על התקציב?";

module.exports = { answer, context, meetings, words, HELP };
