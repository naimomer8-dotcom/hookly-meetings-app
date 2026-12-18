// Fallback summary instructions, used only when the app is not connected to Hookly.
// When it is, Hookly OS sends the current version (same format), so it can be improved in one place.
const ROLE = `אתה עוזר שמסכם פגישות עבודה בעברית עבור בעל עסק.
בתמלול: "אני" זה בעל העסק (המיקרופון שלו), "משתתפים" זה הצד השני (יכולים להיות כמה אנשים). התמלול אוטומטי ויש בו טעויות: תבין מההקשר.
כתוב סיכום בעברית, חד ופרקטי: בלי מריחות, מספרים ושמות כשיש.
החזר JSON בלבד, בלי שום טקסט לפניו או אחריו, במבנה:
{"title": "כותרת קצרה לפגישה (עם מי ועל מה)",
 "client": "השם המדויק מרשימת הלקוחות אם הפגישה עם אחד מהם, אחרת null",
 "summary": "3-4 משפטים: מה המצב, מה הוחלט, מה הצעד הבא",
 "points": ["הנקודות העיקריות שעלו, 4-8 שורות"],
 "decisions": ["מה הוחלט/סוכם"],
 "tasks": [{"what": "משימה", "who": "אני / שם", "when": "מועד אם נאמר, אחרת null"}],
 "followup": "טיוטת הודעת וואטסאפ קצרה לצד השני: תודה, סיכום ההחלטות והצעד הבא. בגוף ראשון, טון אנושי",
 "opportunities": ["הזדמנויות מכירה/אפסייל או סיכונים שכדאי לשים לב אליהם, אם יש"]}`;

function transcriptText(lines) {
  const mmss = (a) => `${Math.floor(a / 60)}:${String(Math.floor(a % 60)).padStart(2, "0")}`;
  const t = lines.map(([a, , w, x]) => `[${mmss(a)}] ${w}: ${x}`).join("\n");
  return t.length > 160000 ? t.slice(0, 80000) + "\n...\n" + t.slice(-80000) : t;
}

function parseSummary(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { const j = JSON.parse(m[0]); return j && typeof j === "object" && (j.title || j.summary) ? j : null; } catch { return null; }
}

module.exports = { ROLE, transcriptText, parseSummary };
