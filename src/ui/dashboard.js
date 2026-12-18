const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const STATUS = { done: null, failed: "נכשל", processing: "מסכם...", recorded: "בתור", recording: "מקליט" };
const APP = { zoom: "זום", meet: "Meet", teams: "Teams", manual: "ידני" };
const when = (iso) => new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
let all = [], current = null;
const askView = $("view").innerHTML;

async function load() {
  all = await window.api.meetings();
  draw();
}

function draw() {
  const q = $("q").value.trim();
  const list = $("list"); list.innerHTML = "";
  const rows = all.filter((m) => !q || `${m.title || ""} ${m.summary || ""}`.includes(q));
  if (!rows.length) list.appendChild(el("div", "empty", all.length ? "לא נמצא" : "עוד אין פגישות. הן יופיעו כאן אחרי הפגישה הראשונה."));
  for (const m of rows) {
    const it = el("div", "item" + (m.id === current ? " on" : ""));
    const b = el("b", null, m.title || "פגישה");
    if (STATUS[m.status]) b.appendChild(el("span", "tag " + m.status, STATUS[m.status]));
    it.appendChild(b);
    it.appendChild(el("div", "meta", `${when(m.started_at)} · ${APP[m.app] || ""}${m.minutes ? ` · ${m.minutes} דק׳` : ""}${m.open ? ` · ${m.open} משימות` : ""}`));
    it.onclick = () => show(m.id);
    list.appendChild(it);
  }
}

function section(title, items) {
  if (!items || !items.length) return null;
  const f = document.createDocumentFragment();
  f.appendChild(el("h3", null, title));
  const ul = el("ul"); for (const x of items) ul.appendChild(el("li", null, x)); f.appendChild(ul);
  return f;
}

async function show(id) {
  current = id; draw();
  const m = await window.api.meeting(id);
  const v = $("view"); v.innerHTML = "";
  if (!m) return;
  const s = m.summary || {};
  v.appendChild(el("h2", null, s.title || m.meta.topic || "פגישה"));
  v.appendChild(el("div", "meta", `${when(m.meta.started_at)} · ${APP[m.meta.app] || ""} · ${Math.round((m.meta.duration_s || 0) / 60)} דק׳`));
  if (m.meta.status === "failed") v.appendChild(el("p", "box", "הסיכום נכשל: " + (m.meta.error || "")));
  if (s.summary) { v.appendChild(el("h3", null, "סיכום")); v.appendChild(el("div", "box", s.summary)); }
  for (const [t, a] of [["נקודות", s.points], ["החלטות", s.decisions], ["משימות", (s.tasks || []).map((x) => `${x.what}${x.who ? ` (${x.who})` : ""}${x.when ? ` · ${x.when}` : ""}`)], ["הזדמנויות", s.opportunities]]) {
    const sec = section(t, a); if (sec) v.appendChild(sec);
  }
  if (s.followup) {
    v.appendChild(el("h3", null, "הודעת המשך"));
    v.appendChild(el("div", "box", s.followup));
  }
  const row = el("div", "row");
  if (s.followup) { const c = el("button", null, "העתק הודעת המשך"); c.onclick = () => { navigator.clipboard.writeText(s.followup); c.textContent = "הועתק ✓"; }; row.appendChild(c); }
  const o = el("button", null, "פתח תיקייה"); o.onclick = () => window.api.openMeeting(id); row.appendChild(o);
  if (m.meta.status === "failed") { const r = el("button", "main", "נסה שוב"); r.onclick = async () => { await window.api.retryMeeting(id); load(); }; row.appendChild(r); }
  const back = el("button", null, "שאל את הפגישות"); back.onclick = () => { current = null; draw(); $("view").innerHTML = askView; wireAsk(); }; row.appendChild(back);
  v.appendChild(row);
  if (m.transcript) {
    const d = el("details"); d.appendChild(el("summary", null, "תמליל מלא")); d.appendChild(el("pre", null, m.transcript));
    d.style.marginTop = "18px"; v.appendChild(d);
  }
}

function wireAsk() {
  const go = async () => {
    const q = $("ask").value.trim(); if (!q) return;
    $("answer").innerHTML = ""; $("answer").appendChild(el("p", "meta", "חושב..."));
    const r = await window.api.askMeetings(q);
    $("answer").innerHTML = ""; $("answer").appendChild(el("div", "box", r.error ? "לא הצלחתי: " + r.error : r.answer));
  };
  $("askBtn").onclick = go;
  $("ask").onkeydown = (e) => { if (e.key === "Enter") go(); };
}

$("q").oninput = draw;
$("refresh").onclick = load;
wireAsk();
load();
setInterval(load, 30000);
